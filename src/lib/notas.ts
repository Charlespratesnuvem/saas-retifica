import type { Papel } from "@/lib/validation/schemas";

export const PAPEIS_VER_FISCAL = ["owner", "admin", "financeiro", "contador", "atendente"] as const satisfies readonly Papel[];
export const PAPEIS_EMITIR = ["owner", "admin", "financeiro"] as const satisfies readonly Papel[];
export const PAPEIS_CONFIG_FISCAL = ["owner", "admin", "contador"] as const satisfies readonly Papel[];
/** Corrigem dados de notas e de peças, veem receita e baixam o pacote de XMLs. */
export const PAPEIS_CORRIGIR = ["owner", "admin", "financeiro", "contador"] as const satisfies readonly Papel[];
export const PAPEIS_CONTA_FISCAL = ["owner", "admin"] as const satisfies readonly Papel[];

const inclui = (lista: readonly Papel[], papel: Papel | null) => papel !== null && lista.includes(papel);
export const podeVerFiscal = (p: Papel | null) => inclui(PAPEIS_VER_FISCAL, p);
export const podeEmitir = (p: Papel | null) => inclui(PAPEIS_EMITIR, p);
export const podeConfigurarFiscal = (p: Papel | null) => inclui(PAPEIS_CONFIG_FISCAL, p);
export const podeCorrigirFiscal = (p: Papel | null) => inclui(PAPEIS_CORRIGIR, p);
export const podeConectarFiscal = (p: Papel | null) => inclui(PAPEIS_CONTA_FISCAL, p);

export const STATUS_NOTA = ["rascunho", "processando", "autorizada", "rejeitada", "cancelada"] as const;
export type StatusNota = (typeof STATUS_NOTA)[number];
export const STATUS_NOTA_LABEL: Record<StatusNota, string> = {
  rascunho: "Rascunho",
  processando: "Processando",
  autorizada: "Autorizada",
  rejeitada: "Rejeitada",
  cancelada: "Cancelada",
};
export const STATUS_NOTA_COR: Record<StatusNota, string> = {
  rascunho: "bg-muted text-muted-foreground",
  processando: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  autorizada: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  rejeitada: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  cancelada: "bg-muted text-muted-foreground line-through",
};

export const FINALIDADE_LABEL: Record<string, string> = {
  servico: "NFS-e de serviço",
  venda: "NF-e de peças",
  entrada_conserto: "NF-e de entrada para conserto",
  retorno_conserto: "NF-e de retorno de conserto",
};

export const EVENTO_LABEL: Record<string, string> = {
  envio: "Enviada",
  autorizada: "Autorizada",
  rejeitada: "Rejeitada",
  cancelada: "Cancelada",
  carta_correcao: "Carta de correção",
  falha: "Falha de comunicação",
};

export const FORMAS_NFE = ["01", "02", "03", "04", "15", "17", "18", "91"] as const;
export const FORMA_NFE_LABEL: Record<(typeof FORMAS_NFE)[number], string> = {
  "01": "Dinheiro",
  "02": "Cheque",
  "03": "Cartão de crédito",
  "04": "Cartão de débito",
  "15": "Boleto",
  "17": "Pix",
  "18": "Transferência",
  "91": "Pagamento posterior (a prazo)",
};

export const CSOSN = ["101", "102", "103", "300", "400", "500"] as const;
export const CSOSN_LABEL: Record<(typeof CSOSN)[number], string> = {
  "101": "101 · Tributada, com crédito de ICMS",
  "102": "102 · Tributada, sem crédito de ICMS",
  "103": "103 · Isenta por faixa de receita",
  "300": "300 · Imune",
  "400": "400 · Não tributada pelo Simples",
  "500": "500 · ICMS já pago por substituição tributária",
};

export const MANIFESTACAO_LABEL: Record<string, string> = {
  ciencia: "Ciência",
  confirmacao: "Compra confirmada",
  desconhecimento: "Compra desconhecida",
  nao_realizada: "Operação não realizada",
};

/** Dias até o vencimento; negativo se já venceu. */
export function diasAte(iso: string, agora = Date.now()) {
  return Math.floor((Date.parse(iso) - agora) / 86_400_000);
}

export const percentual = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "—" : `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%`;
