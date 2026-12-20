import { NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/team/auth";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  await supabase?.auth.signOut();
  return NextResponse.redirect(new URL("/team/login", request.url), { status: 303 });
}
