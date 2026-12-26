import { z } from "zod";
import { CATEGORIAS, FORMAS_PAGAMENTO, METODOS_COBRANCA, TIPOS_LANCAMENTO } from "@/lib/financeiro";
import { numeroBr, opcional } from "@/lib/validation/vendas";

const valor = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const n = numeroBr(v);
  if (n === null || Number.isNaN(n) || Math.round(n * 100) <= 0 || n > 99_999_999) {
    ctx.addIssue({ code: "custom", message: "Informe um valor maior que zero" });
    return z.NEVER;
  }
  return Math.round(n * 100) / 100;
});

const valorOpcional = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const n = numeroBr(v);
  if (n === null) return null;
  if (Number.isNaN(n) || n < 0 || n > 99_999_999) {
    ctx.addIssue({ code: "custom", message: "Valor inválido" });
    return z.NEVER;
  }
  return Math.round(n * 100) / 100;
});

const data = z.iso.date({ error: "Informe a data" });
const quantidade = z.coerce.number({ error: "Informe a quantidade" }).int().min(1).max(60, { error: "Máximo de 60" });
const motivo = z.string().trim().min(3, { error: "Informe o motivo" }).max(500);
const vazioNulo = z
  .union([z.uuid(), z.literal("")])
  .optional()
  .transform((v) => v || null);

export const MODOS = ["unico", "parcelado", "repetir"] as const;

export const lancamentoSchema = z
  .object({
    tipo: z.enum(TIPOS_LANCAMENTO),
    descricao: z.string().trim().min(2, { error: "Informe a descrição" }).max(200),
    categoria: z.string().min(1, { error: "Escolha a categoria" }),
    valor,
    vencimento: data,
    modo: z.enum(MODOS),
    quantidade,
    cliente_id: vazioNulo,
    fornecedor_id: vazioNulo,
    observacao: opcional(1000),
  })
  .refine((d) => d.categoria in CATEGORIAS[d.tipo], { path: ["categoria"], error: "Escolha a categoria" })
  .refine((d) => d.modo === "unico" || d.quantidade >= 2, { path: ["quantidade"], error: "Informe de 2 a 60" });
export type LancamentoInput = z.input<typeof lancamentoSchema>;

export const editarSchema = z.object({
  id: z.uuid(),
  descricao: z.string().trim().min(2, { error: "Informe a descrição" }).max(200),
  categoria: z.string().min(1),
  valor,
  vencimento: data,
  observacao: opcional(1000),
});
export type EditarInput = z.input<typeof editarSchema>;

export const baixaSchema = z.object({
  id: z.uuid(),
  valor,
  data,
  forma: z.enum(FORMAS_PAGAMENTO, { error: "Escolha a forma" }),
  // Rádio sem escolha chega como null.
  restante: z.enum(["desconto", "aberto"]).nullish(),
});
export type BaixaInput = z.input<typeof baixaSchema>;

export const parcelarSchema = z.object({
  id: z.uuid(),
  entrada: valorOpcional,
  quantidade,
  primeiro_vencimento: data,
});
export type ParcelarInput = z.input<typeof parcelarSchema>;

export const motivoSchema = z.object({ id: z.uuid(), motivo });
export type MotivoInput = z.input<typeof motivoSchema>;

export const cobrarSchema = z.object({
  lancamento_id: z.uuid(),
  metodo: z.enum(METODOS_COBRANCA),
  vencimento: data.optional(),
});
export type CobrarInput = z.input<typeof cobrarSchema>;

export const conectarSchema = z.object({
  provedor: z.string().regex(/^[a-z][a-z0-9_]{1,29}$/),
  chave: z.string().trim().min(20, { error: "Cole a chave de API completa" }).max(500),
});
export type ConectarInput = z.input<typeof conectarSchema>;

export const DIFERENCAS = ["desconto", "aberto", "juros", "taxa"] as const;
export const conciliarSchema = z.object({
  linha_id: z.uuid(),
  lancamentos: z.array(z.uuid()).min(1, { error: "Escolha pelo menos uma conta" }).max(50),
  diferenca: z.enum(DIFERENCAS).nullish(),
});
export type ConciliarInput = z.input<typeof conciliarSchema>;

export const lancarLinhaSchema = z.object({
  linha_id: z.uuid(),
  descricao: z.string().trim().min(2, { error: "Informe a descrição" }).max(200),
  categoria: z.string().min(1, { error: "Escolha a categoria" }),
});

export const ignorarLinhaSchema = z
  .object({ linha_id: z.uuid(), motivo: z.enum(["transferencia", "outro"]), observacao: opcional(500) })
  .refine((d) => d.motivo === "transferencia" || (d.observacao ?? "").length >= 3, {
    path: ["observacao"],
    error: "Informe o motivo",
  });
export type IgnorarLinhaInput = z.input<typeof ignorarLinhaSchema>;

export const buscarContasSchema = z.object({ linha_id: z.uuid(), q: z.string().trim().max(80) });
