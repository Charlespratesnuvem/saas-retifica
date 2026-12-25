"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions";
import { tratarResultado } from "@/lib/form";
import { cn } from "@/lib/utils";
import { dataBr, duracaoDesde, numeroOs, type Etapa } from "@/lib/os";
import { COLUNA_LABEL, COLUNAS, destinosDoCartao, type Coluna, type OsNoQuadro, type QuadroConfig } from "@/lib/quadro";
import { avancarOs } from "../os/actions";
import { assumirEtapa, marcarFaltaPeca, marcarPecaChegou, moverEtapa } from "./actions";
import { ComMotivo } from "./com-motivo";

export type CartaoOs = OsNoQuadro & {
  id: string;
  coluna: Coluna;
  numero: number;
  numeroExterno: string | null;
  garantia: boolean;
  cliente: string;
  motor: string;
  previsao: string | null;
  desde: string | null;
  operadorId: string | null;
  operador: string | null;
  retrabalho: boolean;
  faltaPeca: { desde: string; nota: string } | null;
  recusado: boolean;
  pagamento: "pago" | "a_receber" | "vencido" | null;
  /** Há lançamento do app que não pôde ser aplicado. */
  conferir: boolean;
};

const PAGAMENTO = {
  pago: { texto: "Pago", cor: "border-emerald-500 text-emerald-700 dark:text-emerald-300" },
  a_receber: { texto: "A receber", cor: "border-amber-500 text-amber-700 dark:text-amber-300" },
  vencido: { texto: "Vencido", cor: "border-red-500 text-red-700 dark:text-red-300" },
} as const;

function Etiqueta({ children, cor }: { children: React.ReactNode; cor?: string }) {
  return <span className={cn("rounded border px-1", cor)}>{children}</span>;
}

type Props = {
  cartoes: CartaoOs[];
  config: QuadroConfig;
  podeMover: boolean;
  balcao: boolean;
  usuarioId: string;
  hoje: string;
};

