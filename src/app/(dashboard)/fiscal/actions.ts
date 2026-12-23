"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { PAPEIS_ESTOQUE } from "@/lib/estoque";
import {
  atualizarNota,
  cancelarNota,
  corrigirNota,
  enviarNota,
  manifestarRecebida,
  sincronizarRecebidas,
  xmlRecebida,
} from "@/lib/fiscal/servico";
import { ErroFiscal } from "@/lib/fiscal/tipos";
import { lerNfe, NotaInvalida } from "@/lib/nfe";
import { PAPEIS_CONFIG_FISCAL, PAPEIS_CORRIGIR, PAPEIS_EMITIR, PAPEIS_VER_FISCAL } from "@/lib/notas";
import { createClient } from "@/lib/supabase/server";
import {
  cancelarNotaSchema,
  cartaSchema,
  consertoSchema,
  dadosNotaSchema,
  fiscalPecaSchema,
  fiscalServicoSchema,
  itemNotaSchema,
  manifestarSchema,
} from "@/lib/validation/fiscal";

const idSchema = z.uuid();
const campos = (f: FormData) => Object.fromEntries(f);

function revalidar(notaId?: string, osId?: string) {
  revalidatePath("/fiscal");
  if (notaId) revalidatePath(`/fiscal/${notaId}`);
  if (osId) revalidatePath(`/os/${osId}`);
}

/** Erro do serviço ou do governo vira mensagem; o resto vai para o log. */
function falha(e: unknown): ActionResult<never> {
  if (e instanceof ErroFiscal || e instanceof NotaInvalida) return { ok: false, error: e.message };
  console.error("[fiscal]", e);
  return { ok: false, error: "Erro inesperado. Tente novamente." };
}

export async function gerarNotasDaOs(osId: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_EMITIR);
  if (!idSchema.safeParse(osId).success) return { ok: false, error: "OS inválida." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("gerar_notas_da_os", { p_os_id: osId });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidar(undefined, osId);
  return { ok: true, message: data === 1 ? "Rascunho criado. Confira e envie." : `${data} rascunhos criados. Confira e envie.` };
}

export async function gerarNotaConserto(f: FormData): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_EMITIR);
  const p = consertoSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("gerar_nota_conserto", {
    p_os_id: p.data.os_id,
    p_finalidade: p.data.finalidade,
    p_valor: p.data.valor,
    p_ncm: p.data.ncm,
    p_chave: p.data.chave,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidar(undefined, p.data.os_id);
  return { ok: true, message: "Rascunho criado. Confira e envie.", data: { id: data as string } };
}

export async function emitirNota(id: string): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_EMITIR);
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Nota inválida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("iniciar_emissao", { p_nota_id: id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  try {
    const situacao = await enviarNota(ctx.empresa.id, id);
    if (situacao === "rejeitada") return { ok: false, error: "A nota foi rejeitada. Veja o motivo, corrija e envie de novo." };
    return {
      ok: true,
      message: situacao === "autorizada" ? "Nota autorizada." : "Nota enviada. A situação é atualizada sozinha em instantes.",
    };
  } catch (e) {
    return falha(e);
  } finally {
    revalidar(id);
  }
}

export async function conferirNota(id: string): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_VER_FISCAL);
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Nota inválida." };
  try {
    await atualizarNota(ctx.empresa.id, id);
    return { ok: true, message: "Situação conferida." };
  } catch (e) {
    return falha(e);
  } finally {
    revalidar(id);
  }
}

export async function cancelar(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_EMITIR);
  const p = cancelarNotaSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  try {
    const pronto = await cancelarNota(ctx.empresa.id, p.data.id, p.data.motivo, ctx.userId);
    return { ok: true, message: pronto ? "Nota cancelada." : "Cancelamento pedido. A situação é atualizada quando o governo responder." };
  } catch (e) {
    return falha(e);
  } finally {
    revalidar(p.data.id);
  }
}

export async function enviarCarta(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_EMITIR);
  const p = cartaSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  try {
    await corrigirNota(ctx.empresa.id, p.data.id, p.data.correcao, ctx.userId);
    return { ok: true, message: "Carta de correção registrada." };
  } catch (e) {
    return falha(e);
  } finally {
    revalidar(p.data.id);
  }
}

