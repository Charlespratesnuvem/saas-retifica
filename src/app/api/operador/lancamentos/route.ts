import { NextResponse } from "next/server";
import { mensagemDeErro } from "@/lib/actions";
import { faturarDepois } from "@/lib/fiscal/faturamento";
import { erroJson, sessaoOperador } from "@/lib/operador-api";
import { createClient } from "@/lib/supabase/server";
import { lancamentoSchema } from "@/lib/validation/operador";

/** Recebe um lançamento do app. Repetir o mesmo id não repete o efeito. */
export async function POST(request: Request) {
  // Só JSON: um formulário de outro site não consegue enviar este tipo.
  if (!request.headers.get("content-type")?.includes("application/json")) return erroJson(415, "Envie em JSON.");
  const parsed = lancamentoSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return erroJson(422, parsed.error.issues[0]?.message ?? "Lançamento inválido.");
  const d = parsed.data;
  const s = await sessaoOperador(d);
  if ("erro" in s) return s.erro;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("registrar_lancamento", {
    p_id: d.id,
    p_os_id: d.os_id,
    p_tipo: d.tipo,
    p_etapa: d.etapa,
    p_segundos_atras: d.segundos_atras,
    p_medida: d.medida || undefined,
    p_nota: d.nota || undefined,
  });
  if (error) {
    // Recusa definitiva só quando a regra é nossa; o resto o app tenta de novo.
    const definitivo = ["22023", "P0002", "42501"].includes(error.code);
    return erroJson(definitivo ? 422 : 500, mensagemDeErro(error));
  }
  const r = data as { situacao: string; motivo: string | null };
  if (d.tipo === "terminou" && d.etapa === "controle_qualidade" && r.situacao === "aplicado") faturarDepois(s.ctx.empresa.id);
  return NextResponse.json({ ok: true, ...r });
}
