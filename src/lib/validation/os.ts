import { z } from "zod";

const opcional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

export const novaOsSchema = z.object({
  cliente_id: z.uuid({ error: "Escolha o cliente" }),
  motor_id: z.uuid({ error: "Escolha o motor" }),
  relato_cliente: opcional.pipe(z.string().max(2000).optional()),
  km_motor: opcional
    .transform((v) => (v === undefined ? undefined : Number(v.replace(/\D/g, ""))))
    .refine((v) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= 9_999_999), {
      error: "Quilometragem inválida",
    }),
  numero_externo: opcional.pipe(z.string().max(20, { error: "Máximo de 20 caracteres" }).optional()),
  previsao_entrega: opcional.pipe(z.iso.date({ error: "Data inválida" }).optional()),
});
export type NovaOsInput = z.input<typeof novaOsSchema>;
