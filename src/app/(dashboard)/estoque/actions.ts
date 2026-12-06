"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { PAPEIS_AJUSTE, PAPEIS_ESTOQUE } from "@/lib/estoque";
import { lerNfe, NotaInvalida } from "@/lib/nfe";
import {
  ajusteSchema,
  entradaManualSchema,
  pecaSchema,
  vinculoItemSchema,
  type AjusteInput,
  type EntradaManualInput,
  type PecaInput,
  type VinculoItemInput,
} from "@/lib/validation/estoque";

const REPETIDA: ActionResult<never> = {
  ok: false,
  error: "Já existe uma peça com esse código.",
  fieldErrors: { codigo: ["Código já usado"] },
};

function atualizarPeca(id?: string) {
  revalidatePath("/estoque");
  if (id) revalidatePath(`/estoque/pecas/${id}`);
}

export async function salvarPeca(id: string | null, input: PecaInput): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  if (id !== null && !z.uuid().safeParse(id).success) return { ok: false, error: "Peça inválida." };
  const parsed = pecaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const { modelos, ...d } = parsed.data;
  const linha = {
    ...d,
    codigo: d.codigo ?? null,
    fabricante: d.fabricante ?? null,
    codigo_fabricante: d.codigo_fabricante ?? null,
    aplicacao: d.aplicacao ?? null,
    localizacao: d.localizacao ?? null,
    estoque_minimo: d.estoque_minimo ?? 0,
  };

  const supabase = await createClient();
  let pecaId = id;
  if (id === null) {
    const { data, error } = await supabase.from("pecas").insert(linha).select("id").single();
    if (error) return error.code === "23505" ? REPETIDA : { ok: false, error: mensagemDeErro(error) };
    pecaId = data.id;
  } else {
    if (linha.codigo === null) return { ok: false, error: "Informe o código.", fieldErrors: { codigo: ["Informe o código"] } };
    const { error, count } = await supabase.from("pecas").update(linha, { count: "exact" }).eq("id", id);
    if (error) return error.code === "23505" ? REPETIDA : { ok: false, error: mensagemDeErro(error) };
    if (count === 0) return { ok: false, error: "Peça não encontrada ou sem permissão." };
  }

  // Motores compatíveis: troca a lista inteira.
  const { data: atuais } = await supabase.from("pecas_aplicacoes").select("modelo_motor_id").eq("peca_id", pecaId!);
  const atuaisIds = new Set((atuais ?? []).map((a) => a.modelo_motor_id));
  const novos = modelos.filter((m) => !atuaisIds.has(m));
  const removidos = [...atuaisIds].filter((m) => !modelos.includes(m));
  if (novos.length) {
    const { error } = await supabase
      .from("pecas_aplicacoes")
      .insert(novos.map((m) => ({ peca_id: pecaId!, modelo_motor_id: m })));
    if (error) return { ok: false, error: mensagemDeErro(error) };
  }
  if (removidos.length) {
    const { error } = await supabase
      .from("pecas_aplicacoes")
      .delete()
      .eq("peca_id", pecaId!)
      .in("modelo_motor_id", removidos);
    if (error) return { ok: false, error: mensagemDeErro(error) };
  }

  atualizarPeca(pecaId!);
  return { ok: true, message: id === null ? "Peça cadastrada." : "Peça atualizada.", data: { id: pecaId! } };
}

const ativoSchema = z.object({ id: z.uuid(), ativo: z.boolean() });

