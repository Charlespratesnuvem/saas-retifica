"use client";

import { useState } from "react";
import { FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { RESULTADO_CONTATO_LABEL, RESULTADOS_CONTATO } from "@/lib/quadro";
import { registrarContato } from "./actions";

/** Resultado da ligação para o cliente sobre o orçamento. */
export function ContatoForm({ osId, numero, amanha, recusado }: { osId: string; numero: string; amanha: string; recusado: boolean }) {
  const [resultado, setResultado] = useState("");
  const id = (campo: string) => `contato-${campo}-${osId}`;
  return (
    <FormAcao acao={registrarContato} rotulo="Registrar" nome={`Registrar contato da ${numero}`} variante="outline" limpar aoConcluir={() => setResultado("")}>
      {(erros) => (
        <>
          <input type="hidden" name="os_id" value={osId} />
          <FormField id={id("resultado")} label="O que o cliente respondeu" error={erros.resultado}>
            <NativeSelect id={id("resultado")} name="resultado" value={resultado} onChange={(e) => setResultado(e.target.value)}>
              <option value="">Escolha</option>
              {RESULTADOS_CONTATO.filter((r) => r !== "recusou" || !recusado).map((r) => (
                <option key={r} value={r}>
                  {RESULTADO_CONTATO_LABEL[r]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {resultado === "retornar_em" ? (
            <FormField id={id("data")} label="Ligar de novo em" error={erros.retornar_em}>
              <Input id={id("data")} name="retornar_em" type="date" min={amanha} />
            </FormField>
          ) : null}
          <FormField
            id={id("observacao")}
            label={resultado === "recusou" ? "Motivo da recusa" : "Observação (opcional)"}
            error={erros.observacao}
          >
            <Input id={id("observacao")} name="observacao" maxLength={500} />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}
