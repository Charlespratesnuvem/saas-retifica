"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { PAPEIS_FINANCEIRO, PAPEIS_RECEBER } from "@/lib/financeiro";
import { ErroCobranca } from "@/lib/cobranca/tipos";
import { faturarDepois } from "@/lib/fiscal/faturamento";
import { atualizarCobranca, cancelarCobranca, enviarCobranca } from "@/lib/cobranca/servico";
import {
  baixaSchema,
  cobrarSchema,
  editarSchema,
  lancamentoSchema,
  motivoSchema,
  parcelarSchema,
  type BaixaInput,
  type CobrarInput,
  type EditarInput,
  type LancamentoInput,
  type MotivoInput,
  type ParcelarInput,
} from "@/lib/validation/financeiro";

// O banco confere de novo o papel conforme a conta (receber ou pagar).

function atualizar() {
  revalidatePath("/financeiro", "layout");
  revalidatePath("/os", "layout");
}

export async function criarLancamento(input: LancamentoInput): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_RECEBER);
  const parsed = lancamentoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("criar_lancamento", { p_dados: parsed.data });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return {
    ok: true,
    message: parsed.data.modo === "unico" ? "Conta lançada." : `${parsed.data.quantidade} contas lançadas.`,
    data: { id: data as string },
  };
}

export async function editarLancamento(input: EditarInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_RECEBER);
  const parsed = editarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("editar_lancamento", {
    p_id: d.id,
    p_descricao: d.descricao,
    p_categoria: d.categoria,
    p_valor: d.valor,
    p_vencimento: d.vencimento,
    p_observacao: d.observacao ?? null,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return { ok: true, message: "Conta atualizada." };
}

export async function baixarLancamento(input: BaixaInput): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_RECEBER);
  const parsed = baixaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("baixar_lancamento", {
    p_id: d.id,
    p_valor: d.valor,
    p_data: d.data,
    p_forma: d.forma,
    p_restante: d.restante ?? null,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  faturarDepois(ctx.empresa.id);
  atualizar();
  return { ok: true, message: "Pagamento registrado." };
}

export async function parcelarLancamento(input: ParcelarInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_RECEBER);
  const parsed = parcelarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("parcelar_lancamento", {
    p_id: d.id,
    p_quantidade: d.quantidade,
    p_primeiro_vencimento: d.primeiro_vencimento,
    p_entrada: d.entrada,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return { ok: true, message: "Conta parcelada." };
}

export async function desfazerBaixa(input: MotivoInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FINANCEIRO);
  const parsed = motivoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("desfazer_baixa", { p_id: parsed.data.id, p_motivo: parsed.data.motivo });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return { ok: true, message: "Pagamento desfeito. A conta voltou a ficar aberta." };
}

export async function cancelarLancamento(input: MotivoInput): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_RECEBER);
  const parsed = motivoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancelar_lancamento", { p_id: parsed.data.id, p_motivo: parsed.data.motivo });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  faturarDepois(ctx.empresa.id);
  atualizar();
  return { ok: true, message: "Conta cancelada." };
}

const idSchema = z.object({ id: z.uuid() });

export async function gerarReceberOs(input: z.input<typeof idSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_RECEBER);
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("gerar_receber_os", { p_os_id: parsed.data.id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return { ok: true, message: "Conta a receber criada." };
}

// -----------------------------------------------------------------------------
// Cobrança online
// -----------------------------------------------------------------------------

/** Executa a conversa com o serviço e devolve a mensagem certa para a tela. */
async function comServico(acao: () => Promise<void>, sucesso: string): Promise<ActionResult> {
  try {
    await acao();
    return { ok: true, message: sucesso };
  } catch (e) {
    if (e instanceof ErroCobranca) return { ok: false, error: e.message };
    console.error("[cobranca]", e);
    return { ok: false, error: "Não foi possível falar com o serviço de cobrança. Tente de novo." };
  } finally {
    atualizar();
  }
}

export async function cobrar(input: CobrarInput): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_RECEBER);
  const parsed = cobrarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("iniciar_cobranca", {
    p_lancamento_id: d.lancamento_id,
    p_metodo: d.metodo,
    p_vencimento: d.vencimento ?? null,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  return comServico(() => enviarCobranca(ctx.empresa.id, data as string), "Cobrança criada. Envie o link ao cliente.");
}

/** Só segue se o usuário enxerga a cobrança pelo RLS da própria empresa. */
async function cobrancaVisivel(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("cobrancas").select("id").eq("id", id).maybeSingle();
  return data !== null;
}

export async function sincronizarCobranca(input: z.input<typeof idSchema>): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_RECEBER);
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  if (!(await cobrancaVisivel(parsed.data.id))) return { ok: false, error: "Cobrança não encontrada." };
  faturarDepois(ctx.empresa.id);
  return comServico(() => atualizarCobranca(ctx.empresa.id, parsed.data.id), "Situação atualizada.");
}

export async function cancelarCobrancaOnline(input: z.input<typeof idSchema>): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_RECEBER);
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  if (!(await cobrancaVisivel(parsed.data.id))) return { ok: false, error: "Cobrança não encontrada." };
  return comServico(() => cancelarCobranca(ctx.empresa.id, parsed.data.id), "Cobrança cancelada. A conta continua em aberto.");
}
