"use client";

import { BotaoAcao, FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { conectarAssistente, desconectarAssistente, enviarResumoAgora, salvarResumo } from "./actions";

export function FormChave({ conectado }: { conectado: boolean }) {
  return (
    <div className="grid gap-4">
      <FormAcao acao={conectarAssistente} rotulo={conectado ? "Trocar chave" : "Conectar"} enviando="Conferindo…" nome="Conectar assistente" className="grid gap-3" limpar>
        {(erros) => (
          <FormField id="chave" label="Chave de API" error={erros.chave} hint="Guardada cifrada; ninguém consegue vê-la depois.">
            <Input id="chave" name="chave" type="password" autoComplete="off" spellCheck={false} />
          </FormField>
        )}
      </FormAcao>
      {conectado ? (
        <div>
          <BotaoAcao acao={desconectarAssistente} confirmar="Apagar a chave e desligar o assistente?" variante="ghost">
            Desconectar
          </BotaoAcao>
        </div>
      ) : null}
    </div>
  );
}

export function FormResumo({ ligado, hora }: { ligado: boolean; hora: number }) {
  return (
    <div className="grid gap-4">
      <FormAcao acao={salvarResumo} rotulo="Salvar" nome="Resumo diário" className="grid gap-3">
        {(erros) => (
          <>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="ligado" defaultChecked={ligado} className="size-4" />
              Enviar o resumo todo dia
            </label>
            <FormField id="hora" label="A partir das" error={erros.hora}>
              <NativeSelect id="hora" name="hora" defaultValue={String(hora)} className="w-28">
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {h}h
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </>
        )}
      </FormAcao>
      <div>
        <BotaoAcao acao={enviarResumoAgora}>Enviar um agora para mim</BotaoAcao>
      </div>
    </div>
  );
}
