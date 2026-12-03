export const STATUS_OS = [
  "recebida",
  "em_analise",
  "aguardando_aprovacao",
  "aprovada",
  "em_execucao",
  "pronta",
  "entregue",
  "cancelada",
] as const;
export type StatusOs = (typeof STATUS_OS)[number];

export const STATUS_OS_LABEL: Record<StatusOs, string> = {
  recebida: "Recepção",
  em_analise: "Em análise",
  aguardando_aprovacao: "Aguardando aprovação",
  aprovada: "Aprovada",
  em_execucao: "Em execução",
  pronta: "Pronta",
  entregue: "Entregue",
  cancelada: "Cancelada",
};

export const STATUS_OS_COR: Record<StatusOs, string> = {
  recebida: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  em_analise: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  aguardando_aprovacao: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  aprovada: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  em_execucao: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200",
  pronta: "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200",
  entregue: "bg-muted text-muted-foreground",
  cancelada: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
};

/** Próximas situações possíveis, na mesma ordem da função avancar_os do banco. */
export const PROXIMOS_STATUS: Record<StatusOs, StatusOs[]> = {
  recebida: ["em_analise"],
  em_analise: ["aguardando_aprovacao"],
  aguardando_aprovacao: ["aprovada", "em_analise"],
  aprovada: ["em_execucao"],
  em_execucao: ["pronta"],
  pronta: ["entregue"],
  entregue: [],
  cancelada: [],
};

export const ACAO_STATUS_LABEL: Partial<Record<StatusOs, string>> = {
  em_analise: "Concluir recepção",
  aguardando_aprovacao: "Enviar para aprovação",
  aprovada: "Registrar aprovação",
  em_execucao: "Iniciar execução",
  pronta: "Marcar como pronta",
  entregue: "Registrar entrega",
};

export const PODE_CANCELAR: StatusOs[] = ["recebida", "em_analise", "aguardando_aprovacao"];

export const ETAPAS = [
  "desmontagem",
  "lavagem_quimica",
  "analise_dimensional",
  "usinagem",
  "montagem",
  "controle_qualidade",
  "expedicao",
] as const;
export type Etapa = (typeof ETAPAS)[number];

export const ETAPA_LABEL: Record<Etapa | "recepcao", string> = {
  recepcao: "Recepção",
  desmontagem: "Desmontagem",
  lavagem_quimica: "Lavagem química",
  analise_dimensional: "Análise Dimensional",
  usinagem: "Usinagem",
  montagem: "Montagem",
  controle_qualidade: "Controle de qualidade",
  expedicao: "Pronto / Expedição",
};

export function numeroOs(n: number | string) {
  return `OS ${String(n).padStart(5, "0")}`;
}

export function dataBr(iso: string | null | undefined, comHora = false) {
  if (!iso) return "—";
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(comHora ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "America/Sao_Paulo",
  });
}

/** Etapas para onde a OS pode ir no Kanban (o banco confere de novo em mover_etapa). */
export function destinosPermitidos(status: StatusOs, etapa: Etapa | null): Etapa[] {
  const idx = (e: Etapa) => ETAPAS.indexOf(e);
  const atual = etapa ? idx(etapa) : -1;
  let faixa: Etapa[] = [];
  if (status === "em_analise") faixa = ETAPAS.slice(0, 3);
  else if (status === "aprovada") faixa = ["usinagem"];
  else if (status === "em_execucao") faixa = ETAPAS.slice(3);
  else if (status === "pronta") faixa = ETAPAS.slice(3, 6);
  return faixa.filter((e) => idx(e) !== atual);
}

/** "3 h 20 min", "2 d 4 h", "15 min". */
export function duracaoDesde(iso: string, agora = Date.now()) {
  const min = Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
