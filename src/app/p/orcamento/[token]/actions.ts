"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { ipDaRequisicao, navegadorDaRequisicao } from "@/lib/ip";

const token = z.string().regex(/^[0-9a-f]{48}$/, { error: "Link inválido" });

const aprovarSchema = z.object({
  token,
  nome: z.string().trim().min(3, { error: "Informe o seu nome completo" }).max(120),
  aceite: z.literal(true, { error: "Confirme que leu e aprova o orçamento" }),
});

export async function aprovarOrcamento(input: z.input<typeof aprovarSchema>): Promise<ActionResult> {
  const parsed = aprovarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const { error } = await createAdminClient().rpc("aprovar_orcamento_publico", {
    p_token: parsed.data.token,
    p_nome: parsed.data.nome,
    p_ip: (await ipDaRequisicao()) ?? undefined,
    p_user_agent: (await navegadorDaRequisicao()) ?? undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath(`/p/orcamento/${parsed.data.token}`);
  return { ok: true, message: "Orçamento aprovado. Obrigado!" };
}

const recusarSchema = z.object({
  token,
  motivo: z.string().trim().max(500).optional(),
});

export async function recusarOrcamento(input: z.input<typeof recusarSchema>): Promise<ActionResult> {
  const parsed = recusarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const { error } = await createAdminClient().rpc("recusar_orcamento_publico", {
    p_token: parsed.data.token,
    p_motivo: parsed.data.motivo || "Sem motivo informado",
    p_ip: (await ipDaRequisicao()) ?? undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath(`/p/orcamento/${parsed.data.token}`);
  return { ok: true, message: "Recebemos a sua resposta. A retífica vai entrar em contato." };
}
