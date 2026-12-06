"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { leadSchema, type LeadInput } from "@/lib/validation/vendas";

const PAPEIS_VENDAS = ["owner", "admin", "atendente"] as const;

function caminhosLead(id?: string) {
  revalidatePath("/vendas");
  if (id) revalidatePath(`/vendas/leads/${id}`);
}

function linha(d: z.output<typeof leadSchema>) {
  return {
    nome: d.nome,
    telefone: d.telefone ?? null,
    email: d.email ?? null,
    empresa: d.empresa ?? null,
    motor: d.motor ?? null,
    mensagem: d.mensagem ?? null,
    canal: d.canal,
    utm_source: d.utm_source ?? null,
    utm_medium: d.utm_medium ?? null,
    utm_campaign: d.utm_campaign ?? null,
    utm_content: d.utm_content ?? null,
    utm_term: d.utm_term ?? null,
  };
}

export async function salvarLead(id: string | null, input: LeadInput): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_VENDAS);
  if (id !== null && !z.uuid().safeParse(id).success) return { ok: false, error: "Lead inválido." };
  const parsed = leadSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  if (id === null) {
    const { data, error } = await supabase.from("leads").insert(linha(parsed.data)).select("id").single();
    if (error) return { ok: false, error: mensagemDeErro(error) };
    caminhosLead();
    return { ok: true, message: "Lead cadastrado.", data: { id: data.id } };
  }
  const { error, count } = await supabase.from("leads").update(linha(parsed.data), { count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Lead não encontrado ou sem permissão." };
  caminhosLead(id);
  return { ok: true, message: "Lead salvo.", data: { id } };
}

const perdidoSchema = z.object({
  lead_id: z.uuid(),
  motivo_id: z.uuid({ error: "Escolha o motivo" }),
  observacao: z.string().trim().max(500).optional(),
});

export async function marcarPerdido(input: z.input<typeof perdidoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_VENDAS);
  const parsed = perdidoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { data: lead } = await supabase.from("leads").select("os_id").eq("id", parsed.data.lead_id).maybeSingle();
  const { error } = await supabase.rpc("marcar_lead_perdido", {
    p_lead_id: parsed.data.lead_id,
    p_motivo_id: parsed.data.motivo_id,
    p_observacao: parsed.data.observacao || undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  caminhosLead(parsed.data.lead_id);
  if (lead?.os_id) {
    revalidatePath("/os");
    revalidatePath(`/os/${lead.os_id}`);
  }
  return { ok: true, message: lead?.os_id ? "Lead perdido e OS cancelada." : "Lead marcado como perdido." };
}

export async function reabrirLead(id: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_VENDAS);
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Lead inválido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reabrir_lead", { p_lead_id: id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  caminhosLead(id);
  return { ok: true, message: "Lead reaberto." };
}

const vincularSchema = z.object({ lead_id: z.uuid(), cliente_id: z.uuid() });

export async function vincularCliente(input: z.input<typeof vincularSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_VENDAS);
  const parsed = vincularSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("vincular_lead_cliente", {
    p_lead_id: parsed.data.lead_id,
    p_cliente_id: parsed.data.cliente_id,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  caminhosLead(parsed.data.lead_id);
  return { ok: true, message: "Cliente vinculado ao lead." };
}

export async function excluirLead(id: string): Promise<ActionResult> {
  await requireEmpresa(["owner", "admin"]);
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Lead inválido." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("leads").delete({ count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Só leads sem OS podem ser excluídos." };
  caminhosLead();
  return { ok: true, message: "Lead excluído." };
}
