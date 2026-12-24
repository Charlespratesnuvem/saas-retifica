import { z } from "zod";
import { CSOSN, FORMAS_NFE } from "@/lib/notas";
import { numeroBr } from "@/lib/validation/vendas";

/** Código com só dígitos, aceitando pontuação; vazio vira null. */
const codigo = (tamanho: string, mensagem: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/[.\s/-]/g, ""))
    .refine((v) => v === "" || new RegExp(`^[0-9]{${tamanho}}$`).test(v), { error: mensagem })
    .transform((v) => v || null)
    .optional()
    .transform((v) => v ?? null);

const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Máximo de ${max} caracteres` })
    .optional()
    .transform((v) => v || null);

const percentualOpcional = z.string().transform((v, ctx) => {
  const n = numeroBr(v.replace("%", ""));
  if (n === null) return null;
  if (Number.isNaN(n) || n <= 0 || n >= 40) {
    ctx.addIssue({ code: "custom", message: "Informe um percentual entre 0 e 40" });
    return null;
  }
  return Math.round(n * 10_000) / 10_000;
});

const inteiro = (min: number, max: number, mensagem: string) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, { error: mensagem })
    .transform(Number)
    .refine((n) => n >= min && n <= max, { error: mensagem });

const csosn = z.union([z.literal(""), z.enum(CSOSN)]).optional().transform((v) => v || null);
const uuidOuVazio = z.union([z.literal(""), z.uuid()]).transform((v) => v || null);
const origem = z
  .string()
  .optional()
  .transform((v) => (v ? Number(v) : null))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 8), { error: "Origem inválida" });
const chaveOpcional = z
  .string()
  .optional()
  .transform((v) => v?.toUpperCase().replace(/[^0-9A-Z]/g, "") || null)
  .refine((v) => v === null || /^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/.test(v), { error: "A chave tem 44 posições" });

export const conectarFiscalSchema = z.object({
  token: z.string().trim().min(16, { error: "Cole o token da conta" }).max(200),
});

export const senhaCertificadoSchema = z.string().min(1, { error: "Informe a senha do certificado" }).max(200);

export const configFiscalSchema = z.object({
  ie: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => v.replace(/[^0-9A-Z]/g, ""))
    .refine((v) => v === "" || /^[0-9A-Z]{2,14}$/.test(v), { error: "Inscrição estadual inválida" })
    .transform((v) => v || null),
  im: texto(15),
  cnae: codigo("7", "CNAE tem 7 dígitos"),
  regime_tributario: z.enum(["1", "2", "3", "4"]).transform(Number),
  aliquota_servicos_manual: percentualOpcional,
  aliquota_pecas_manual: percentualOpcional,
  ibs_cbs_desde: z.iso.date({ error: "Informe a data" }),
  serie_nfse: inteiro(1, 49_999, "Série de 1 a 49999"),
  proximo_numero_nfse: inteiro(1, 999_999_999_999_999, "Informe o próximo número"),
  observacao_nfse: texto(1000),
  observacao_nfe: texto(1000),
});

export const receitasSchema = z
  .array(z.object({ mes: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-01$/), valor: z.string().max(30) }))
  .max(12)
  .transform((l, ctx) =>
    l.map((r, i) => {
      const valor = numeroBr(r.valor);
      if (valor !== null && (Number.isNaN(valor) || valor < 0 || valor > 1e10)) {
        ctx.addIssue({ code: "custom", path: [i, "valor"], message: "Valor inválido" });
        return { mes: r.mes, valor: null };
      }
      return { mes: r.mes, valor };
    }),
  );

export const grupoFiscalSchema = z
  .object({
    id: uuidOuVazio,
    tipo: z.enum(["peca", "servico"]),
    nome: z.string().trim().min(2, { error: "Informe o nome" }).max(80),
    cfop: codigo("4", "CFOP tem 4 dígitos"),
    csosn,
    pis_cst: codigo("2", "CST tem 2 dígitos"),
    cofins_cst: codigo("2", "CST tem 2 dígitos"),
    codigo_servico: codigo("6", "Código nacional tem 6 dígitos, ex.: 14.03.01"),
    codigo_servico_municipal: texto(20),
    nbs: codigo("9", "NBS tem 9 dígitos"),
    indicador_operacao: codigo("6", "Indicador tem 6 dígitos"),
    ibs_cbs_cst: z.string().trim().regex(/^\d{3}$/, { error: "CST tem 3 dígitos" }),
    ibs_cbs_classe: z.string().trim().regex(/^\d{6}$/, { error: "Classificação tem 6 dígitos" }),
    atividade_simples: z.string().trim().regex(/^\d{1,2}$/, { error: "Código de 1 ou 2 dígitos" }),
  })
  .superRefine((g, ctx) => {
    const exigir = (campo: "cfop" | "csosn" | "pis_cst" | "cofins_cst" | "codigo_servico") => {
      if (!g[campo]) ctx.addIssue({ code: "custom", path: [campo], message: "Campo obrigatório" });
    };
    if (g.tipo === "servico") return exigir("codigo_servico");
    (["cfop", "csosn", "pis_cst", "cofins_cst"] as const).forEach(exigir);
    if (g.cfop && !g.cfop.startsWith("5")) {
      ctx.addIssue({ code: "custom", path: ["cfop"], message: "Use o CFOP dentro do estado (5xxx); o de fora é calculado" });
    }
  });

export const fiscalPecaSchema = z.object({
  id: z.uuid(),
  ncm: codigo("8", "NCM tem 8 dígitos"),
  cest: codigo("7", "CEST tem 7 dígitos"),
  origem,
  cfop: codigo("4", "CFOP tem 4 dígitos"),
  csosn_cst: codigo("2,3", "CSOSN tem 3 dígitos"),
  grupo_fiscal_id: uuidOuVazio,
});

export const fiscalServicoSchema = z.object({ id: z.uuid(), grupo_fiscal_id: uuidOuVazio });

export const dadosNotaSchema = z.object({
  id: z.uuid(),
  natureza_operacao: z.string().trim().min(2, { error: "Informe a natureza da operação" }).max(60),
  iss_retido: z.literal("on").optional().transform((v) => v === "on"),
  forma_pagamento: z.union([z.literal(""), z.enum(FORMAS_NFE)]).optional().transform((v) => v || null),
  chave_referenciada: chaveOpcional,
  informacoes: texto(2000),
});

export const itemNotaSchema = z.object({
  id: z.uuid(),
  nota_id: z.uuid(),
  ncm: codigo("8", "NCM tem 8 dígitos"),
  cest: codigo("7", "CEST tem 7 dígitos"),
  origem,
  cfop: codigo("4", "CFOP tem 4 dígitos"),
  csosn,
  pis_cst: codigo("2", "CST tem 2 dígitos"),
  cofins_cst: codigo("2", "CST tem 2 dígitos"),
  codigo_servico: codigo("6", "Código nacional tem 6 dígitos"),
  codigo_servico_municipal: texto(20),
  nbs: codigo("9", "NBS tem 9 dígitos"),
  indicador_operacao: codigo("6", "Indicador tem 6 dígitos"),
  ibs_cbs_cst: codigo("3", "CST tem 3 dígitos"),
  ibs_cbs_classe: codigo("6", "Classificação tem 6 dígitos"),
  atividade_simples: codigo("1,2", "Código de 1 ou 2 dígitos"),
});

const justificativa = z
  .string()
  .trim()
  .min(15, { error: "Explique em pelo menos 15 caracteres" })
  .max(255, { error: "Máximo de 255 caracteres" });

export const cancelarNotaSchema = z.object({ id: z.uuid(), motivo: justificativa });
export const cartaSchema = z.object({
  id: z.uuid(),
  correcao: z.string().trim().min(15, { error: "Escreva pelo menos 15 caracteres" }).max(1000, { error: "Máximo de 1000 caracteres" }),
});

export const consertoSchema = z.object({
  os_id: z.uuid(),
  finalidade: z.enum(["entrada_conserto", "retorno_conserto"]),
  valor: z.string().transform((v, ctx) => {
    const n = numeroBr(v);
    if (n === null || Number.isNaN(n) || n <= 0 || n > 1e8) {
      ctx.addIssue({ code: "custom", message: "Informe o valor do motor" });
      return 0;
    }
    return n;
  }),
  ncm: codigo("8", "NCM tem 8 dígitos"),
  chave: chaveOpcional,
});

export const inutilizarSchema = z
  .object({
    ambiente: z.enum(["homologacao", "producao"]),
    serie: inteiro(0, 999, "Série de 0 a 999"),
    inicial: inteiro(1, 999_999_999, "Número inválido"),
    final: inteiro(1, 999_999_999, "Número inválido"),
    justificativa,
  })
  .refine((d) => d.final >= d.inicial, { error: "O final deve ser igual ou maior que o inicial", path: ["final"] });

export const numeracaoNfeSchema = z.object({
  serie: inteiro(0, 999, "Série de 0 a 999"),
  proximo: inteiro(1, 999_999_999, "Informe o próximo número"),
});

export const manifestarSchema = z
  .object({
    chave: z.string().regex(/^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/),
    tipo: z.enum(["ciencia", "confirmacao", "desconhecimento", "nao_realizada"]),
    justificativa: z.string().trim().max(255).optional(),
  })
  .refine((d) => d.tipo !== "nao_realizada" || (d.justificativa?.length ?? 0) >= 15, {
    error: "Explique em pelo menos 15 caracteres",
    path: ["justificativa"],
  });
