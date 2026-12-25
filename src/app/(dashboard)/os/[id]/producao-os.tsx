"use client";

import { ComMotivo } from "../../producao/com-motivo";
import { devolverParaAnalise, marcarFaltaPeca, marcarPecaChegou } from "../../producao/actions";
import { BotaoAcao } from "@/components/form-acao";

/** Falta de peça e volta para análise, para OS autorizada e ainda não pronta. */
export function ProducaoOs({ osId, falta, podeDevolver }: { osId: string; falta: string | null; podeDevolver: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {falta ? (
        <>
          <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-1.5 text-sm" data-testid="falta-peca">
            Aguardando peça: {falta}
          </p>
          <BotaoAcao acao={() => marcarPecaChegou(osId)}>Peça chegou</BotaoAcao>
        </>
      ) : (
        <ComMotivo rotulo="Falta peça" pergunta="Qual peça falta?" confirmar="Marcar" acao={(nota) => marcarFaltaPeca({ os_id: osId, nota })} />
      )}
      {podeDevolver ? (
        <ComMotivo
          rotulo="Precisa de análise"
          pergunta="Por que precisa de análise?"
          confirmar="Voltar para análise"
          acao={(motivo) => devolverParaAnalise({ os_id: osId, motivo })}
        />
      ) : null}
    </div>
  );
}
