import { z } from "zod";
import { apenasDigitos, cnpjValido } from "./documentos";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Informe um e-mail válido" }));

const senha = z
  .string()
  .min(8, { error: "A senha precisa ter pelo menos 8 caracteres" })
  .max(72, { error: "A senha pode ter no máximo 72 caracteres" });

/** Campo opcional de formulário: string vazia vira undefined. */
const opcional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

export const loginSchema = z.object({
  email,
  senha: z.string().min(1, { error: "Informe a senha" }),
  next: z.string().optional(),
});
export type LoginInput = z.input<typeof loginSchema>;

export const cadastroSchema = z.object({
  nome: z.string().trim().min(2, { error: "Informe seu nome" }).max(120),
  email,
  senha,
  next: z.string().optional(),
});
export type CadastroInput = z.input<typeof cadastroSchema>;

export const recuperarSenhaSchema = z.object({ email });
export type RecuperarSenhaInput = z.input<typeof recuperarSenhaSchema>;

export const redefinirSenhaSchema = z
  .object({ senha, confirmacao: z.string() })
  .refine((d) => d.senha === d.confirmacao, {
    error: "As senhas não conferem",
    path: ["confirmacao"],
  });
export type RedefinirSenhaInput = z.input<typeof redefinirSenhaSchema>;

const cnpjOpcional = opcional.refine((v) => v === undefined || cnpjValido(v), {
  error: "CNPJ inválido",
});

export const empresaSchema = z.object({
  nome_fantasia: z.string().trim().min(2, { error: "Informe o nome da retífica" }).max(120),
  razao_social: opcional,
  cnpj: cnpjOpcional,
  telefone: opcional,
  email: opcional.pipe(z.email({ error: "Informe um e-mail válido" }).optional()),
});
export type EmpresaInput = z.input<typeof empresaSchema>;

export const empresaCompletaSchema = empresaSchema.extend({
  cep: opcional.refine((v) => v === undefined || apenasDigitos(v).length === 8, {
    error: "CEP deve ter 8 dígitos",
  }),
  logradouro: opcional,
  numero: opcional,
  complemento: opcional,
  bairro: opcional,
  cidade: opcional,
  uf: opcional.refine((v) => v === undefined || /^[A-Za-z]{2}$/.test(v), {
    error: "UF deve ter 2 letras",
  }),
  codigo_ibge: opcional.refine((v) => v === undefined || /^\d{7}$/.test(v), {
    error: "Código IBGE deve ter 7 dígitos",
  }),
});
export type EmpresaCompletaInput = z.input<typeof empresaCompletaSchema>;

export const PAPEIS = ["owner", "admin", "atendente", "tecnico", "financeiro", "contador"] as const;
export type Papel = (typeof PAPEIS)[number];

export const PAPEL_LABEL: Record<Papel, string> = {
  owner: "Dono",
  admin: "Administrador",
  atendente: "Atendente",
  tecnico: "Técnico",
  financeiro: "Financeiro",
  contador: "Contador (vê tudo e corrige dados fiscais)",
};

export const PAPEIS_CONVIDAVEIS = ["admin", "atendente", "tecnico", "financeiro", "contador"] as const;

export const conviteSchema = z.object({
  email,
  role: z.enum(PAPEIS_CONVIDAVEIS, { error: "Escolha um papel" }),
});
export type ConviteInput = z.input<typeof conviteSchema>;

export const alterarPapelSchema = z.object({
  membershipId: z.uuid(),
  role: z.enum(PAPEIS),
});

export const membroAtivoSchema = z.object({
  membershipId: z.uuid(),
  ativo: z.boolean(),
});

export const uuidSchema = z.uuid();
