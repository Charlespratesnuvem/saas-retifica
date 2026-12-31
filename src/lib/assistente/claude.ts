import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { decifrar } from "@/lib/cripto";
import { serverEnv } from "@/lib/env.server";
import { createAdminClient } from "@/lib/supabase/admin";

export const MODELO = "claude-opus-5-6";

/** Erro com mensagem pronta para o usuário. */
export class ErroAssistente extends Error {}

export function clienteClaude(chave: string) {
  // authToken nulo: só vale a chave da empresa, nunca uma credencial do ambiente.
  return new Anthropic({ apiKey: chave, authToken: null, baseURL: serverEnv().ANTHROPIC_API_URL ?? "https://api.anthropic.com", timeout: 120_000 });
}

export function traduzirErro(e: unknown) {
  if (e instanceof ErroAssistente) return e;
  if (e instanceof Anthropic.AuthenticationError) return new ErroAssistente("A chave da Anthropic não é mais válida. Conecte outra em Configurar assistente.");
  if (e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.NotFoundError)
    return new ErroAssistente("Esta chave da Anthropic não tem acesso ao modelo do assistente.");
  if (e instanceof Anthropic.PaymentRequiredError) return new ErroAssistente("A conta da Anthropic está sem crédito. Coloque crédito em platform.claude.com.");
  if (e instanceof Anthropic.RateLimitError) return new ErroAssistente("O limite de uso da conta da Anthropic foi atingido. Tente de novo em alguns minutos.");
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message))
    return new ErroAssistente("A conta da Anthropic está sem crédito. Coloque crédito em platform.claude.com.");
  console.error("[assistente]", e);
  if (e instanceof Anthropic.APIUserAbortError) return new ErroAssistente("A resposta demorou demais. Tente uma pergunta menor.");
  if (e instanceof Anthropic.APIError) return new ErroAssistente("A Anthropic não respondeu. Tente de novo em instantes.");
  return new ErroAssistente("Não foi possível responder agora. Tente de novo.");
}

/** Consulta gratuita: confere a chave e o acesso ao modelo. */
export async function conferirChave(chave: string) {
  try {
    await clienteClaude(chave).models.retrieve(MODELO);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ErroAssistente("A Anthropic não reconheceu esta chave.");
    throw traduzirErro(e);
  }
}

export async function chaveDaEmpresa(tenantId: string) {
  const { data, error } = await createAdminClient()
    .from("assistente_credenciais")
    .select("chave_cifrada")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`credencial: ${error.message}`);
  if (!data) throw new ErroAssistente("O assistente ainda não está conectado. Conecte em Configurar assistente.");
  try {
    return decifrar(data.chave_cifrada, tenantId);
  } catch (e) {
    console.error("[assistente] decifrar", e);
    throw new ErroAssistente("Não foi possível ler a chave guardada. Conecte de novo em Configurar assistente.");
  }
}
