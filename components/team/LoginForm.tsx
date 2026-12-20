"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { buttonClass, Field, inputClass } from "./ui";

function supabaseBrowser() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createBrowserClient(url, key);
}

/** Connexion Supabase : lien magique par email (par défaut) ou mot de passe. */
export default function LoginForm({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"link" | "password">("link");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const supabase = supabaseBrowser();
    if (!supabase) return;
    setPending(true);
    setStatus(null);

    if (mode === "link") {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/team/auth/callback`, shouldCreateUser: true },
      });
      setStatus(
        error
          ? { tone: "error", text: "Envoi impossible. Vérifiez l'adresse et réessayez." }
          : { tone: "info", text: "Lien envoyé. Ouvrez votre boîte mail pour vous connecter." },
      );
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setStatus({ tone: "error", text: "Email ou mot de passe incorrect." });
      } else {
        router.replace("/team");
        router.refresh();
      }
    }
    setPending(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-medium">
        {(["link", "password"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            className={`min-h-10 rounded-lg ${mode === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
          >
            {value === "link" ? "Lien par email" : "Mot de passe"}
          </button>
        ))}
      </div>
      <Field label="Email professionnel">
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={inputClass}
          disabled={disabled}
        />
      </Field>
      {mode === "password" ? (
        <Field label="Mot de passe">
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={inputClass}
            disabled={disabled}
          />
        </Field>
      ) : null}
      <button type="submit" className={`${buttonClass.primary} w-full`} disabled={disabled || pending}>
        {pending ? "Patientez…" : mode === "link" ? "Recevoir le lien" : "Se connecter"}
      </button>
      {status ? (
        <p role="status" className={`text-sm ${status.tone === "error" ? "text-red-600" : "text-emerald-700"}`}>
          {status.text}
        </p>
      ) : null}
    </form>
  );
}
