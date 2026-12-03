"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tratarResultado } from "@/lib/form";
import { cn } from "@/lib/utils";
import {
  dataBr,
  destinosPermitidos,
  duracaoDesde,
  ETAPAS,
  ETAPA_LABEL,
  numeroOs,
  STATUS_OS_COR,
  STATUS_OS_LABEL,
  type Etapa,
  type StatusOs,
} from "@/lib/os";
import { assumirEtapa, moverEtapa } from "./actions";

export type CartaoOs = {
  id: string;
  numero: number;
  status: StatusOs;
  etapa: Etapa;
  garantia: boolean;
  cliente: string;
  motor: string;
  previsao: string | null;
  desde: string | null;
  operadorId: string | null;
  operador: string | null;
  retrabalho: boolean;
};

export function Kanban({ cartoes, podeMover, usuarioId }: { cartoes: CartaoOs[]; podeMover: boolean; usuarioId: string }) {
  const [pendente, startTransition] = useTransition();
  const [otimistas, mover] = useOptimistic(cartoes, (atual, m: { id: string; etapa: Etapa }) =>
    atual.map((c) => (c.id === m.id ? { ...c, etapa: m.etapa, desde: new Date().toISOString() } : c)),
  );
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  function enviar(c: CartaoOs, etapa: Etapa) {
    if (!destinosPermitidos(c.status, c.etapa).includes(etapa)) return;
    startTransition(async () => {
      mover({ id: c.id, etapa });
      tratarResultado(await moverEtapa({ os_id: c.id, etapa }));
    });
  }

  const hoje = new Date().toISOString().slice(0, 10);
  const cartaoArrastado = otimistas.find((c) => c.id === arrastando);
  const destinosArrasto = cartaoArrastado ? destinosPermitidos(cartaoArrastado.status, cartaoArrastado.etapa) : [];

  return (
    <div className="flex gap-3 overflow-x-auto pb-4">
      {ETAPAS.map((etapa) => {
        const lista = otimistas.filter((c) => c.etapa === etapa);
        const alvo = destinosArrasto.includes(etapa);
        return (
          <section
            key={etapa}
            aria-label={ETAPA_LABEL[etapa]}
            className={cn(
              "flex w-64 shrink-0 flex-col gap-2 rounded-lg border bg-muted/30 p-2",
              alvo && "border-primary bg-primary/5",
            )}
            onDragOver={(e) => {
              if (alvo) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (cartaoArrastado) enviar(cartaoArrastado, etapa);
              setArrastando(null);
            }}
          >
            <h2 className="flex items-center justify-between px-1 text-sm font-medium">
              {ETAPA_LABEL[etapa]}
              <span className="text-xs text-muted-foreground">{lista.length}</span>
            </h2>
            {lista.map((c) => {
              const destinos = destinosPermitidos(c.status, c.etapa);
              const idx = ETAPAS.indexOf(c.etapa);
              const anterior = destinos.find((d) => ETAPAS.indexOf(d) === idx - 1);
              const proxima = destinos.find((d) => ETAPAS.indexOf(d) === idx + 1);
              const atrasada = c.previsao && c.previsao < hoje && c.status !== "pronta";
              return (
                <article
                  key={c.id}
                  draggable={podeMover && destinos.length > 0 && !pendente}
                  onDragStart={() => setArrastando(c.id)}
                  onDragEnd={() => setArrastando(null)}
                  aria-label={numeroOs(c.numero)}
                  className={cn(
                    "grid gap-1.5 rounded-md border bg-background p-2.5 text-sm shadow-sm",
                    podeMover && destinos.length > 0 && "cursor-grab",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/os/${c.id}`} className="font-medium hover:underline">
                      {numeroOs(c.numero)}
                    </Link>
                    {c.status !== "em_execucao" && c.status !== "em_analise" ? (
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS_OS_COR[c.status])}>
                        {STATUS_OS_LABEL[c.status]}
                      </span>
                    ) : null}
                  </div>
                  <div className="truncate">{c.cliente}</div>
                  <div className="truncate text-xs text-muted-foreground">{c.motor}</div>
                  <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    {c.desde ? <span>na etapa há {duracaoDesde(c.desde, agora)}</span> : null}
                    {c.previsao ? (
                      <span className={cn(atrasada && "font-medium text-destructive")}>
                        previsão {dataBr(c.previsao)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    {c.garantia ? <span className="rounded border px-1">Garantia</span> : null}
                    {c.retrabalho ? <span className="rounded border border-amber-500 px-1 text-amber-700 dark:text-amber-300">Retrabalho</span> : null}
                    <span className="text-muted-foreground">{c.operador ? `com ${c.operador}` : "sem operador"}</span>
                  </div>
                  {podeMover ? (
                    <div className="flex items-center justify-between gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-1.5"
                        disabled={!anterior || pendente}
                        aria-label={anterior ? `Voltar ${numeroOs(c.numero)} para ${ETAPA_LABEL[anterior]}` : "Sem etapa anterior"}
                        onClick={() => anterior && enviar(c, anterior)}
                      >
                        <ChevronLeft aria-hidden className="size-4" />
                      </Button>
                      {c.operadorId !== usuarioId && c.desde ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          disabled={pendente}
                          onClick={() => startTransition(async () => void tratarResultado(await assumirEtapa(c.id)))}
                        >
                          Assumir
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-1.5"
                        disabled={!proxima || pendente}
                        title={
                          !proxima && c.status === "em_analise" && c.etapa === "analise_dimensional"
                            ? "Conclua a análise e envie o orçamento para aprovação na página da OS"
                            : !proxima && c.status === "aguardando_aprovacao"
                              ? "Aguardando aprovação do cliente"
                              : undefined
                        }
                        aria-label={proxima ? `Avançar ${numeroOs(c.numero)} para ${ETAPA_LABEL[proxima]}` : "Sem próxima etapa"}
                        onClick={() => proxima && enviar(c, proxima)}
                      >
                        <ChevronRight aria-hidden className="size-4" />
                      </Button>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
