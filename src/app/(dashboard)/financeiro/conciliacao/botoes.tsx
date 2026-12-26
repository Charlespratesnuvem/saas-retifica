"use client";

import { BotaoAcao } from "@/components/form-acao";
import { atualizarExtrato, desfazerConciliacao } from "./actions";

export function AtualizarAgora() {
  return <BotaoAcao acao={atualizarExtrato}>Atualizar agora</BotaoAcao>;
}

export function Desfazer({ id, aviso }: { id: string; aviso: string }) {
  return (
    <BotaoAcao acao={() => desfazerConciliacao({ id })} confirmar={aviso} variante="ghost">
      Desfazer
    </BotaoAcao>
  );
}
