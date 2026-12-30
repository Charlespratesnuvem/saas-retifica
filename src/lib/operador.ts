import type { Etapa } from "@/lib/os";

/** App dos operadores (/operador). Regras em docs/modulo-app-operador.md. */
export const TIPOS_LANCAMENTO = ["comecou", "terminou", "falta_peca", "peca_chegou"] as const;
export type TipoLancamento = (typeof TIPOS_LANCAMENTO)[number];
export const LANCAMENTO_LABEL: Record<TipoLancamento, string> = {
  comecou: "Comecei",
  terminou: "Terminei",
  falta_peca: "Falta peça",
  peca_chegou: "Peça chegou",
};

export const ETAPAS_OPERADOR = ["desmontagem", "lavagem_quimica", "usinagem", "montagem", "controle_qualidade"] as const satisfies readonly Etapa[];
export type EtapaOperador = (typeof ETAPAS_OPERADOR)[number];

export type PecaOperador = {
  os_id: string;
  numero: number;
  numero_externo: string | null;
  previsao: string | null;
  motor: string;
  servicos: string | null;
  etapa: EtapaOperador;
  estado: "fila" | "fazendo" | "falta";
  comecada: boolean;
  falta: string | null;
};
export type Terminada = { id: string; os_id: string; numero: number; etapa: EtapaOperador; medida: string | null; feito_em: string };
export type ListaOperador = { pecas: PecaOperador[]; terminadas: Terminada[] };

/** Lançamento guardado no aparelho até o servidor confirmar. */
export type LancamentoLocal = {
  id: string;
  userId: string;
  empresaId: string;
  os_id: string;
  numero: number;
  tipo: TipoLancamento;
  etapa: EtapaOperador;
  /** Relógio do aparelho. No envio vira "há quantos segundos". */
  feitoEm: number;
  medida?: string;
  nota?: string;
  foto?: Blob;
  /** O lançamento já chegou; falta só a foto. */
  lancado?: boolean;
  /** Recusado pelo servidor: não tenta de novo, espera o operador descartar. */
  erro?: string;
};

export type PecaNaTela = PecaOperador & { aguardandoEnvio: boolean };
export type TerminadaNaTela = Terminada & { aguardandoEnvio: boolean };

/** A lista do servidor com o que ainda não foi enviado por cima. */
export function aplicarPendentes(lista: ListaOperador, fila: LancamentoLocal[]) {
  const pecas = new Map<string, PecaNaTela>(lista.pecas.map((p) => [p.os_id, { ...p, aguardandoEnvio: false }]));
  const terminadas: TerminadaNaTela[] = lista.terminadas.map((t) => ({ ...t, aguardandoEnvio: false }));
  for (const l of fila) {
    if (l.lancado || l.erro) continue;
    const p = pecas.get(l.os_id);
    if (l.tipo === "terminou") {
      if (p?.etapa === l.etapa) pecas.delete(l.os_id);
      if (!terminadas.some((t) => t.id === l.id)) {
        terminadas.unshift({
          id: l.id,
          os_id: l.os_id,
          numero: l.numero,
          etapa: l.etapa,
          medida: l.medida ?? null,
          feito_em: new Date(l.feitoEm).toISOString(),
          aguardandoEnvio: true,
        });
      }
      continue;
    }
    if (!p || p.etapa !== l.etapa) continue;
    const novo: PecaNaTela = { ...p, aguardandoEnvio: true };
    if (l.tipo === "comecou") Object.assign(novo, { estado: "fazendo", comecada: true });
    else if (l.tipo === "falta_peca") Object.assign(novo, { estado: "falta", falta: l.nota ?? null });
    else Object.assign(novo, { estado: p.comecada ? "fazendo" : "fila", falta: null });
    pecas.set(l.os_id, novo);
  }
  return { pecas: [...pecas.values()], terminadas };
}
