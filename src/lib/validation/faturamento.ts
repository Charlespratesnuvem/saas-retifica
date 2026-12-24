import { z } from "zod";
import { CATEGORIAS, METODOS_COBRANCA } from "@/lib/financeiro";
import { dinheiro } from "@/lib/validation/vendas";

const marcado = z.literal("on").optional().transform((v) => v === "on");

export const FORMAS_FATURAR = [...METODOS_COBRANCA, "prazo"] as const;

export const faturarSchema = z.object({
  os_id: z.uuid(),
  forma: z.enum(FORMAS_FATURAR, { error: "Escolha a forma" }),
  parcelas: z.coerce.number({ error: "Informe as parcelas" }).int().min(1, { error: "No mínimo 1" }).max(60, { error: "Máximo de 60" }),
  vencimento: z.iso.date({ error: "Informe a data" }),
  notas: marcado,
  email: marcado,
});

export const custoOsSchema = z.object({
  os_id: z.uuid(),
  descricao: z.string().trim().min(2, { error: "Informe a descrição" }).max(200),
  categoria: z.string().refine((c) => c in CATEGORIAS.pagar, { error: "Escolha a categoria" }),
  valor: dinheiro(true).refine((v) => v !== null && v > 0, { error: "Informe um valor maior que zero" }),
  vencimento: z.iso.date({ error: "Informe a data" }),
});
