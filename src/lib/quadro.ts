import type { Etapa, StatusOs } from "@/lib/os";

/** Colunas do quadro de produção, na ordem da oficina. */
export const COLUNAS = [
  "desmontagem",
  "lavacao",
  "diagnostico",
  "orcamento",
  "aguardando_autorizacao",
  "aguardando_pecas",
  "usinagem",
  "montagem",
  "conferencia",
  "a_faturar",
  "a_retirar",
] as const;
export type Coluna = (typeof COLUNAS)[number];

export const COLUNA_LABEL: Record<Coluna, string> = {
  desmontagem: "Desmontagem",
  lavacao: "Lavação",
  diagnostico: "Diagnóstico",
  orcamento: "Orçamento",
  aguardando_autorizacao: "Aguardando autorização",
  aguardando_pecas: "Aguardando peças",
  usinagem: "Usinagem",
  montagem: "Montagem",
  conferencia: "Conferência",
  a_faturar: "Pronto, a faturar",
  a_retirar: "Faturado, a retirar",
};

export type QuadroConfig = {
  usa_desmontagem: boolean;
  usa_montagem: boolean;
  usa_numero_externo: boolean;
  dias_contato: number[];
  dias_decisao: number;
  servicos_sem_autorizacao: string[];
};

export const QUADRO_PADRAO: QuadroConfig = {
  usa_desmontagem: false,
  usa_montagem: false,
  usa_numero_externo: true,
  dias_contato: [1, 3, 7],
  dias_decisao: 15,
  servicos_sem_autorizacao: [],
};

export type OsNoQuadro = {
  status: StatusOs;
  etapa: Etapa | null;
  analiseConcluida: boolean;
  aguardandoPecas: boolean;
  /** Normal, com valor e ainda sem faturar. */
  aFaturar: boolean;
  naoAutorizada: boolean;
};

const COLUNA_DA_ETAPA: Partial<Record<Etapa, Coluna>> = {
  desmontagem: "desmontagem",
  lavagem_quimica: "lavacao",
  analise_dimensional: "diagnostico",
  usinagem: "usinagem",
  montagem: "montagem",
  controle_qualidade: "conferencia",
};

/** Onde a OS aparece. null = fora do quadro (recepção, cancelada ou encerrada). */
export function colunaDaOs(o: OsNoQuadro): Coluna | null {
  switch (o.status) {
    case "em_analise":
      return o.analiseConcluida ? "orcamento" : ((o.etapa && COLUNA_DA_ETAPA[o.etapa]) ?? "lavacao");
    case "aguardando_aprovacao":
      return "aguardando_autorizacao";
    case "aprovada":
      return o.aguardandoPecas ? "aguardando_pecas" : "usinagem";
    case "em_execucao":
      return o.aguardandoPecas ? "aguardando_pecas" : ((o.etapa && COLUNA_DA_ETAPA[o.etapa]) ?? "usinagem");
    case "pronta":
      return o.aFaturar ? "a_faturar" : "a_retirar";
    case "entregue":
      return o.aFaturar ? "a_faturar" : null;
    default:
      return null;
  }
}

/** Para onde o cartão pode ser arrastado (mover_etapa confere de novo no banco). */
export function destinosDoCartao(o: OsNoQuadro, cfg: Pick<QuadroConfig, "usa_desmontagem" | "usa_montagem">): { coluna: Coluna; etapa: Etapa }[] {
  const atual = colunaDaOs(o);
  let etapas: Etapa[] = [];
  if (o.status === "em_analise" && !o.analiseConcluida) etapas = ["desmontagem", "lavagem_quimica", "analise_dimensional"];
  else if (o.status === "em_execucao" && !o.aguardandoPecas) etapas = ["usinagem", "montagem", "controle_qualidade", "expedicao"];
  else if (o.status === "pronta" && !o.naoAutorizada) etapas = ["usinagem", "montagem", "controle_qualidade"];
  return etapas
    .filter((e) => (e !== "desmontagem" || cfg.usa_desmontagem) && (e !== "montagem" || cfg.usa_montagem))
    .map((etapa) => ({ etapa, coluna: COLUNA_DA_ETAPA[etapa] ?? (o.aFaturar ? "a_faturar" : "a_retirar") }))
    .filter((d) => d.coluna !== atual);
}

export const RESULTADOS_CONTATO = ["nao_atendeu", "vai_pensar", "retornar_em", "autorizou", "recusou"] as const;
export type ResultadoContato = (typeof RESULTADOS_CONTATO)[number];
export const RESULTADO_CONTATO_LABEL: Record<ResultadoContato, string> = {
  nao_atendeu: "Não atendeu",
  vai_pensar: "Vai pensar",
  retornar_em: "Pediu para ligar em outra data",
  autorizou: "Autorizou",
  recusou: "Não autorizou",
};

export const CANAIS_AUTORIZACAO = ["balcao", "telefone", "whatsapp"] as const;
export const CANAL_AUTORIZACAO_LABEL: Record<string, string> = {
  balcao: "no balcão",
  telefone: "por telefone",
  whatsapp: "pelo WhatsApp",
};

export type CobrancaSemAutorizacao = {
  itens: { servico_id: string; descricao: string; valor: number | null }[];
  total: number;
};

export type LigarHoje = {
  os_id: string;
  numero: number;
  numero_externo: string | null;
  cliente: string;
  telefone: string | null;
  motor: string;
  total: number;
  enviado_em: string;
  dias: number;
  contatos: number;
  ultimo_resultado: ResultadoContato | null;
  ultima_observacao: string | null;
  recusado_motivo: string | null;
  decidir: boolean;
};
