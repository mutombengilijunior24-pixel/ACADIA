import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/auth/session";

import { createSupabaseServerClient } from "@/lib/team/auth";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  await supabase?.auth.signOut();
  // Entrée possible par la session ACADIA : la fermer aussi, sinon la déconnexion serait sans effet.
  (await cookies()).delete(SESSION_COOKIE_NAME);
  return NextResponse.redirect(new URL("/team/login", request.url), { status: 303 });
}
