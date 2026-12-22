import type { Metadata } from "next";
import { redirect } from "next/navigation";

import Link from "next/link";

import LoginForm from "@/components/team/LoginForm";
import { getSession, type Session } from "@/lib/team/auth";

export const metadata: Metadata = { title: "Connexion — ACADIA Team OS" };

const MESSAGES: Record<string, string> = {
  not_configured:
    "Le Team OS n'est pas encore configuré : les clés Supabase manquent dans les réglages de l'hébergement.",
  callback: "Le lien de connexion est invalide ou a expiré. Demandez-en un nouveau.",
};

/** Pourquoi la personne connectée n'entre pas, et quoi faire : jamais un simple retour à cette page. */
function refusal(session: Extract<Session, { status: "not_member" }>): string {
  const email = session.email;
  if (session.via === "acadia") {
    if (session.reason === "needs_approval")
      return `Votre compte ACADIA (${email}) a été créé après votre ajout dans l'équipe. Par sécurité, le CEO ou les RH doivent l'autoriser une fois : Team OS → Administration → Membres & équipes → « Autoriser ce compte ACADIA ».`;
    if (session.reason === "inactive") return `Votre accès à Team OS (${email}) est désactivé. Contactez le CEO ou les RH.`;
    return `Votre compte ACADIA (${email}) ne fait pas partie de l'équipe. Demandez au CEO ou aux RH de vous ajouter dans Team OS avec exactement cette adresse.`;
  }
  return `Votre compte Team OS (${email}) ne fait pas partie de l'équipe ACADIA. Demandez au CEO ou aux RH de vous ajouter avec cette adresse.`;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getSession();
  if (session.status === "ok") redirect("/team");

  const { error } = await searchParams;
  const message = session.status === "not_member" ? refusal(session) : error ? MESSAGES[error] : session.status === "not_configured" ? MESSAGES.not_configured : undefined;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">ACADIA Team OS</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Le cockpit d&apos;exécution de l&apos;équipe</h1>
        </div>
        {message ? (
          <p role="alert" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            {message}
          </p>
        ) : null}
        <Link
          href="/login?next=%2Fteam"
          className="flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Entrer avec mon compte ACADIA
        </Link>
        <p className="mb-5 mt-2 text-center text-xs text-slate-500">Avec votre e-mail et votre mot de passe ACADIA habituels.</p>
        <p className="mb-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-400">ou avec un compte Team OS</p>
        <LoginForm disabled={session.status === "not_configured"} />
      </div>
    </main>
  );
}
