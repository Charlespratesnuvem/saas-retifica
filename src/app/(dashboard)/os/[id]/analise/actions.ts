"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";

const PAPEIS_ANALISE = ["owner", "admin", "tecnico"] as const;

function revalidar(osId: string) {
  revalidatePath(`/os/${osId}`);
  revalidatePath(`/os/${osId}/analise`);
}

const iniciarSchema = z.object({ os_id: z.uuid(), modelo_motor_id: z.uuid().optional() });

export async function iniciarAnalise(input: z.input<typeof iniciarSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ANALISE);
  const parsed = iniciarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("iniciar_analise", {
    p_os_id: parsed.data.os_id,
    p_modelo_id: parsed.data.modelo_motor_id,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidar(parsed.data.os_id);
  return { ok: true, message: "Análise iniciada." };
}

const leitura = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 1_000_000), { error: "Leitura inválida" });

const medicoesSchema = z.object({
  os_id: z.uuid(),
  analise_id: z.uuid(),
  medicoes: z
    .array(
      z.object({
        tolerancia_id: z.uuid(),
        posicao: z.number().int().min(1).max(16),
        leituras: z.array(leitura).min(1).max(4),
      }),
    )
    .max(500),
});

export type MedicoesInput = z.input<typeof medicoesSchema>;

/**
 * Grava as leituras da tela. Posição com todas as leituras em branco é
 * apagada; posição parcialmente preenchida é recusada.
 */
export async function salvarMedicoes(input: MedicoesInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ANALISE);
  const parsed = medicoesSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const { os_id, analise_id, medicoes } = parsed.data;

  const incompletas = medicoes.filter((m) => m.leituras.some((l) => l === null) && m.leituras.some((l) => l !== null));
  if (incompletas.length) {
    return { ok: false, error: "Há posições com leituras incompletas. Preencha todas ou deixe todas em branco." };
  }

  const supabase = await createClient();
  const { data: existentes, error: erroLeitura } = await supabase
    .from("analise_medicoes")
    .select("id, tolerancia_id, posicao, leituras")
    .eq("analise_id", analise_id);
  if (erroLeitura) return { ok: false, error: mensagemDeErro(erroLeitura) };
  const porChave = new Map((existentes ?? []).map((e) => [`${e.tolerancia_id}:${e.posicao}`, e]));

  const inserir: { analise_id: string; tolerancia_id: string; posicao: number; leituras: number[] }[] = [];
  const apagar: string[] = [];
  const atualizar: { id: string; leituras: number[] }[] = [];

  for (const m of medicoes) {
    const atual = porChave.get(`${m.tolerancia_id}:${m.posicao}`);
    const vazia = m.leituras.every((l) => l === null);
    if (vazia) {
      if (atual) apagar.push(atual.id);
      continue;
    }
    const leituras = m.leituras as number[];
    if (!atual) {
      inserir.push({ analise_id, tolerancia_id: m.tolerancia_id, posicao: m.posicao, leituras });
    } else if (JSON.stringify((atual.leituras as number[]).map(Number)) !== JSON.stringify(leituras)) {
      atualizar.push({ id: atual.id, leituras });
    }
  }

  if (apagar.length) {
    const { error } = await supabase.from("analise_medicoes").delete().in("id", apagar);
    if (error) return { ok: false, error: mensagemDeErro(error) };
  }
  for (const u of atualizar) {
    const { error, count } = await supabase
      .from("analise_medicoes")
      .update({ leituras: u.leituras }, { count: "exact" })
      .eq("id", u.id);
    if (error) return { ok: false, error: mensagemDeErro(error) };
    if (count === 0) return { ok: false, error: "A análise não está mais aberta para edição." };
  }
  if (inserir.length) {
    const { error } = await supabase.from("analise_medicoes").insert(inserir);
    if (error) {
      if (error.code === "42501") return { ok: false, error: "A análise não está mais aberta para edição." };
      return { ok: false, error: mensagemDeErro(error) };
    }
  }

  revalidar(os_id);
  const total = inserir.length + atualizar.length + apagar.length;
  return { ok: true, message: total ? "Medições salvas." : "Nenhuma alteração nas medições." };
}

const diagnosticoSchema = z.object({
  os_id: z.uuid(),
  analise_id: z.uuid(),
  diagnostico: z.string().trim().max(5000),
  recomendacoes: z.string().trim().max(5000),
});

export async function salvarDiagnostico(input: z.input<typeof diagnosticoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ANALISE);
  const parsed = diagnosticoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("analises_dimensionais")
    .update({ diagnostico: d.diagnostico || null, recomendacoes: d.recomendacoes || null }, { count: "exact" })
    .eq("id", d.analise_id)
    .eq("os_id", d.os_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "A análise não está mais aberta para edição." };
  revalidar(d.os_id);
  return { ok: true, message: "Diagnóstico salvo." };
}

const idsSchema = z.object({ os_id: z.uuid(), analise_id: z.uuid() });

export async function concluirAnalise(input: z.input<typeof idsSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ANALISE);
  const parsed = idsSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("concluir_analise", { p_analise_id: parsed.data.analise_id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidar(parsed.data.os_id);
  return { ok: true, message: "Análise concluída." };
}

export async function reabrirAnalise(input: z.input<typeof idsSchema>): Promise<ActionResult> {
  await requireEmpresa(["owner", "admin"]);
  const parsed = idsSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("reabrir_analise", { p_analise_id: parsed.data.analise_id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidar(parsed.data.os_id);
  return { ok: true, message: "Análise reaberta." };
}
