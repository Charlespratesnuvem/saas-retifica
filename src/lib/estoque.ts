import type { Papel } from "@/lib/validation/schemas";

/** Cadastram peças, importam notas e lançam entradas. */
export const PAPEIS_ESTOQUE = ["owner", "admin", "atendente", "financeiro"] as const satisfies readonly Papel[];
/** Ajuste de inventário e estorno de nota. */
export const PAPEIS_AJUSTE = ["owner", "admin"] as const satisfies readonly Papel[];

export function podeMovimentar(papel: Papel | null) {
  return papel !== null && (PAPEIS_ESTOQUE as readonly Papel[]).includes(papel);
}

export function podeAjustar(papel: Papel | null) {
  return papel !== null && (PAPEIS_AJUSTE as readonly Papel[]).includes(papel);
}

export const TIPO_MOVIMENTO_LABEL: Record<string, string> = {
  entrada_nf: "Entrada por nota",
  entrada_manual: "Entrada manual",
  ajuste: "Ajuste de inventário",
  saida_os: "Saída para OS",
  estorno_nf: "Estorno de nota",
  venda_marketplace: "Venda em marketplace",
};

export const CONDICOES = ["novo", "recondicionado", "usado"] as const;
export type Condicao = (typeof CONDICOES)[number];
export const CONDICAO_LABEL: Record<Condicao, string> = {
  novo: "Nova",
  recondicionado: "Recondicionada",
  usado: "Usada",
};

/** Origem da mercadoria (tabela da NF-e). */
export const ORIGENS_FISCAIS: { valor: number; label: string }[] = [
  { valor: 0, label: "0 · Nacional" },
  { valor: 1, label: "1 · Estrangeira, importação direta" },
  { valor: 2, label: "2 · Estrangeira, adquirida no mercado interno" },
  { valor: 3, label: "3 · Nacional, conteúdo de importação acima de 40%" },
  { valor: 4, label: "4 · Nacional, processos produtivos básicos" },
  { valor: 5, label: "5 · Nacional, conteúdo de importação até 40%" },
  { valor: 6, label: "6 · Estrangeira, importação direta sem similar" },
  { valor: 7, label: "7 · Estrangeira, mercado interno sem similar" },
  { valor: 8, label: "8 · Nacional, conteúdo de importação acima de 70%" },
];

export const SITUACAO_NOTA_LABEL: Record<string, string> = {
  conferencia: "Em conferência",
  lancada: "Lançada",
};

/** "84833090" → "8483.30.90". */
export function formatarNcm(ncm: string | null | undefined) {
  if (!ncm || ncm.length !== 8) return ncm ?? "";
  return `${ncm.slice(0, 4)}.${ncm.slice(4, 6)}.${ncm.slice(6)}`;
}

/** Chave de 44 dígitos em grupos de 4. */
export function formatarChave(chave: string) {
  return chave.replace(/(\d{4})(?=\d)/g, "$1 ");
}
