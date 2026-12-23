import { z } from "zod";
import { CANAIS } from "@/lib/vendas";

/** Campo opcional de formulário: string vazia vira undefined. */
export const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Máximo de ${max} caracteres` })
    .transform((v) => (v === "" ? undefined : v))
    .optional();

const telefone = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ""))
  .transform((v) => (v.length >= 12 && v.startsWith("55") ? v.slice(2) : v))
  .refine((v) => v === "" || (v.length >= 10 && v.length <= 11), { error: "Telefone com DDD, ex.: (11) 98888-7777" })
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const email = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => (v === "" ? undefined : v))
  .pipe(z.email({ error: "Informe um e-mail válido" }).optional())
  .optional();

/** Valor em reais digitado no formato brasileiro ("1.234,56") ou com ponto. */
export function numeroBr(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = v.trim().replace(/\s|R\$/g, "");
  if (s === "") return null;
  const normal = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normal);
  return Number.isFinite(n) ? n : NaN;
}

export const dinheiro = (obrigatorio: boolean) =>
  z
    .union([z.string(), z.number()])
    .transform((v, ctx) => {
      const n = numeroBr(v);
      if (n === null) {
        if (obrigatorio) ctx.addIssue({ code: "custom", message: "Informe o valor" });
        return null;
      }
      if (Number.isNaN(n) || n < 0 || n > 99_999_999) {
        ctx.addIssue({ code: "custom", message: "Valor inválido" });
        return null;
      }
      return Math.round(n * 100) / 100;
    });

export const leadSchema = z.object({
  nome: z.string().trim().min(2, { error: "Informe o nome" }).max(160),
  telefone,
  email,
  empresa: opcional(160),
  motor: opcional(200),
  mensagem: opcional(2000),
  canal: z.enum(CANAIS, { error: "Escolha o canal" }),
  utm_source: opcional(120),
  utm_medium: opcional(120),
  utm_campaign: opcional(120),
  utm_content: opcional(120),
  utm_term: opcional(120),
});
export type LeadInput = z.input<typeof leadSchema>;

/** Corpo aceito pelo webhook e pelo formulário público. */
export const leadExternoSchema = z.object({
  nome: z.string().trim().min(2).max(160),
  telefone: z.string().trim().max(40).optional(),
  whatsapp: z.string().trim().max(40).optional(),
  email: z.string().trim().max(200).optional(),
  empresa: z.string().trim().max(160).optional(),
  motor: z.string().trim().max(200).optional(),
  mensagem: z.string().trim().max(2000).optional(),
  canal: z.enum(CANAIS).optional(),
  utm_source: z.string().trim().max(120).optional(),
  utm_medium: z.string().trim().max(120).optional(),
  utm_campaign: z.string().trim().max(120).optional(),
  utm_content: z.string().trim().max(120).optional(),
  utm_term: z.string().trim().max(120).optional(),
  pagina_origem: z.string().trim().max(500).optional(),
});
export type LeadExterno = z.output<typeof leadExternoSchema>;

export const servicoSchema = z.object({
  codigo: opcional(30),
  descricao: z.string().trim().min(2, { error: "Informe a descrição" }).max(160),
  unidade: z.string().trim().min(1, { error: "Informe a unidade" }).max(10),
  preco: dinheiro(false),
  preco_oficina: dinheiro(false),
  preco_frotista: dinheiro(false),
  grupo_fiscal_id: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
});
export type ServicoInput = z.input<typeof servicoSchema>;

export const itemOrcamentoSchema = z
  .object({
    os_id: z.uuid(),
    tipo: z.enum(["servico", "peca"]),
    servico_id: z.uuid().optional(),
    peca_id: z.uuid().optional(),
    descricao: z.string().trim().min(2, { error: "Informe a descrição" }).max(200),
    quantidade: z
      .union([z.string(), z.number()])
      .transform((v, ctx) => {
        const n = numeroBr(v);
        if (n === null || Number.isNaN(n) || n <= 0 || n > 99_999) {
          ctx.addIssue({ code: "custom", message: "Quantidade inválida" });
          return 0;
        }
        return Math.round(n * 1000) / 1000;
      }),
    unidade: z.string().trim().min(1).max(10).default("un"),
    valor_unitario: dinheiro(false),
    origem_peca: z.enum(["retifica", "cliente"]).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.tipo === "peca" && !d.origem_peca) {
      ctx.addIssue({ code: "custom", path: ["origem_peca"], message: "Diga se a peça é da retífica ou do cliente" });
    }
    if (d.tipo === "peca" && d.origem_peca === "retifica" && !d.valor_unitario) {
      ctx.addIssue({ code: "custom", path: ["valor_unitario"], message: "Informe o valor da peça" });
    }
    if (d.tipo === "servico" && d.valor_unitario === null) {
      ctx.addIssue({ code: "custom", path: ["valor_unitario"], message: "Informe o valor do serviço" });
    }
  });
export type ItemOrcamentoInput = z.input<typeof itemOrcamentoSchema>;

export const dadosOrcamentoSchema = z.object({
  os_id: z.uuid(),
  desconto: dinheiro(false),
  prazo_dias: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v.replace(/\D/g, ""))))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 365), { error: "Prazo de 1 a 365 dias" }),
  validade: z.union([z.literal(""), z.iso.date({ error: "Data inválida" })]).transform((v) => v || null),
  condicoes: opcional(1000),
});
export type DadosOrcamentoInput = z.input<typeof dadosOrcamentoSchema>;
