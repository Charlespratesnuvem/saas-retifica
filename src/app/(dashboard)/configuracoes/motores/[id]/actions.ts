"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { toleranciaSchema, type ToleranciaInput } from "@/lib/validation/analise";

const PAPEIS_FICHA = ["owner", "admin", "tecnico"] as const;

export async function salvarTolerancia(id: string | null, input: ToleranciaInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FICHA);
  if (id !== null && !z.uuid().safeParse(id).success) return { ok: false, error: "Medida inválida." };
  const parsed = toleranciaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const diametro = d.tipo === "diametro";
  const linha = {
    componente: d.componente,
    medida: d.medida,
    tipo: d.tipo,
    unidade: d.unidade,
    posicoes: d.posicoes,
    valor_nominal: d.valor_nominal ?? null,
    minimo: d.minimo ?? null,
    maximo: d.maximo ?? null,
    max_ovalizacao: diametro ? (d.max_ovalizacao ?? null) : null,
    max_conicidade: diametro ? (d.max_conicidade ?? null) : null,
  };

  const supabase = await createClient();
  if (id === null) {
    const { count } = await supabase
      .from("tolerancias")
      .select("id", { count: "exact", head: true })
      .eq("modelo_motor_id", d.modelo_motor_id);
    const { error } = await supabase
      .from("tolerancias")
      .insert({ ...linha, modelo_motor_id: d.modelo_motor_id, ordem: (count ?? 0) + 1 });
    if (error) return { ok: false, error: mensagemDeErro(error) };
  } else {
    const { error, count } = await supabase
      .from("tolerancias")
      .update(linha, { count: "exact" })
      .eq("id", id)
      .eq("modelo_motor_id", d.modelo_motor_id);
    if (error) return { ok: false, error: mensagemDeErro(error) };
    if (count === 0) return { ok: false, error: "Medida não encontrada ou sem permissão." };
  }

  revalidatePath(`/configuracoes/motores/${d.modelo_motor_id}`);
  return { ok: true, message: id === null ? "Medida adicionada." : "Medida salva." };
}

const ativoSchema = z.object({ id: z.uuid(), modelo_motor_id: z.uuid(), ativo: z.boolean() });

export async function definirToleranciaAtiva(input: z.input<typeof ativoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FICHA);
  const parsed = ativoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("tolerancias")
    .update({ ativo: parsed.data.ativo }, { count: "exact" })
    .eq("id", parsed.data.id)
    .eq("modelo_motor_id", parsed.data.modelo_motor_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Medida não encontrada ou sem permissão." };
  revalidatePath(`/configuracoes/motores/${parsed.data.modelo_motor_id}`);
  return { ok: true, message: parsed.data.ativo ? "Medida reativada." : "Medida desativada." };
}

export async function criarFichaPadrao(modeloId: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FICHA);
  if (!z.uuid().safeParse(modeloId).success) return { ok: false, error: "Modelo inválido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("criar_ficha_padrao", { p_modelo_id: modeloId });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath(`/configuracoes/motores/${modeloId}`);
  return { ok: true, message: "Ficha padrão criada. Preencha os valores do manual do fabricante." };
}
