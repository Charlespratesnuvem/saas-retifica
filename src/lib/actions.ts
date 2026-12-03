import type { z } from "zod";

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

/** Resultado de validação Zod com falha, no formato de ActionResult. */
export function invalido(error: z.ZodError): ActionResult<never> {
  const flat: Record<string, string[] | undefined> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    (flat[key] ??= []).push(issue.message);
  }
  return { ok: false, error: "Confira os campos destacados", fieldErrors: flat };
}

/** Códigos que as funções do banco usam para erros de regra de negócio. */
const CODIGOS_DE_NEGOCIO = new Set(["42501", "22023", "P0002", "23505"]);

/**
 * Converte um erro do Supabase/Postgres numa mensagem para o usuário.
 * Mensagens das nossas funções SQL já estão em português e podem ser exibidas.
 */
export function mensagemDeErro(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return "Erro inesperado. Tente novamente.";
  if (error.code && CODIGOS_DE_NEGOCIO.has(error.code) && error.message) {
    if (error.code === "23505" && error.message.includes("duplicate key")) {
      return "Já existe um registro com esses dados.";
    }
    return error.message;
  }
  console.error("[supabase]", error);
  return "Erro inesperado. Tente novamente.";
}

/** Aceita só caminhos internos em ?next=, para evitar redirecionamento aberto. */
export function caminhoSeguro(next: string | null | undefined, padrao = "/painel") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return padrao;
  }
  return next;
}