export async function excluirRascunho(id: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_EMITIR);
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Nota inválida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("excluir_nota_rascunho", { p_nota_id: id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  // Só a lista: a página da nota deixou de existir.
  revalidar();
  return { ok: true, message: "Rascunho excluído." };
}

const NAO_EDITAVEL: ActionResult<never> = { ok: false, error: "Só rascunho ou nota rejeitada pode ser corrigido." };

export async function salvarDadosNota(f: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CORRIGIR);
  const p = dadosNotaSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const { id, ...linha } = p.data;
  const supabase = await createClient();
  const { error, count } = await supabase.from("notas_fiscais").update(linha, { count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return NAO_EDITAVEL;
  revalidar(id);
  return { ok: true, message: "Dados da nota salvos." };
}

export async function salvarItemNota(f: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CORRIGIR);
  const p = itemNotaSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const { id, nota_id, ...linha } = p.data;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("notas_fiscais_itens")
    .update(linha, { count: "exact" })
    .eq("id", id)
    .eq("nota_id", nota_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return NAO_EDITAVEL;
  revalidar(nota_id);
  return { ok: true, message: "Tributação do item salva nesta nota." };
}

export async function corrigirPeca(f: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CORRIGIR);
  const p = fiscalPecaSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const { id, ...dados } = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("corrigir_fiscal_peca", { p_peca_id: id, p_dados: dados });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/fiscal/cadastros");
  revalidatePath(`/estoque/pecas/${id}`);
  return { ok: true, message: "Dados fiscais da peça salvos." };
}

export async function corrigirServico(f: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  const p = fiscalServicoSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("corrigir_fiscal_servico", { p_servico_id: p.data.id, p_grupo_id: p.data.grupo_fiscal_id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/fiscal/cadastros");
  revalidatePath("/configuracoes/servicos");
  return { ok: true, message: "Grupo fiscal do serviço salvo." };
}

export async function buscarRecebidas(): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CORRIGIR);
  try {
    const n = await sincronizarRecebidas(ctx.empresa.id);
    return { ok: true, message: n ? `${n} nota(s) nova(s) ou atualizada(s).` : "Nenhuma nota nova na SEFAZ." };
  } catch (e) {
    return falha(e);
  } finally {
    revalidatePath("/fiscal/recebidas");
  }
}

export async function manifestar(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_EMITIR);
  const p = manifestarSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  try {
    await manifestarRecebida(ctx.empresa.id, p.data.chave, p.data.tipo, p.data.tipo === "nao_realizada" ? p.data.justificativa : undefined);
    return {
      ok: true,
      message: p.data.tipo === "ciencia" ? "Ciência registrada. O XML completo é liberado pela SEFAZ em alguns minutos." : "Manifestação registrada na SEFAZ.",
    };
  } catch (e) {
    return falha(e);
  } finally {
    revalidatePath("/fiscal/recebidas");
  }
}

/** Leva a nota recebida para a conferência do estoque, como se o XML fosse enviado à mão. */
export async function importarRecebida(chave: string): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireEmpresa(PAPEIS_ESTOQUE);
  if (!/^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/.test(chave)) return { ok: false, error: "Chave inválida." };
  const supabase = await createClient();
  // O RLS confirma que a nota é desta empresa.
  const { data: nota } = await supabase.from("notas_recebidas").select("completa").eq("chave", chave).maybeSingle();
  if (!nota) return { ok: false, error: "Nota não encontrada." };
  if (!nota.completa) return { ok: false, error: "O XML completo ainda não foi liberado. Registre a ciência primeiro." };
  try {
    const xml = await xmlRecebida(ctx.empresa.id, chave);
    const dados = lerNfe(xml);
    const { data, error } = await supabase.rpc("importar_nota_entrada", { p_dados: dados, p_xml: xml });
    if (error) return { ok: false, error: mensagemDeErro(error) };
    revalidatePath("/estoque/notas");
    revalidatePath("/fiscal/recebidas");
    return { ok: true, message: `NF ${dados.numero} importada. Confira os itens.`, data: { id: data as string } };
  } catch (e) {
    return falha(e);
  }
}
