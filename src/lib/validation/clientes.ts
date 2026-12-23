import { z } from "zod";
import { apenasDigitos, cnpjValido, cpfValido, limparDocumento } from "./documentos";

/** Campo opcional de formulário: string vazia vira undefined. */
const opcional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const emailOpcional = opcional.pipe(z.email({ error: "Informe um e-mail válido" }).optional());

export const TIPOS_CLIENTE = ["pf", "oficina_parceira", "frotista_pj"] as const;
export type TipoCliente = (typeof TIPOS_CLIENTE)[number];

export const TIPO_CLIENTE_LABEL: Record<TipoCliente, string> = {
  pf: "Cliente final (PF)",
  oficina_parceira: "Oficina parceira",
  frotista_pj: "Frotista / Indústria (PJ)",
};

/** Indicador da IE do destinatário na NF-e (campo indIEDest). */
export const INDICADORES_IE = ["9", "1", "2"] as const;
export const INDICADOR_IE_LABEL: Record<(typeof INDICADORES_IE)[number], string> = {
  "9": "Não contribuinte de ICMS",
  "1": "Contribuinte de ICMS (tem inscrição estadual)",
  "2": "Contribuinte isento de inscrição",
};

export const clienteSchema = z
  .object({
    tipo: z.enum(TIPOS_CLIENTE, { error: "Escolha o tipo de cliente" }),
    nome: z.string().trim().min(2, { error: "Informe o nome" }).max(160),
    razao_social: opcional,
    cpf_cnpj: z.string().trim().min(1, { error: "Informe o documento" }),
    ie: opcional,
    indicador_ie: z.enum(INDICADORES_IE, { error: "Escolha uma opção" }),
    im: opcional.refine((v) => v === undefined || v.length <= 15, { error: "Até 15 caracteres" }),
    email: emailOpcional,
    telefone: opcional,
    whatsapp: opcional,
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
    observacoes: opcional,
  })
  .superRefine((d, ctx) => {
    if (d.tipo === "pf") {
      if (!cpfValido(d.cpf_cnpj)) ctx.addIssue({ code: "custom", path: ["cpf_cnpj"], message: "CPF inválido" });
    } else if (!cnpjValido(d.cpf_cnpj)) {
      ctx.addIssue({ code: "custom", path: ["cpf_cnpj"], message: "CNPJ inválido" });
    }
    if (d.indicador_ie === "1" && !/^\d{2,14}$/.test(apenasDigitos(d.ie ?? ""))) {
      ctx.addIssue({ code: "custom", path: ["ie"], message: "Informe a inscrição estadual do contribuinte" });
    }
  });
export type ClienteInput = z.input<typeof clienteSchema>;

export const contatoSchema = z.object({
  cliente_id: z.uuid(),
  nome: z.string().trim().min(2, { error: "Informe o nome" }).max(120),
  cargo: opcional,
  telefone: opcional,
  email: emailOpcional,
});
export type ContatoInput = z.input<typeof contatoSchema>;

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23), guardada sem hífen e em maiúsculas. */
const placa = opcional
  .transform((v) => (v ? v.replace(/[^A-Za-z0-9]/g, "").toUpperCase() : undefined))
  .refine((v) => v === undefined || /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(v), {
    error: "Placa inválida",
  });

const inteiroOpcional = (min: number, max: number, msg: string) =>
  opcional
    .transform((v) => (v === undefined ? undefined : Number(apenasDigitos(v))))
    .refine((v) => v === undefined || (Number.isInteger(v) && v >= min && v <= max), { error: msg });

export const motorSchema = z
  .object({
    cliente_id: z.uuid(),
    modelo_motor_id: opcional.pipe(z.uuid().optional()),
    descricao: opcional,
    numero_motor: opcional,
    numero_serie: opcional,
    aplicacao: opcional,
    placa,
    km_atual: inteiroOpcional(0, 9_999_999, "Quilometragem inválida"),
    observacoes: opcional,
  })
  .refine((d) => d.modelo_motor_id || d.descricao, {
    error: "Escolha um modelo ou descreva o motor",
    path: ["descricao"],
  });
export type MotorInput = z.input<typeof motorSchema>;

export const COMBUSTIVEIS = ["gasolina", "etanol", "flex", "diesel", "gnv", "outro"] as const;
export const COMBUSTIVEL_LABEL: Record<(typeof COMBUSTIVEIS)[number], string> = {
  gasolina: "Gasolina",
  etanol: "Etanol",
  flex: "Flex",
  diesel: "Diesel",
  gnv: "GNV",
  outro: "Outro",
};

export const modeloMotorSchema = z.object({
  fabricante: z.string().trim().min(1, { error: "Informe o fabricante" }).max(80),
  modelo: z.string().trim().min(1, { error: "Informe o modelo" }).max(120),
  cilindros: inteiroOpcional(1, 16, "Entre 1 e 16 cilindros"),
  combustivel: opcional.pipe(z.enum(COMBUSTIVEIS).optional()),
  cilindrada_cc: inteiroOpcional(50, 30000, "Cilindrada entre 50 e 30.000 cc"),
  observacoes: opcional,
});
export type ModeloMotorInput = z.input<typeof modeloMotorSchema>;

/** Formata CPF ou CNPJ guardado sem pontuação. */
export function formatarDocumento(doc: string) {
  const d = limparDocumento(doc);
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(.{2})(.{3})(.{3})(.{4})(.{2})/, "$1.$2.$3/$4-$5");
  return doc;
}

export function formatarPlaca(placa: string | null) {
  if (!placa) return "";
  return /^[A-Z]{3}[0-9]{4}$/.test(placa) ? `${placa.slice(0, 3)}-${placa.slice(3)}` : placa;
}
