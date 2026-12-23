"use server";

import { revalidatePath } from "next/cache";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { cifrar, decifrar, sha256, tokenAleatorio } from "@/lib/cripto";
import { urlPublica } from "@/lib/env";
import { PROVEDORES, provedorPorId } from "@/lib/cobranca";
import { ErroCobranca } from "@/lib/cobranca/tipos";
import { conectarSchema, type ConectarInput } from "@/lib/validation/financeiro";

const PAPEIS = ["owner", "admin"] as const;

/** Cria o webhook na conta e guarda só o hash do token. */
async function ligarAvisos(tenantId: string, integracaoId: string, provedorId: string, chave: string, email: string) {
  const admin = createAdminClient();
  const { data: cred } = await admin
    .from("integracoes_cobranca_credenciais")
    .select("webhook_externo_id")
    .eq("tenant_id", tenantId)
    .eq("integracao_id", integracaoId)
    .single();
  const token = tokenAleatorio();
  const id = await provedorPorId(provedorId).configurarWebhook(chave, {
    url: urlPublica(`/api/webhooks/${provedorId}`).toString(),
    token,
    email,
    anteriorId: cred?.webhook_externo_id ?? null,
  });
  const { error } = await admin
    .from("integracoes_cobranca_credenciais")
    .update({ webhook_externo_id: id, webhook_token_hash: sha256(token) })
    .eq("tenant_id", tenantId)
    .eq("integracao_id", integracaoId);
  if (error) throw new Error(`webhook: ${error.message}`);
  await admin.from("integracoes_cobranca").update({ webhook_ok: true }).eq("tenant_id", tenantId).eq("id", integracaoId);
}

async function avisosComResultado(...args: Parameters<typeof ligarAvisos>): Promise<ActionResult> {
  try {
    await ligarAvisos(...args);
    return { ok: true, message: "Conta conectada. A baixa automática está ligada." };
  } catch (e) {
    console.error("[cobranca] webhook", e);
    const admin = createAdminClient();
    await admin.from("integracoes_cobranca").update({ webhook_ok: false }).eq("tenant_id", args[0]).eq("id", args[1]);
    return {
      ok: false,
      error: `Conta conectada, mas a baixa automática não foi ligada. ${e instanceof ErroCobranca ? e.message : "Tente ligar de novo."}`,
    };
  } finally {
    revalidatePath("/configuracoes/cobranca");
  }
}

export async function conectarCobranca(input: ConectarInput): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS);
  const parsed = conectarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const { chave } = parsed.data;
  const provedor = PROVEDORES.find((p) => p.id === parsed.data.provedor);
  if (!provedor) return { ok: false, error: "Serviço de cobrança desconhecido." };
  const ambiente = provedor.ambienteDaChave(chave);
  if (!ambiente) {
    const erro = `Esta não parece uma chave de API do ${provedor.nome}.`;
    return { ok: false, error: erro, fieldErrors: { chave: [erro] } };
  }

  let integracaoId: string;
  try {
    const conta = await provedor.conferirConta(chave);
    const { data, error } = await createAdminClient().rpc("salvar_integracao_cobranca", {
      p_tenant: ctx.empresa.id,
      p_provedor: provedor.id,
      p_ambiente: ambiente,
      p_conta_externa_id: conta.id,
      p_conta_nome: conta.nome,
      p_chave_cifrada: cifrar(chave, ctx.empresa.id),
    });
    if (error) return { ok: false, error: mensagemDeErro(error) };
    integracaoId = data as string;
  } catch (e) {
    if (e instanceof ErroCobranca) return { ok: false, error: e.message, fieldErrors: { chave: [e.message] } };
    console.error("[cobranca] conectar", e);
    return { ok: false, error: "Não foi possível conectar. Tente de novo." };
  }
  return avisosComResultado(ctx.empresa.id, integracaoId, provedor.id, chave, ctx.email);
}

export async function religarAvisos(): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS);
  const { data } = await createAdminClient()
    .from("integracoes_cobranca_credenciais")
    .select("chave_cifrada, integracoes_cobranca!inner(id, provedor, ativo)")
    .eq("tenant_id", ctx.empresa.id)
    .eq("integracoes_cobranca.ativo", true)
    .maybeSingle();
  const integ = data?.integracoes_cobranca as unknown as { id: string; provedor: string } | undefined;
  if (!data?.chave_cifrada || !integ) return { ok: false, error: "Nenhum serviço de cobrança conectado." };
  let chave: string;
  try {
    chave = decifrar(data.chave_cifrada, ctx.empresa.id);
  } catch (e) {
    console.error("[cobranca] decifrar", e);
    return { ok: false, error: "Não foi possível ler a chave guardada. Conecte a conta de novo." };
  }
  return avisosComResultado(ctx.empresa.id, integ.id, integ.provedor, chave, ctx.email);
}

export async function desconectarCobranca(): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  const supabase = await createClient();
  const { error } = await supabase.rpc("desconectar_cobranca");
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/configuracoes/cobranca");
  return { ok: true, message: "Conta desconectada. A chave foi apagada." };
}