export function Kanban({ cartoes, config, podeMover, balcao, usuarioId, hoje }: Props) {
  const [pendente, startTransition] = useTransition();
  const [otimistas, mover] = useOptimistic(cartoes, (atual, m: { id: string; coluna: Coluna }) =>
    atual.map((c) => (c.id === m.id ? { ...c, coluna: m.coluna, desde: new Date().toISOString() } : c)),
  );
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  function enviar(c: CartaoOs, destino: { coluna: Coluna; etapa: Etapa }) {
    startTransition(async () => {
      mover({ id: c.id, coluna: destino.coluna });
      tratarResultado(await moverEtapa({ os_id: c.id, etapa: destino.etapa }));
    });
  }
  const executar = (acao: () => Promise<ActionResult>) => startTransition(async () => void tratarResultado(await acao()));

  const arrastado = otimistas.find((c) => c.id === arrastando);
  const destinosArrasto = arrastado ? destinosDoCartao(arrastado, config) : [];
  // Etapa desligada continua à vista enquanto houver OS nela.
  const colunas = COLUNAS.filter(
    (col) =>
      (col !== "desmontagem" || config.usa_desmontagem || otimistas.some((c) => c.coluna === col)) &&
      (col !== "montagem" || config.usa_montagem || otimistas.some((c) => c.coluna === col)),
  );

  return (
    <div className="flex gap-3 overflow-x-auto pb-4">
      {colunas.map((coluna) => {
        const lista = otimistas.filter((c) => c.coluna === coluna);
        const alvo = destinosArrasto.find((d) => d.coluna === coluna);
        return (
          <section
            key={coluna}
            aria-label={COLUNA_LABEL[coluna]}
            className={cn("flex w-64 shrink-0 flex-col gap-2 rounded-lg border bg-muted/30 p-2", alvo && "border-primary bg-primary/5")}
            onDragOver={(e) => {
              if (alvo) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (arrastado && alvo) enviar(arrastado, alvo);
              setArrastando(null);
            }}
          >
            <h2 className="flex items-center justify-between px-1 text-sm font-medium">
              {COLUNA_LABEL[coluna]}
              <span className="text-xs text-muted-foreground">{lista.length}</span>
            </h2>
            {lista.map((c) => (
              <Cartao
                key={c.id}
                c={c}
                config={config}
                podeMover={podeMover}
                balcao={balcao}
                usuarioId={usuarioId}
                hoje={hoje}
                agora={agora}
                pendente={pendente}
                aoArrastar={setArrastando}
                aoMover={enviar}
                executar={executar}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Cartao({
  c,
  config,
  podeMover,
  balcao,
  usuarioId,
  hoje,
  agora,
  pendente,
  aoArrastar,
  aoMover,
  executar,
}: Omit<Props, "cartoes"> & {
  c: CartaoOs;
  agora: number;
  pendente: boolean;
  aoArrastar: (id: string | null) => void;
  aoMover: (c: CartaoOs, d: { coluna: Coluna; etapa: Etapa }) => void;
  executar: (acao: () => Promise<ActionResult>) => void;
}) {
  const nome = numeroOs(c.numero);
  const destinos = destinosDoCartao(c, config);
  const idx = COLUNAS.indexOf(c.coluna);
  const anterior = destinos.filter((d) => COLUNAS.indexOf(d.coluna) < idx).at(-1);
  const proxima = destinos.find((d) => COLUNAS.indexOf(d.coluna) > idx);
  const pronta = c.status === "pronta" || c.status === "entregue";
  const atrasada = c.previsao !== null && c.previsao < hoje && !pronta;
  const naFila = c.status === "aprovada" && !c.faltaPeca;
  const arrastavel = podeMover && destinos.length > 0 && !pendente;

  return (
    <article
      draggable={arrastavel}
      onDragStart={() => aoArrastar(c.id)}
      onDragEnd={() => aoArrastar(null)}
      aria-label={nome}
      className={cn("grid gap-1.5 rounded-md border bg-background p-2.5 text-sm shadow-sm", arrastavel && "cursor-grab")}
    >
      <div className="flex items-center justify-between gap-2">
        <Link href={`/os/${c.id}`} className="font-medium hover:underline">
          {nome}
        </Link>
        {c.numeroExterno ? <span className="text-xs text-muted-foreground">Master Key {c.numeroExterno}</span> : null}
      </div>
      <div className="truncate">{c.cliente}</div>
      <div className="truncate text-xs text-muted-foreground">{c.motor}</div>
      <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        {c.desde && !pronta ? <span>na etapa há {duracaoDesde(c.desde, agora)}</span> : null}
        {c.previsao ? (
          <span className={cn(atrasada && "font-medium text-destructive")}>previsão {dataBr(c.previsao)}</span>
        ) : null}
      </div>
      {c.faltaPeca ? (
        <p className="rounded bg-amber-500/10 px-1.5 py-1 text-xs">
          Falta: {c.faltaPeca.nota} (há {duracaoDesde(c.faltaPeca.desde, agora)})
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1 text-xs">
        {c.conferir ? (
          <Link href={`/os/${c.id}#conferir`} className="rounded border border-red-500 px-1 font-medium text-red-700 hover:underline dark:text-red-300">
            Conferir
          </Link>
        ) : null}
        {naFila ? <Etiqueta>Na fila</Etiqueta> : null}
        {c.recusado ? <Etiqueta cor="border-red-500 text-red-700 dark:text-red-300">Cliente recusou</Etiqueta> : null}
        {c.naoAutorizada ? <Etiqueta cor="border-red-500 text-red-700 dark:text-red-300">Não autorizado</Etiqueta> : null}
        {c.status === "entregue" ? <Etiqueta>Já entregue</Etiqueta> : null}
        {c.garantia ? <Etiqueta>Garantia</Etiqueta> : null}
        {c.retrabalho ? <Etiqueta cor="border-amber-500 text-amber-700 dark:text-amber-300">Retrabalho</Etiqueta> : null}
        {c.pagamento ? <Etiqueta cor={PAGAMENTO[c.pagamento].cor}>{PAGAMENTO[c.pagamento].texto}</Etiqueta> : null}
        {pronta || naFila ? null : <span className="text-muted-foreground">{c.operador ? `com ${c.operador}` : "sem operador"}</span>}
      </div>
      {podeMover ? (
        <div className="flex flex-wrap items-center gap-1">
          {anterior ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-1.5"
              disabled={pendente}
              aria-label={`Voltar ${nome} para ${COLUNA_LABEL[anterior.coluna]}`}
              onClick={() => aoMover(c, anterior)}
            >
              <ChevronLeft aria-hidden className="size-4" />
            </Button>
          ) : null}
          {c.operadorId !== usuarioId && c.desde && ["em_analise", "em_execucao"].includes(c.status) ? (
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={pendente} onClick={() => executar(() => assumirEtapa(c.id))}>
              Assumir
            </Button>
          ) : null}
          {c.coluna === "orcamento" ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={pendente}
              onClick={() => executar(() => avancarOs({ os_id: c.id, para: "aguardando_aprovacao" }))}
            >
              Enviar ao cliente
            </Button>
          ) : null}
          {c.coluna === "aguardando_autorizacao" && balcao ? (
            <Button asChild size="sm" variant="outline" className="h-7 text-xs">
              <Link href={`/os/${c.id}#autorizacao`}>{c.recusado ? "Encerrar" : "Registrar resposta"}</Link>
            </Button>
          ) : null}
          {naFila ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={pendente}
              aria-label={`Começar ${nome}`}
              onClick={() => executar(() => moverEtapa({ os_id: c.id, etapa: "usinagem" }))}
            >
              Começar
            </Button>
          ) : null}
          {c.faltaPeca ? (
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={pendente} onClick={() => executar(() => marcarPecaChegou(c.id))}>
              Peça chegou
            </Button>
          ) : ["aprovada", "em_execucao"].includes(c.status) ? (
            <ComMotivo
              compacto
              rotulo="Falta peça"
              pergunta="Qual peça falta?"
              confirmar="Marcar"
              acao={(nota) => marcarFaltaPeca({ os_id: c.id, nota })}
            />
          ) : null}
          {c.coluna === "a_faturar" && balcao ? (
            <Button asChild size="sm" variant="outline" className="h-7 text-xs">
              <Link href={`/os/${c.id}#faturar`}>Faturar</Link>
            </Button>
          ) : null}
          {c.coluna === "a_retirar" && balcao ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={pendente}
              onClick={() => executar(() => avancarOs({ os_id: c.id, para: "entregue" }))}
            >
              Entregar
            </Button>
          ) : null}
          {proxima ? (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-7 px-1.5"
              disabled={pendente}
              aria-label={`Avançar ${nome} para ${COLUNA_LABEL[proxima.coluna]}`}
              onClick={() => aoMover(c, proxima)}
            >
              <ChevronRight aria-hidden className="size-4" />
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
