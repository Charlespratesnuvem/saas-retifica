"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { faturarDepois } from "@/lib/fiscal/faturamento";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { ETAPAS } from "@/lib/os";
import { contatoSchema, devolverSchema, encerrarSchema, faltaPecaSchema, type EncerrarInput } from "@/lib/validation/quadro";

const PAPEIS = ["owner", "admin", "atendente", "tecnico"] as const;
const PAPEIS_BALCAO = ["owner", "admin", "atendente"] as const;

function atualizar(osId: string) {
  revalidatePath("/producao", "layout");
  revalidatePath("/painel");
  revalidatePath("/vendas");
  revalidatePath(`/os/${osId}`);
}

const moverSchema = z.object({
  os_id: z.uuid(),
  etapa: z.enum(ETAPAS),
  observacao: z.string().trim().max(300).optional(),
});

export async function moverEtapa(input: z.input<typeof moverSchema>): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS);
  const parsed = moverSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("mover_etapa", {
    p_os_id: parsed.data.os_id,
    p_etapa: parsed.data.etapa,
    p_observacao: parsed.data.observacao || undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (parsed.data.etapa === "expedicao") faturarDepois(ctx.empresa.id);
  atualizar(parsed.data.os_id);
  return { ok: true };
}

export async function assumirEtapa(osId: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  if (!z.uuid().safeParse(osId).success) return { ok: false, error: "OS inválida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("assumir_etapa", { p_os_id: osId });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar(osId);
  return { ok: true, message: "Etapa assumida." };
}

export async function marcarFaltaPeca(input: z.input<typeof faltaPecaSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  const p = faltaPecaSchema.safeParse(input);
  if (!p.success) return invalido(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("marcar_falta_peca", { p_os_id: p.data.os_id, p_nota: p.data.nota });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar(p.data.os_id);
  return { ok: true, message: "OS aguardando peças." };
}

export async function marcarPecaChegou(osId: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  if (!z.uuid().safeParse(osId).success) return { ok: false, error: "OS inválida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("marcar_peca_chegou", { p_os_id: osId });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar(osId);
  return { ok: true, message: "Peça recebida. A OS voltou para a produção." };
}

export async function conferirLancamento(osId: string, id: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_BALCAO);
  if (!z.uuid().safeParse(osId).success || !z.uuid().safeParse(id).success) return { ok: false, error: "Lançamento inválido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("conferir_lancamento", { p_id: id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar(osId);
  return { ok: true, message: "Lançamento conferido." };
}

export async function devolverParaAnalise(input: z.input<typeof devolverSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  const p = devolverSchema.safeParse(input);
  if (!p.success) return invalido(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("devolver_para_analise", { p_os_id: p.data.os_id, p_motivo: p.data.motivo });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar(p.data.os_id);
  return { ok: true, message: "A OS voltou para a análise." };
}

export async function registrarContato(f: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_BALCAO);
  const p = contatoSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return invalido(p.error);
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("registrar_contato", {
    p_os_id: d.os_id,
    p_resultado: d.resultado,
    p_observacao: d.observacao,
    p_retornar_em: d.resultado === "retornar_em" ? d.retornar_em : undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar(d.os_id);
  return {
    ok: true,
    message:
      d.resultado === "autorizou"
        ? "Autorização registrada. A OS foi para a usinagem."
        : d.resultado === "recusou"
          ? "Recusa registrada. Abra a OS para cobrar a lavação e a análise."
          : "Ligação registrada.",
  };
}

export async function encerrarNaoAutorizada(input: EncerrarInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_BALCAO);
  const p = encerrarSchema.safeParse(input);
  if (!p.success) return invalido(p.error);
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("encerrar_nao_autorizada", {
    p_os_id: d.os_id,
    p_motivo: d.motivo,
    p_itens: d.itens,
    p_dispensar_motivo: d.dispensar,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar(d.os_id);
  revalidatePath("/financeiro", "layout");
  return { ok: true, message: d.dispensar ? "Orçamento encerrado sem cobrança." : "Orçamento encerrado. A OS está pronta para faturar." };
}
