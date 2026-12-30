import { NextResponse } from "next/server";
import { erroJson, sessaoOperador } from "@/lib/operador-api";
import { createClient } from "@/lib/supabase/server";

/** Lista do app dos operadores. */
export async function GET() {
  const s = await sessaoOperador();
  if ("erro" in s) return s.erro;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pecas_do_operador");
  if (error) {
    console.error("[operador]", error);
    return erroJson(500, "Não foi possível carregar as peças.");
  }
  return NextResponse.json(
    { ok: true, user_id: s.ctx.userId, empresa_id: s.ctx.empresa.id, lista: data },
    { headers: { "Cache-Control": "no-store" } },
  );
}
