import { z } from "zod";
import { ETAPAS_OPERADOR, TIPOS_LANCAMENTO } from "@/lib/operador";

/**
 * Formato enviado pelo app dos operadores. Um aparelho pode mandar a fila por
 * uma versão antiga do app: campos novos precisam ser opcionais.
 */
export const lancamentoSchema = z
  .object({
    id: z.uuid(),
    user_id: z.uuid(),
    empresa_id: z.uuid(),
    os_id: z.uuid(),
    tipo: z.enum(TIPOS_LANCAMENTO),
    etapa: z.enum(ETAPAS_OPERADOR),
    segundos_atras: z.number().min(0).transform((s) => Math.min(Math.round(s), 2_592_000)),
    medida: z.string().trim().max(120).optional(),
    nota: z.string().trim().max(300).optional(),
  })
  .refine((l) => l.tipo !== "falta_peca" || (l.nota ?? "").length >= 3, { path: ["nota"], message: "Informe qual peça falta" });

export const fotoLancamentoSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  empresa_id: z.uuid(),
  os_id: z.uuid(),
  etapa: z.enum(ETAPAS_OPERADOR),
});
