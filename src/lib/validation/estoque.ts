import { z } from "zod";
import { CONDICOES } from "@/lib/estoque";
import { dinheiro, numeroBr, opcional } from "@/lib/validation/vendas";

/** Número decimal digitado no formato brasileiro; vazio vira null. */
const decimal = (opts: { obrigatorio?: boolean; min?: number; max?: number; positivo?: boolean; casas?: number; rotulo?: string }) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const n = numeroBr(v);
    if (n === null) {
      if (opts.obrigatorio) ctx.addIssue({ code: "custom", message: `Informe ${opts.rotulo ?? "o valor"}` });
      return null;
    }
    const min = opts.min ?? 0;
    if (Number.isNaN(n) || n < min || (opts.positivo && n <= 0) || n > (opts.max ?? 9_999_999)) {
      ctx.addIssue({ code: "custom", message: "Valor inválido" });
      return null;
    }
    const f = 10 ** (opts.casas ?? 3);
    return Math.round(n * f) / f;
  });

const digitos = (tamanho: string, mensagem: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/[.\s-]/g, ""))
    .refine((v) => v === "" || new RegExp(`^[0-9]{${tamanho}}$`).test(v), { error: mensagem })
    .transform((v) => (v === "" ? null : v));

export const pecaSchema = z.object({
  codigo: opcional(30),
  descricao: z.string().trim().min(2, { error: "Informe a descrição" }).max(160),
  fabricante: opcional(80),
  codigo_fabricante: opcional(60),
  aplicacao: opcional(500),
  unidade: z.string().trim().toLowerCase().min(1, { error: "Informe a unidade" }).max(10),
  localizacao: opcional(60),
  estoque_minimo: decimal({ max: 999_999 }),
  preco_venda: dinheiro(false),
  preco_oficina: dinheiro(false),
  preco_frotista: dinheiro(false),
  ncm: digitos("8", "NCM tem 8 dígitos"),
  cest: digitos("7", "CEST tem 7 dígitos"),
  origem: z
    .string()
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 8), { error: "Origem inválida" }),
  cfop: digitos("4", "CFOP tem 4 dígitos"),
  csosn_cst: digitos("2,3", "CST/CSOSN tem 2 ou 3 dígitos"),
  grupo_fiscal_id: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  gtin: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || /^([0-9]{8}|[0-9]{12,14})$/.test(v), { error: "Código de barras com 8, 12, 13 ou 14 dígitos" })
    .transform((v) => (v === "" ? null : v)),
  condicao: z.enum(CONDICOES),
  peso_kg: decimal({ positivo: true, max: 10_000 }),
  altura_cm: decimal({ positivo: true, max: 10_000, casas: 1 }),
  largura_cm: decimal({ positivo: true, max: 10_000, casas: 1 }),
  comprimento_cm: decimal({ positivo: true, max: 10_000, casas: 1 }),
  modelos: z.array(z.uuid()).max(200).default([]),
});
export type PecaInput = z.input<typeof pecaSchema>;

export const entradaManualSchema = z.object({
  peca_id: z.uuid(),
  quantidade: decimal({ obrigatorio: true, positivo: true, max: 999_999, rotulo: "a quantidade" }),
  custo: decimal({ obrigatorio: true, max: 9_999_999, casas: 4, rotulo: "o custo unitário" }),
  observacao: opcional(500),
});
export type EntradaManualInput = z.input<typeof entradaManualSchema>;

export const ajusteSchema = z.object({
  peca_id: z.uuid(),
  saldo_contado: decimal({ obrigatorio: true, max: 999_999, rotulo: "o saldo contado" }),
  motivo: z.string().trim().min(3, { error: "Informe o motivo" }).max(500),
});
export type AjusteInput = z.input<typeof ajusteSchema>;

export const vinculoItemSchema = z.object({
  item_id: z.uuid(),
  nota_id: z.uuid(),
  peca_id: z.uuid().nullable(),
  acao: z.enum(["estoque", "ignorar"]),
  fator_conversao: decimal({ obrigatorio: true, positivo: true, max: 100_000, casas: 4, rotulo: "o fator" }),
});
export type VinculoItemInput = z.input<typeof vinculoItemSchema>;

/** Nota lida do XML, no formato que a função importar_nota_entrada recebe. */
const valor = z.number().finite().min(0).max(1e12);
export const notaDadosSchema = z.object({
  chave: z.string().regex(/^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/),
  numero: z.number().int().positive(),
  serie: z.number().int().min(0),
  modelo: z.literal(55),
  emissao: z.string().min(10),
  natureza_operacao: z.string().max(200).optional(),
  destinatario_cnpj: z.string().optional(),
  emitente: z.object({
    cpf_cnpj: z.string().regex(/^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$/),
    nome: z.string().min(1).max(200),
    nome_fantasia: z.string().max(200).optional(),
    ie: z.string().max(20).optional(),
    telefone: z.string().max(20).optional(),
    email: z.string().max(200).optional(),
    cidade: z.string().max(80).optional(),
    uf: z.string().max(2).optional(),
  }),
  totais: z.object({
    produtos: valor,
    frete: valor,
    seguro: valor,
    desconto: valor,
    outros: valor,
    ipi: valor,
    icms_st: valor,
    total: valor,
  }),
  duplicatas: z.array(z.object({ numero: z.string().max(60), vencimento: z.string().max(10), valor })).max(120),
  itens: z
    .array(
      z.object({
        numero_item: z.number().int().positive(),
        codigo_produto: z.string().min(1).max(60),
        descricao: z.string().min(1).max(200),
        gtin: z.string().max(14).optional(),
        ncm: z.string().max(8).optional(),
        cest: z.string().max(7).optional(),
        cfop: z.string().max(4).optional(),
        origem: z.string().max(1).optional(),
        unidade: z.string().max(10),
        quantidade: z.number().positive().max(1e9),
        valor_unitario: valor,
        valor_produto: valor,
        custo_total: valor,
      }),
    )
    .min(1)
    .max(990),
});
export type NotaDados = z.infer<typeof notaDadosSchema>;
