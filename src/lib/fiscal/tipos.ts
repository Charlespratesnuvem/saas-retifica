export type Ambiente = "homologacao" | "producao";
export type TipoNota = "nfse" | "nfe";
export type SituacaoNota = "processando" | "autorizada" | "rejeitada" | "cancelada";

export type EstadoNota = {
  situacao: SituacaoNota;
  numero?: number;
  serie?: string;
  chave?: string;
  protocolo?: string;
  link_consulta?: string;
  /** Resposta do governo ou lista de erros. */
  mensagem?: string;
  caminho_xml?: string;
  caminho_pdf?: string;
  caminho_xml_cancelamento?: string;
};

export type EmpresaFiscal = {
  cnpj: string;
  razao_social: string;
  nome_fantasia: string;
  ie: string | null;
  im: string | null;
  regime_tributario: number;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  cidade: string;
  uf: string;
  codigo_ibge: string;
  telefone: string | null;
  email: string | null;
};

export type DestinatarioFiscal = {
  nome: string;
  documento: string;
  indicador_ie: number;
  ie: string | null;
  email: string | null;
  telefone: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigo_ibge: string | null;
};

export type ItemFiscal = {
  codigo: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  valor_unitario: number;
  valor_bruto: number;
  valor_desconto: number;
  gtin: string | null;
  ncm: string | null;
  cest: string | null;
  origem: number | null;
  cfop: string | null;
  csosn: string | null;
  pis_cst: string | null;
  cofins_cst: string | null;
  codigo_servico: string | null;
  codigo_servico_municipal: string | null;
  nbs: string | null;
  indicador_operacao: string | null;
  ibs_cbs_cst: string | null;
  ibs_cbs_classe: string | null;
  atividade_simples: string | null;
};

/** Percentuais do Simples congelados no envio (em %). */
export type Aliquotas = {
  efetiva?: number | null;
  cbs?: number;
  ibs?: number;
  icms_iss?: number;
  /** Destacar IBS e CBS nesta nota. */
  ibs_cbs?: boolean;
};

export type NotaFiscal = {
  /** Id da nota no nosso banco; é a referência no provedor. */
  referencia: string;
  tipo: TipoNota;
  finalidade: "servico" | "venda" | "entrada_conserto" | "retorno_conserto";
  ambiente: Ambiente;
  natureza_operacao: string;
  valor_bruto: number;
  valor_desconto: number;
  valor_total: number;
  iss_retido: boolean;
  forma_pagamento: string | null;
  informacoes: string | null;
  chave_referenciada: string | null;
  serie: string | null;
  numero: number | null;
  aliquotas: Aliquotas;
  emitente: EmpresaFiscal;
  destinatario: DestinatarioFiscal;
  itens: ItemFiscal[];
};

export type EmpresaNoProvedor = {
  externaId: string;
  tokenHomologacao?: string;
  tokenProducao?: string;
  certificadoValidoAte?: string;
};

export type NotaRecebida = {
  chave: string;
  emitente_nome: string;
  emitente_documento: string | null;
  valor: number;
  emissao: string;
  situacao: string;
  manifestacao: string | null;
  completa: boolean;
  versao: number;
};

export type Manifestacao = "ciencia" | "confirmacao" | "desconhecimento" | "nao_realizada";

type Acesso = { token: string; ambiente: Ambiente };

/**
 * O que um serviço de emissão precisa saber fazer. Para ligar outro, implemente
 * esta interface e registre em ./index.ts.
 */
export interface ProvedorFiscal {
  id: string;
  nome: string;
  /** Acha a empresa pelo CNPJ na conta do serviço. */
  buscarEmpresa(tokenConta: string, cnpj: string): Promise<EmpresaNoProvedor | null>;
  /** Cria (sem externaId) ou atualiza a empresa. O certificado só passa por aqui. */
  salvarEmpresa(
    tokenConta: string,
    empresa: EmpresaFiscal,
    opcoes: {
      externaId?: string;
      certificado?: { base64: string; senha: string };
      numeracaoNfe?: { serie: number; proximoNumero: number };
    },
  ): Promise<EmpresaNoProvedor>;
  ligarAvisos(acesso: Acesso, dados: { cnpj: string; url: string; tokenAviso: string }): Promise<void>;
  enviar(acesso: Acesso, nota: NotaFiscal): Promise<EstadoNota>;
  /** null = o serviço não conhece a referência. */
  consultar(acesso: Acesso, tipo: TipoNota, referencia: string): Promise<EstadoNota | null>;
  cancelar(acesso: Acesso, tipo: TipoNota, referencia: string, justificativa: string): Promise<void>;
  cartaCorrecao(acesso: Acesso, referencia: string, texto: string): Promise<{ caminhoXml?: string }>;
  inutilizar(
    acesso: Acesso,
    dados: { cnpj: string; serie: number; inicial: number; final: number; justificativa: string },
  ): Promise<{ protocolo?: string; caminhoXml?: string }>;
  baixar(acesso: Acesso, caminho: string): Promise<ArrayBuffer>;
  recebidas(acesso: Acesso, cnpj: string, aposVersao: number): Promise<{ notas: NotaRecebida[]; versao: number }>;
  xmlRecebida(acesso: Acesso, chave: string): Promise<string>;
  manifestar(acesso: Acesso, chave: string, tipo: Manifestacao, justificativa?: string): Promise<void>;
  /** O NCM existe na tabela oficial vigente? */
  ncmExiste(acesso: Acesso, ncm: string): Promise<boolean>;
  /** Traduz o aviso: a nota (referência) ou uma novidade nas recebidas. */
  lerAviso(corpo: unknown): { referencia?: string; recebida?: boolean } | null;
}

/**
 * Falha ao falar com o serviço. recusado = ele respondeu que não aceita;
 * senão, não dá para saber se o pedido chegou.
 */
export class ErroFiscal extends Error {
  constructor(
    mensagem: string,
    readonly recusado: boolean,
    readonly status?: number,
  ) {
    super(mensagem);
  }
}
