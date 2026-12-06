"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tratarResultado } from "@/lib/form";
import { ACAO_STATUS_LABEL, PODE_CANCELAR, PROXIMOS_STATUS, type StatusOs } from "@/lib/os";
import { avancarOs } from "../actions";

const SO_BALCAO: StatusOs[] = ["aprovada", "entregue"];

export function AcoesOs({
  osId,
  status,
  podeAprovarCancelarEntregar,
  recepcaoPronta,
  analiseConcluida,
  temOrcamento = true,
}: {
  osId: string;
  status: StatusOs;
  podeAprovarCancelarEntregar: boolean;
  recepcaoPronta: boolean;
  analiseConcluida: boolean;
  temOrcamento?: boolean;
}) {
  const [pendente, startTransition] = useTransition();
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");

  const proximos = PROXIMOS_STATUS[status].filter((s) => podeAprovarCancelarEntregar || !SO_BALCAO.includes(s));
  const podeCancelar = podeAprovarCancelarEntregar && PODE_CANCELAR.includes(status);

  function avancar(para: StatusOs, observacao?: string) {
    startTransition(async () => {
      const ok = tratarResultado(await avancarOs({ os_id: osId, para, observacao }));
      if (ok && para === "cancelada") setCancelando(false);
    });
  }

  if (cancelando) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          avancar("cancelada", motivo);
        }}
      >
        <Input
          aria-label="Motivo do cancelamento"
          placeholder="Motivo do cancelamento"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className="w-64"
          autoFocus
        />
        <Button type="submit" variant="destructive" disabled={pendente || motivo.trim().length < 3}>
          Confirmar cancelamento
        </Button>
        <Button type="button" variant="ghost" onClick={() => setCancelando(false)}>
          Voltar
        </Button>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {proximos.map((para, i) => {
        const voltar = status === "aguardando_aprovacao" && para === "em_analise";
        const bloqueado =
          (status === "recebida" && para === "em_analise" && !recepcaoPronta) ||
          (para === "aguardando_aprovacao" && (!analiseConcluida || !temOrcamento));
        return (
          <Button
            key={para}
            variant={i === 0 && !voltar ? "default" : "outline"}
            disabled={pendente || bloqueado}
            title={
              bloqueado
                ? para === "em_analise"
                  ? "Faça a conferência e as fotos mínimas da recepção"
                  : !analiseConcluida
                    ? "Conclua a Análise Dimensional e Diagnóstico"
                    : "Inclua os serviços e peças do orçamento"
                : undefined
            }
            onClick={() => avancar(para)}
          >
            {voltar ? "Voltar para análise" : ACAO_STATUS_LABEL[para]}
          </Button>
        );
      })}
      {podeCancelar ? (
        <Button variant="ghost" disabled={pendente} onClick={() => setCancelando(true)}>
          Cancelar OS
        </Button>
      ) : null}
    </div>
  );
}
