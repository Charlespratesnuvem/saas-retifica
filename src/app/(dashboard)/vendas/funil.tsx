"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { tratarResultado } from "@/lib/form";
import { duracaoDesde, numeroOs } from "@/lib/os";
import { cn } from "@/lib/utils";
import { CANAL_LABEL, ETAPAS_LEAD, ETAPA_LEAD_LABEL, formatarTelefone, moeda, type Canal, type EtapaLead } from "@/lib/vendas";
import { marcarPerdido, reabrirLead } from "./actions";

export type CartaoLead = {
  id: string;
  nome: string;
  telefone: string | null;
  motor: string | null;
  canal: Canal;
  etapa: EtapaLead;
  desde: string;
  campanha: string | null;
  osId: string | null;
  osNumero: number | null;
  valor: number | null;
  motivoPerda: string;
};

export function FormPerda({
  leadId,
  motivos,
  aoFechar,
  temOs,
}: {
  leadId: string;
  motivos: { id: string; nome: string }[];
  aoFechar: () => void;
  temOs: boolean;
}) {
  const [motivo, setMotivo] = useState("");
  const [obs, setObs] = useState("");
  const [pendente, startTransition] = useTransition();
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          if (tratarResultado(await marcarPerdido({ lead_id: leadId, motivo_id: motivo, observacao: obs }))) aoFechar();
        });
      }}
    >
      <NativeSelect aria-label="Motivo da perda" value={motivo} onChange={(e) => setMotivo(e.target.value)} className="h-8">
        <option value="">Motivo da perda…</option>
        {motivos.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nome}
          </option>
        ))}
      </NativeSelect>
      <Input
        aria-label="Observação da perda"
        placeholder="Observação (opcional)"
        value={obs}
        onChange={(e) => setObs(e.target.value)}
        className="h-8"
      />
      {temOs ? <p className="text-xs text-muted-foreground">A OS deste lead será cancelada.</p> : null}
      <div className="flex gap-1">
        <Button type="submit" size="sm" variant="destructive" disabled={!motivo || pendente}>
          Confirmar perda
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={aoFechar}>
          Voltar
        </Button>
      </div>
    </form>
  );
}

export function Funil({
  cartoes,
  motivos,
  podeEditar,
}: {
  cartoes: CartaoLead[];
  motivos: { id: string; nome: string }[];
  podeEditar: boolean;
}) {
  const [perdendo, setPerdendo] = useState<string | null>(null);
  const [pendente, startTransition] = useTransition();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex gap-3 overflow-x-auto pb-4">
      {ETAPAS_LEAD.map((etapa) => {
        const lista = cartoes.filter((c) => c.etapa === etapa);
        const total = lista.reduce((s, c) => s + (c.valor ?? 0), 0);
        return (
          <section
            key={etapa}
            aria-label={ETAPA_LEAD_LABEL[etapa]}
            className={cn(
              "flex w-64 shrink-0 flex-col gap-2 rounded-lg border bg-muted/30 p-2",
              etapa === "aprovado" && "bg-emerald-50/50 dark:bg-emerald-950/20",
              etapa === "perdido" && "bg-red-50/40 dark:bg-red-950/20",
            )}
          >
            <h2 className="flex items-center justify-between px-1 text-sm font-medium">
              {ETAPA_LEAD_LABEL[etapa]}
              <span className="text-xs text-muted-foreground">{lista.length}</span>
            </h2>
            {total > 0 ? <p className="-mt-1 px-1 text-xs text-muted-foreground">{moeda(total)}</p> : null}
            {lista.map((c) => (
              <article
                key={c.id}
                aria-label={c.nome}
                className="grid gap-1.5 rounded-md border bg-background p-2.5 text-sm shadow-sm"
              >
                <Link href={`/vendas/leads/${c.id}`} className="font-medium hover:underline">
                  {c.nome}
                </Link>
                {c.motor ? <div className="truncate text-xs text-muted-foreground">{c.motor}</div> : null}
                <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  <span className="rounded border px-1">{CANAL_LABEL[c.canal]}</span>
                  {c.campanha ? <span className="truncate">{c.campanha}</span> : null}
                  {c.telefone ? <span>{formatarTelefone(c.telefone)}</span> : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-xs">
                  {c.osId && c.osNumero ? (
                    <Link href={`/os/${c.osId}`} className="hover:underline">
                      {numeroOs(c.osNumero)}
                    </Link>
                  ) : null}
                  {c.valor ? <span className="font-medium">{moeda(c.valor)}</span> : null}
                  <span className="text-muted-foreground">há {duracaoDesde(c.desde, agora)}</span>
                </div>
                {c.etapa === "perdido" && c.motivoPerda ? (
                  <p className="text-xs text-muted-foreground">{c.motivoPerda}</p>
                ) : null}
                {podeEditar && perdendo === c.id ? (
                  <FormPerda leadId={c.id} motivos={motivos} temOs={!!c.osId} aoFechar={() => setPerdendo(null)} />
                ) : podeEditar ? (
                  <div className="flex gap-1">
                    {c.etapa !== "aprovado" && c.etapa !== "perdido" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        aria-label={`Marcar ${c.nome} como perdido`}
                        onClick={() => setPerdendo(c.id)}
                      >
                        Perdido
                      </Button>
                    ) : null}
                    {c.etapa === "perdido" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        disabled={pendente}
                        onClick={() => startTransition(async () => void tratarResultado(await reabrirLead(c.id)))}
                      >
                        Reabrir
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}
