export type ContaOpcao = {
  id: string;
  descricao: string;
  parcela: number;
  parcelas: number;
  quem: string | null;
  valor: number;
  vencimento: string;
  /** Vazio quando a conta está em aberto. */
  pago_em: string | null;
};

export type Sugestao = ContaOpcao & { exato: boolean; identificado: boolean; cobranca_aberta: boolean };

export type Pendente = {
  id: string;
  data: string;
  valor: number;
  descricao: string;
  conta: string;
  tarifa: boolean;
  sugestoes: Sugestao[];
  transferencia: boolean;
  repetida: boolean;
};
