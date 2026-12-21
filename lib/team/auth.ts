import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import type { TeamRole } from "@/lib/generated/team/enums";
import { getOrgContext, loadActor, type OrgContext } from "@/lib/team/context";
import type { Member } from "@/lib/generated/team/client";
import { isAccountAdmin } from "@/lib/server/admin/StaffService";
import { getSessionUser } from "@/lib/supervision/apiAuth";
import { getDb, type Db } from "@/lib/team/db";
import { resolveAcadiaMember, resolveMember } from "@/lib/team/identity";
import type { Actor } from "@/lib/team/rbac";

/**
 * Session du Team OS (serveur uniquement).
 * Identité : Supabase Auth (JWT vérifié via `auth.getUser()` auprès du serveur Supabase),
 * ou session ACADIA du propriétaire / d'un administrateur de compte (voir resolveAcadiaMember).
 * Autorisation : table `team_members` d'ACADIA — jamais les métadonnées du JWT.
 */

export function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

export async function createSupabaseServerClient() {
  // Lire les cookies AVANT tout retour anticipé : cela rend les pages Team OS dynamiques.
  // Sinon, sans variables Supabase au build, Next prérend une redirection statique figée.
  const cookieStore = await cookies();
  const config = supabaseConfig();
  if (!config) return null;
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Appel depuis un Server Component : le rafraîchissement est assuré par proxy.ts.
        }
      },
    },
  });
}

export type ActiveSession = {
  status: "ok";
  actor: Actor;
  member: { id: string; name: string; email: string; role: TeamRole };
  org: OrgContext;
};

export type Session =
  | ActiveSession
  | { status: "not_configured" }
  | { status: "anonymous" }
  | { status: "not_member"; email: string };

/**
 * Compte ACADIA connecté, s'il a été choisi par le propriétaire : lui-même (rôle « admin »)
 * ou un administrateur de compte actif. Les autres comptes ACADIA n'ouvrent rien ici.
 */
async function trustedAcadiaAccount(): Promise<{ email: string; owner: boolean } | null> {
  const user = await getSessionUser().catch(() => null);
  if (!user) return null;
  if (user.role === "admin") return { email: user.email, owner: true };
  return (await isAccountAdmin(user.id).catch(() => false)) ? { email: user.email, owner: false } : null;
}

async function activeSession(db: Db, member: Member): Promise<Session> {
  const [actor, org] = await Promise.all([loadActor(db, member.id), getOrgContext(db)]);
  if (!actor) return { status: "not_member", email: member.email };
  return {
    status: "ok",
    actor,
    member: { id: member.id, name: member.name, email: member.email, role: member.role },
    org,
  };
}

export const getSession = cache(async (): Promise<Session> => {
  const supabase = await createSupabaseServerClient();
  if (!process.env.DATABASE_URL) return { status: "not_configured" };
  const db = getDb();
  let refused: string | undefined;

  // 1. Compte Team OS (Supabase Auth), pour les personnes de l'équipe sans compte ACADIA de confiance.
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user?.email) {
      const member = await resolveMember(db, {
        authUserId: user.id,
        email: user.email,
        emailConfirmed: Boolean(user.email_confirmed_at),
      });
      if (member) return activeSession(db, member);
      refused = user.email;
    }
  }

  // 2. Session ACADIA du propriétaire ou d'un administrateur de compte : pas de second mot de passe.
  const account = await trustedAcadiaAccount();
  if (account) {
    const member = await resolveAcadiaMember(db, account);
    if (member) return activeSession(db, member);
    refused ??= account.email;
  }

  if (refused) return { status: "not_member", email: refused };
  return supabase ? { status: "anonymous" } : { status: "not_configured" };
});

/** Pour les pages : redirige vers la connexion si nécessaire. */
export async function requireSession(): Promise<ActiveSession> {
  const session = await getSession();
  if (session.status === "ok") return session;
  if (session.status === "not_member") redirect("/team/login?error=not_member");
  if (session.status === "not_configured") redirect("/team/login?error=not_configured");
  redirect("/team/login");
}
