import "server-only";
import { z } from "zod";

const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  /** Segredo HS256 do Supabase. Assina o JWT de 1 minuto das consultas da IA (MCP). */
  SUPABASE_JWT_SECRET: z.string().min(32).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).default("Retífica <nao-responda@autoprates.com.br>"),
  /** 32 bytes em base64 (openssl rand -base64 32). Cifra chaves de API das empresas. */
  CREDENCIAIS_CHAVE: z.string().min(1).optional(),
  /** Só para testes: troca o endereço do Asaas por um simulador. */
  ASAAS_API_URL: z.url().optional(),
  /** Só para testes: troca o endereço da Focus NFe por um simulador. */
  FOCUSNFE_API_URL: z.url().optional(),
  /** Só para testes: troca o endereço da Anthropic por um simulador. */
  ANTHROPIC_API_URL: z.url().optional(),
});

export function serverEnv() {
  return serverSchema.parse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || undefined,
    SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET || undefined,
    RESEND_API_KEY: process.env.RESEND_API_KEY || undefined,
    EMAIL_FROM: process.env.EMAIL_FROM || undefined,
    CREDENCIAIS_CHAVE: process.env.CREDENCIAIS_CHAVE || undefined,
    ASAAS_API_URL: process.env.ASAAS_API_URL || undefined,
    FOCUSNFE_API_URL: process.env.FOCUSNFE_API_URL || undefined,
    ANTHROPIC_API_URL: process.env.ANTHROPIC_API_URL || undefined,
  });
}
