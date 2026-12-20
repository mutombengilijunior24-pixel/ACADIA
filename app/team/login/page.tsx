import type { Metadata } from "next";
import { redirect } from "next/navigation";

import LoginForm from "@/components/team/LoginForm";
import { getSession } from "@/lib/team/auth";

export const metadata: Metadata = { title: "Connexion — ACADIA Team OS" };

const MESSAGES: Record<string, string> = {
  not_member:
    "Votre compte est authentifié mais ne fait pas partie de l'équipe ACADIA. Demandez au CEO ou aux RH de vous ajouter avec cet email.",
  not_configured:
    "Le Team OS n'est pas encore configuré : les clés Supabase manquent dans les réglages de l'hébergement.",
  callback: "Le lien de connexion est invalide ou a expiré. Demandez-en un nouveau.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getSession();
  if (session.status === "ok") redirect("/team");

  const { error } = await searchParams;
  const message = error ? MESSAGES[error] : session.status === "anonymous" ? undefined : MESSAGES[session.status];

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
        <LoginForm disabled={session.status === "not_configured"} />
      </div>
    </main>
  );
}
