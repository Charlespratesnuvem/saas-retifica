import type { Papel } from "@/lib/validation/schemas";

export const TIPOS_LANCAMENTO = ["receber", "pagar"] as const;
export type TipoLancamento = (typeof TIPOS_LANCAMENTO)[number];

export const CATEGORIAS: Record<TipoLancamento, Record<string, string>> = {
  receber: {
    servicos_pecas: "Serviços e peças (OS)",
    venda_avulsa: "Venda avulsa",
    outras_receitas: "Outras receitas",
  },
  pagar: {
    compra_pecas: "Compra de peças",
    salarios: "Salários e encargos",
    aluguel: "Aluguel",
    contas_consumo: "Água, luz e internet",
    impostos: "Impostos",
    ferramentas_manutencao: "Ferramentas e manutenção",
    servicos_terceiros: "Serviços de terceiros",
    taxas_bancarias: "Taxas bancárias",
    outras_despesas: "Outras despesas",
  },
};

export const FORMAS_PAGAMENTO = [
  "pix",
  "dinheiro",
  "cartao_credito",
  "cartao_debito",
  "boleto",
  "transferencia",
  "cheque",
  "outro",
] as const;
export type FormaPagamento = (typeof FORMAS_PAGAMENTO)[number];
export const FORMA_LABEL: Record<FormaPagamento, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  boleto: "Boleto",
  transferencia: "Transferência",
  cheque: "Cheque",
  outro: "Outra",
};

export const METODOS_COBRANCA = ["livre", "pix", "boleto", "cartao"] as const;
export type MetodoCobranca = (typeof METODOS_COBRANCA)[number];
export const METODO_LABEL: Record<MetodoCobranca, string> = {
  livre: "O cliente escolhe",
  pix: "Pix",
  boleto: "Boleto",
  cartao: "Cartão de crédito",
};

export type StatusCobranca =
  | "criando"
  | "pendente"
  | "vencida"
  | "confirmada"
  | "recebida"
  | "cancelada"
  | "estornada"
  | "contestada"
  | "erro";
export const STATUS_COBRANCA_LABEL: Record<StatusCobranca, string> = {
  criando: "Sem resposta do serviço",
  pendente: "Aguardando pagamento",
  vencida: "Vencida",
  confirmada: "Paga, dinheiro a liberar",
  recebida: "Paga",
  cancelada: "Cancelada",
  estornada: "Estornada",
  contestada: "Contestada pelo cliente",
  erro: "Recusada pelo serviço",
};
export const COBRANCA_ABERTA: StatusCobranca[] = ["criando", "pendente", "vencida"];

export type StatusLancamento = "aberto" | "pago" | "cancelado";
/** Situação para a tela: "atrasado" é aberto com vencimento antes de hoje. */
export type SituacaoLancamento = StatusLancamento | "atrasado";

export function situacaoLancamento(status: string, vencimento: string, hoje: string): SituacaoLancamento {
  return status === "aberto" && vencimento < hoje ? "atrasado" : (status as StatusLancamento);
}

export const SITUACAO_COR: Record<SituacaoLancamento, string> = {
  aberto: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  atrasado: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  pago: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  cancelado: "bg-muted text-muted-foreground",
};

export function situacaoLabel(s: SituacaoLancamento, tipo: TipoLancamento) {
  if (s === "pago") return tipo === "receber" ? "Recebida" : "Paga";
  return { aberto: "Em aberto", atrasado: "Atrasada", cancelado: "Cancelada" }[s];
}

/** Vê e mexe em tudo. */
export const PAPEIS_FINANCEIRO = ["owner", "admin", "financeiro"] as const satisfies readonly Papel[];
/** Mexe no que é a receber. */
export const PAPEIS_RECEBER = [...PAPEIS_FINANCEIRO, "atendente"] as const satisfies readonly Papel[];
/** Abre as telas do financeiro (o RLS limita o que cada um vê). */
export const PAPEIS_VER_FINANCEIRO = [...PAPEIS_RECEBER, "contador"] as const satisfies readonly Papel[];

const inclui = (lista: readonly Papel[], papel: Papel | null) => papel !== null && lista.includes(papel);

export const podeFinanceiro = (papel: Papel | null) => inclui(PAPEIS_FINANCEIRO, papel);
export const podeVerFinanceiro = (papel: Papel | null) => inclui(PAPEIS_VER_FINANCEIRO, papel);
export const podeVerPagar = (papel: Papel | null) => podeVerFinanceiro(papel) && papel !== "atendente";
export const podeMexer = (papel: Papel | null, tipo: TipoLancamento) =>
  inclui(tipo === "receber" ? PAPEIS_RECEBER : PAPEIS_FINANCEIRO, papel);