export async function definirPecaAtiva(input: z.input<typeof ativoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const parsed = ativoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("pecas")
    .update({ ativo: parsed.data.ativo }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Peça não encontrada ou sem permissão." };
  atualizarPeca(parsed.data.id);
  return { ok: true, message: parsed.data.ativo ? "Peça reativada." : "Peça desativada." };
}

export async function lancarEntradaManual(input: EntradaManualInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const parsed = entradaManualSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("entrada_manual_estoque", {
    p_peca_id: d.peca_id,
    p_quantidade: d.quantidade!,
    p_custo: d.custo!,
    p_observacao: d.observacao ?? undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizarPeca(d.peca_id);
  return { ok: true, message: "Entrada lançada." };
}

export async function ajustarEstoque(input: AjusteInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_AJUSTE);
  const parsed = ajusteSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("ajustar_estoque", {
    p_peca_id: d.peca_id,
    p_saldo_contado: d.saldo_contado!,
    p_motivo: d.motivo,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizarPeca(d.peca_id);
  return { ok: true, message: "Estoque ajustado." };
}

// -----------------------------------------------------------------------------
// Notas de entrada
// -----------------------------------------------------------------------------
const TAMANHO_MAXIMO = 1024 * 1024;

export async function importarNota(formData: FormData): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const arquivo = formData.get("xml");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false, error: "Escolha o arquivo XML da nota." };
  if (arquivo.size > TAMANHO_MAXIMO) return { ok: false, error: "O arquivo passa de 1 MB. Confira se é o XML da nota." };

  const xml = await arquivo.text();
  let dados;
  try {
    dados = lerNfe(xml);
  } catch (e) {
    if (e instanceof NotaInvalida) return { ok: false, error: e.message };
    console.error("[nfe]", e);
    return { ok: false, error: "Não foi possível ler o XML." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("importar_nota_entrada", { p_dados: dados, p_xml: xml });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/estoque/notas");
  return { ok: true, message: `NF ${dados.numero} importada. Confira os itens.`, data: { id: data as string } };
}

function atualizarNota(id: string) {
  revalidatePath("/estoque/notas");
  revalidatePath(`/estoque/notas/${id}`);
  revalidatePath("/estoque");
}

export async function vincularItem(input: VinculoItemInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const parsed = vinculoItemSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("notas_entrada_itens")
    .update(
      { peca_id: d.acao === "ignorar" ? null : d.peca_id, acao: d.acao, fator_conversao: d.fator_conversao! },
      { count: "exact" },
    )
    .eq("id", d.item_id)
    .eq("nota_id", d.nota_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Esta nota já foi lançada ou você não tem permissão." };
  atualizarNota(d.nota_id);
  return { ok: true, message: d.acao === "ignorar" ? "Item fora do estoque." : "Item ligado à peça." };
}

const itemSchema = z.object({ item_id: z.uuid(), nota_id: z.uuid() });

export async function criarPecaDoItem(input: z.input<typeof itemSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("criar_peca_do_item", { p_item_id: parsed.data.item_id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizarNota(parsed.data.nota_id);
  return { ok: true, message: "Peça cadastrada a partir do item. Complete preço e estoque mínimo depois." };
}

const notaSchema = z.object({ nota_id: z.uuid() });

export async function lancarNota(input: z.input<typeof notaSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const parsed = notaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("lancar_nota_entrada", { p_nota_id: parsed.data.nota_id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizarNota(parsed.data.nota_id);
  return { ok: true, message: "Nota lançada no estoque." };
}

const estornoSchema = z.object({
  nota_id: z.uuid(),
  motivo: z.string().trim().min(3, { error: "Informe o motivo" }).max(300),
});

export async function estornarNota(input: z.input<typeof estornoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_AJUSTE);
  const parsed = estornoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("estornar_nota_entrada", {
    p_nota_id: parsed.data.nota_id,
    p_motivo: parsed.data.motivo,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizarNota(parsed.data.nota_id);
  return { ok: true, message: "Entrada estornada. A nota voltou para conferência." };
}

export async function excluirNota(input: z.input<typeof notaSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const parsed = notaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("notas_entrada")
    .delete({ count: "exact" })
    .eq("id", parsed.data.nota_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Só nota em conferência pode ser excluída." };
  revalidatePath("/estoque/notas");
  return { ok: true, message: "Nota excluída." };
}
