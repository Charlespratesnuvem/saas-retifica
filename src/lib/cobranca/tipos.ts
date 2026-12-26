import type { FormaPagamento, MetodoCobranca, StatusCobranca } from "@/lib/financeiro";

/** Situações que um serviço pode informar (as demais são internas). */
export type SituacaoExterna = Exclude<StatusCobranca, "criando" | "erro">;

export type DadosCobranca = {
  externo_id: string;
  valor?: number;
  valor_liquido?: number;
  /** AAAA-MM-DD */
  vencimento?: string;
  /** AAAA-MM-DD */
  pago_em?: string;
  forma?: FormaPagamento;
  link_pagamento?: string;
  link_boleto?: string;
  alerta?: string;
};

/** situacao nula: nada muda na cobrança além dos dados complementares. */
export type EstadoCobranca = { situacao: SituacaoExterna | null; dados: DadosCobranca };

export type ClienteCobranca = {
  id: string;
  nome: string;
  cpf_cnpj: string;
  email: string | null;
  telefone: string | null;
};

export type PedidoCobranca = {
  clienteExternoId: string;
  metodo: MetodoCobranca;
  valor: number;
  vencimento: string;
  descricao: string;
  /** Id da cobrança no nosso banco; permite achá-la se a resposta se perder. */
  referencia: string;
};

export type Aviso = EstadoCobranca & {
  eventoId: string;
  tipo: string;
  referencia?: string;
  /** Vale mesmo que faça a cobrança voltar de situação (ex.: cobrança restaurada). */
  forcar: boolean;
};

export type MovimentoExtrato = {
  externo_id: string;
  /** AAAA-MM-DD */
  data: string;
  /** Negativo = saída. */
  valor: number;
  descricao: string;
  /**
   * cobranca: pagamento de uma cobrança; taxa_cobranca: taxa já descontada no
   * valor líquido dela; taxa: outra tarifa; estorno: devolução de uma cobrança;
   * interna: entra e sai sem ser receita nem despesa; movimento: o resto.
   */
  natureza: "movimento" | "cobranca" | "taxa_cobranca" | "taxa" | "estorno" | "interna";
  cobranca_externa_id?: string;
};

/**
 * O que um serviço de cobrança precisa saber fazer. Para ligar outro serviço,
 * implemente esta interface, registre em ./index.ts e crie a rota do webhook.
 */
export interface ProvedorCobranca {
  id: string;
  nome: string;
  /** Reconhece o ambiente pela chave; null se a chave não é deste serviço. */
  ambienteDaChave(chave: string): "teste" | "producao" | null;
  /** Confere a chave e devolve a identificação da conta. */
  conferirConta(chave: string): Promise<{ id: string; nome: string }>;
  /** Acha o cliente pelo documento ou cadastra. Devolve o id no serviço. */
  garantirCliente(chave: string, cliente: ClienteCobranca): Promise<string>;
  criarCobranca(chave: string, pedido: PedidoCobranca): Promise<EstadoCobranca>;
  buscarPorReferencia(chave: string, referencia: string): Promise<EstadoCobranca | null>;
  consultarCobranca(chave: string, externoId: string): Promise<EstadoCobranca>;
  cancelarCobranca(chave: string, externoId: string): Promise<void>;
  /** Cria o webhook (e remove o anterior, se houver). Devolve o id no serviço. */
  configurarWebhook(
    chave: string,
    dados: { url: string; token: string; email: string; anteriorId: string | null },
  ): Promise<string>;
  /** Extrato da conta, do mais antigo para o mais novo. Serviço sem extrato não implementa. */
  listarExtrato?(chave: string, desde: string, ate: string): Promise<{ movimentos: MovimentoExtrato[]; saldo: number | null }>;
  /** Cabeçalho em que o serviço devolve o token do webhook. */
  cabecalhoToken: string;
  /** Traduz o corpo do webhook; null se não for um aviso de cobrança válido. */
  lerAviso(corpo: unknown): Aviso | null;
}

/**
 * Falha ao falar com o serviço. recusado = o serviço respondeu que não aceita
 * (nada foi criado); senão, não dá para saber se o pedido chegou.
 */
export class ErroCobranca extends Error {
  constructor(
    mensagem: string,
    readonly recusado: boolean,
    readonly status?: number,
  ) {
    super(mensagem);
  }
}
