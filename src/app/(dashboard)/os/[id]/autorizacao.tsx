"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import type { CobrancaSemAutorizacao } from "@/lib/quadro";
import { encerrarNaoAutorizada } from "../../producao/actions";

type Linha = { servico_id: string | null; descricao: string; valor: string };

/** O cliente não quis o serviço: cobra lavação e análise, ou dispensa com motivo. */
export function EncerrarNaoAutorizada({ osId, sugestao, motivoInicial }: { osId: string; sugestao: CobrancaSemAutorizacao; motivoInicial: string }) {
  const [aberto, setAberto] = useState(motivoInicial !== "");
  const [motivo, setMotivo] = useState(motivoInicial);
  const [dispensar, setDispensar] = useState(false);
  const [dispensa, setDispensa] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>(() =>
    sugestao.itens.length
      ? sugestao.itens.map((i) => ({
          servico_id: i.servico_id,
          descricao: i.descricao,
          valor: i.valor === null ? "" : Number(i.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2 }),
        }))
      : [
          { servico_id: null, descricao: "Lavação", valor: "" },
          { servico_id: null, descricao: "Análise Dimensional e Diagnóstico", valor: "" },
        ],
  );
  const [erros, setErros] = useState<Record<string, string | undefined>>({});
  const [pendente, startTransition] = useTransition();

  if (!aberto) {
    return (
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => setAberto(true)}>
          Cliente não autorizou
        </Button>
      </div>
    );
  }
  return (
    <form
      aria-label="Encerrar orçamento não autorizado"
      className="grid gap-4 rounded-md border p-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await encerrarNaoAutorizada({
            os_id: osId,
            motivo,
            dispensar: dispensar ? dispensa || " " : undefined,
            itens: dispensar ? [] : linhas,
          });
          setErros(r.ok ? {} : Object.fromEntries(Object.entries(r.fieldErrors ?? {}).map(([k, v]) => [k, v?.[0]])));
          tratarResultado(r);
        });
      }}
    >
      <p className="text-sm font-medium">Encerrar o orçamento e cobrar só a lavação e a análise</p>
      <FormField id="nao-autorizada-motivo" label="Motivo do cliente" error={erros.motivo}>
        <Input id="nao-autorizada-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      </FormField>
      {dispensar ? (
        <FormField id="nao-autorizada-dispensa" label="Motivo para não cobrar" error={erros.dispensar}>
          <Input id="nao-autorizada-dispensa" value={dispensa} onChange={(e) => setDispensa(e.target.value)} maxLength={300} />
        </FormField>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {linhas.map((l, n) => (
            <FormField key={l.servico_id ?? l.descricao} id={`cobrar-${n}`} label={`${l.descricao} (R$)`} error={erros[`itens.${n}.valor`]}>
              <Input
                id={`cobrar-${n}`}
                inputMode="decimal"
                value={l.valor}
                onChange={(e) => setLinhas((v) => v.map((x, i) => (i === n ? { ...x, valor: e.target.value } : x)))}
              />
            </FormField>
          ))}
          {erros.itens ? <p className="col-span-full text-sm text-destructive">{erros.itens}</p> : null}
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={dispensar} onChange={(e) => setDispensar(e.target.checked)} />
        Não cobrar deste cliente
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={pendente}>
          {pendente ? "Encerrando…" : "Encerrar orçamento"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setAberto(false)}>
          Voltar
        </Button>
      </div>
    </form>
  );
}
