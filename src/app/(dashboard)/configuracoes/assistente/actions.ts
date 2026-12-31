"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { cifrar } from "@/lib/cripto";
import { enviarEmail } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { ErroAssistente, conferirChave } from "@/lib/assistente/claude";
import { montarResumo } from "@/lib/assistente/resumo";

const chaveSchema = z.object({
  chave: z.string().trim().regex(/^sk-ant-[\w-]{10,300}$/, { error: "A chave da Anthropic começa com sk-ant-" }),
});

export async function conectarAssistente(dados: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_ASSISTENTE);
  const parsed = chaveSchema.safeParse({ chave: dados.get("chave") });
  if (!parsed.success) return invalido(parsed.error);
  try {
    await conferirChave(parsed.data.chave);
    const admin = createAdminClient();
    const { error } = await admin
      .from("assistente_credenciais")
      .upsert({ tenant_id: ctx.empresa.id, chave_cifrada: cifrar(parsed.data.chave, ctx.empresa.id), updated_at: new Date().toISOString() });
    if (error) throw new Error(`credencial: ${error.message}`);
    const { error: erroConfig } = await admin.from("assistente_config").upsert({ tenant_id: ctx.empresa.id, conectado: true });
    if (erroConfig) throw new Error(`config: ${erroConfig.message}`);
  } catch (e) {
    if (e instanceof ErroAssistente) return { ok: false, error: e.message, fieldErrors: { chave: [e.message] } };
    console.error("[assistente] conectar", e);
    return { ok: false, error: "Não foi possível conectar. Tente de novo." };
  }
  revalidatePath("/configuracoes/assistente");
  return { ok: true, message: "Assistente conectado." };
}

export async function desconectarAssistente(): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_ASSISTENTE);
  const admin = createAdminClient();
  const { error } = await admin.from("assistente_credenciais").delete().eq("tenant_id", ctx.empresa.id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  await admin.from("assistente_config").update({ conectado: false }).eq("tenant_id", ctx.empresa.id);
  revalidatePath("/configuracoes/assistente");
  return { ok: true, message: "Assistente desconectado. A chave foi apagada." };
}

const resumoSchema = z.object({ ligado: z.boolean(), hora: z.coerce.number().int().min(0).max(23) });

export async function salvarResumo(dados: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ASSISTENTE);
  const parsed = resumoSchema.safeParse({ ligado: dados.get("ligado") === "on", hora: dados.get("hora") });
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("salvar_resumo_diario", { p_ligado: parsed.data.ligado, p_hora: parsed.data.hora });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/configuracoes/assistente");
  return { ok: true, message: parsed.data.ligado ? `Resumo ligado, todo dia às ${parsed.data.hora}h.` : "Resumo desligado." };
}

/** Manda o resumo agora, só para quem pediu. */
export async function enviarResumoAgora(): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_ASSISTENTE);
  try {
    const { ok } = await enviarEmail({ para: ctx.email, ...(await montarResumo(ctx.empresa.id, ctx.empresa.nome_fantasia)) });
    return ok ? { ok: true, message: `Resumo enviado para ${ctx.email}.` } : { ok: false, error: "O e-mail não pôde ser enviado. Tente de novo." };
  } catch (e) {
    console.error("[resumo] agora", e);
    return { ok: false, error: "Não foi possível montar o resumo. Tente de novo." };
  }
}
