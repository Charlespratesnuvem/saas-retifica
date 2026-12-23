"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { BotaoAcao, FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { MANIFESTACAO_LABEL } from "@/lib/notas";
import { buscarRecebidas, importarRecebida, manifestar } from "../actions";

export function Buscar() {
  return <BotaoAcao acao={buscarRecebidas}>Buscar na SEFAZ agora</BotaoAcao>;
}

export function Importar({ chave }: { chave: string }) {
  const router = useRouter();
  return (
    <BotaoAcao
      acao={() => importarRecebida(chave)}
      aoConcluir={(d) => router.push(`/estoque/notas/${(d as { id: string }).id}`)}
    >
      Lançar no estoque
    </BotaoAcao>
  );
}

export function Manifestar({ chave, atual }: { chave: string; atual: string | null }) {
  const opcoes = Object.keys(MANIFESTACAO_LABEL).filter((t) => t !== atual);
  const [tipo, setTipo] = useState(opcoes[0]);
  return (
    <details>
      <summary className="cursor-pointer text-sm underline">Manifestar</summary>
      <FormAcao acao={manifestar} rotulo="Registrar na SEFAZ" enviando="Registrando…" nome={`Manifestar nota ${chave}`} variante="outline" className="mt-2 grid gap-2">
        {(erros) => (
          <>
            <input type="hidden" name="chave" value={chave} />
            <NativeSelect name="tipo" aria-label="Manifestação" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              {opcoes.map((t) => (
                <option key={t} value={t}>
                  {MANIFESTACAO_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
            {tipo === "nao_realizada" ? (
              <FormField id={`just-${chave}`} label="Motivo" error={erros.justificativa}>
                <Input id={`just-${chave}`} name="justificativa" />
              </FormField>
            ) : null}
          </>
        )}
      </FormAcao>
    </details>
  );
}
