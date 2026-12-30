import { z } from "zod";
import { CANAIS_AUTORIZACAO, RESULTADOS_CONTATO } from "@/lib/quadro";
import { dinheiro, numeroBr, opcional } from "@/lib/validation/vendas";

const motivo = (msg: string) => z.string().trim().min(3, { error: msg }).max(300, { error: "Máximo de 300 caracteres" });

export const faltaPecaSchema = z.object({ os_id: z.uuid(), nota: motivo("Informe qual peça falta") });
export const devolverSchema = z.object({ os_id: z.uuid(), motivo: motivo("Informe por que a peça precisa de análise") });

export const contatoSchema = z
  .object({
    os_id: z.uuid(),
    resultado: z.enum(RESULTADOS_CONTATO, { error: "Escolha o resultado da ligação" }),
    observacao: opcional(500),
    retornar_em: z.union([z.literal(""), z.iso.date({ error: "Data inválida" })]).optional().transform((v) => v || undefined),
  })
  .superRefine((d, ctx) => {
    if (d.resultado === "retornar_em" && !d.retornar_em) {
      ctx.addIssue({ code: "custom", path: ["retornar_em"], message: "Informe a data para ligar de novo" });
    }
    if (d.resultado === "recusou" && !d.observacao) {
      ctx.addIssue({ code: "custom", path: ["observacao"], message: "Informe o motivo da recusa" });
    }
  });

export const encerrarSchema = z
  .object({
    os_id: z.uuid(),
    motivo: motivo("Informe o motivo do cliente"),
    dispensar: opcional(300),
    itens: z
      .array(z.object({ servico_id: z.uuid().nullable(), descricao: z.string().trim().min(2).max(200), valor: dinheiro(false) }))
      .max(20),
  })
  .superRefine((d, ctx) => {
    if (d.dispensar !== undefined && d.dispensar.length < 3) {
      ctx.addIssue({ code: "custom", path: ["dispensar"], message: "Informe o motivo para não cobrar" });
    }
    if (d.dispensar === undefined && !d.itens.some((i) => i.valor)) {
      ctx.addIssue({ code: "custom", path: ["itens"], message: "Informe o valor, ou o motivo para não cobrar" });
    }
  });
export type EncerrarInput = z.input<typeof encerrarSchema>;

export const servicoAutorizadoSchema = z.object({
  servico_id: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  descricao: z.string().trim().min(2, { error: "Informe o serviço" }).max(200),
  quantidade: z.string().transform((v, ctx) => {
    const n = numeroBr(v);
    if (n === null || Number.isNaN(n) || n <= 0 || n > 99_999) {
      ctx.addIssue({ code: "custom", message: "Quantidade inválida" });
      return 0;
    }
    return Math.round(n * 1000) / 1000;
  }),
  valor_unitario: dinheiro(true),
});

export const autorizacaoSchema = z.object({
  autorizado_por: z.string().trim().min(3, { error: "Informe quem autorizou" }).max(120),
  canal: z.enum(CANAIS_AUTORIZACAO, { error: "Informe como autorizou" }),
  itens: z.array(servicoAutorizadoSchema).min(1, { error: "Inclua o serviço autorizado" }).max(50),
});
export type AutorizacaoInput = z.input<typeof autorizacaoSchema>;

const dias = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\s*[,;]\s*\d{1,3}){0,5}$/, { error: "Use números separados por vírgula, por exemplo 1, 3, 7" })
  .transform((v) => v.split(/[,;]/).map(Number));

export const quadroConfigSchema = z.object({
  usa_desmontagem: z.boolean(),
  usa_montagem: z.boolean(),
  usa_numero_externo: z.boolean(),
  dias_contato: dias,
  dias_decisao: z.coerce.number({ error: "Informe os dias" }).int().min(2, { error: "De 2 a 180 dias" }).max(180, { error: "De 2 a 180 dias" }),
  servicos: z.array(z.uuid()).max(20),
});
