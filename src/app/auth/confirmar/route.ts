import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { caminhoSeguro } from "@/lib/actions";
import { urlPublica } from "@/lib/env";

const TIPOS: EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

/**
 * Destino dos links de e-mail do Supabase (confirmação de cadastro e
 * recuperação de senha). Aceita o fluxo com token_hash e o fluxo PKCE com code.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = caminhoSeguro(searchParams.get("next"));
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");

  const supabase = await createClient();

  if (tokenHash && type && TIPOS.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(urlPublica(next));
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(urlPublica(next));
  }

  return NextResponse.redirect(urlPublica("/login?erro=link-invalido"));
}
