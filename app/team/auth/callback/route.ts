import { NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/team/auth";

/** Retour du lien magique Supabase : échange du code contre une session (cookies). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const supabase = await createSupabaseServerClient();

  if (code && supabase) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL("/team", url.origin));
  }
  return NextResponse.redirect(new URL("/team/login?error=callback", url.origin));
}
