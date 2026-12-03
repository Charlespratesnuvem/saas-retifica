import { z } from "zod";

/** Número decimal digitado com vírgula ou ponto; vazio vira undefined. */
export const decimalOpcional = (msg = "Número inválido") =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === undefined || v === "" ? undefined : Number(v.replace(/\s/g, "").replace(",", "."))))
    .refine((v) => v === undefined || (Number.isFinite(v) && v >= 0 && v < 1_000_000), { error: msg });

export const TIPOS_MEDIDA = ["diametro", "simples"] as const;
export const TIPO_MEDIDA_LABEL: Record<(typeof TIPOS_MEDIDA)[number], string> = {
  diametro: "Diâmetro (4 leituras: ovalização e conicidade)",
  simples: "Leitura única",
};
export const UNIDADES = ["mm", "pol", "kgf.m", "N.m", "bar", "psi"] as const;

export const toleranciaSchema = z
  .object({
    modelo_motor_id: z.uuid(),
    componente: z.string().trim().min(1, { error: "Informe o componente" }).max(80),
    medida: z.string().trim().min(1, { error: "Informe a medida" }).max(80),
    tipo: z.enum(TIPOS_MEDIDA),
    unidade: z.enum(UNIDADES),
    posicoes: z
      .string()
      .trim()
      .transform((v) => Number(v))
      .refine((v) => Number.isInteger(v) && v >= 1 && v <= 16, { error: "Entre 1 e 16" }),
    valor_nominal: decimalOpcional(),
    minimo: decimalOpcional(),
    maximo: decimalOpcional(),
    max_ovalizacao: decimalOpcional(),
    max_conicidade: decimalOpcional(),
  })
  .refine((d) => d.minimo === undefined || d.maximo === undefined || d.minimo <= d.maximo, {
    error: "Mínimo maior que o máximo",
    path: ["maximo"],
  });
export type ToleranciaInput = z.input<typeof toleranciaSchema>;

/** Formata número com vírgula, sem zeros à direita desnecessários. */
export function num(v: number | string | null | undefined, casas = 4, minimoCasas = 0) {
  if (v === null || v === undefined || v === "") return "";
  const n = typeof v === "string" ? Number(v) : v;
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: minimoCasas,
    maximumFractionDigits: casas,
    useGrouping: false,
  });
}

/** Medidas no PDF: sempre com ao menos duas casas (102,00). */
export const medida = (v: number | string | null | undefined) => num(v, 4, 2);
