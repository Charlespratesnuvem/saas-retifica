"use client";

import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { responderPedido } from "./actions";

export function FormAutorizar({ pedido, empresas, ativa }: { pedido: Record<string, string>; empresas: { id: string; nome: string }[]; ativa: string }) {
  const [erro, setErro] = useState<string>();
  const [pendente, startTransition] = useTransition();

  function enviar(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget, e.nativeEvent.submitter);
    startTransition(async () => {
      const r = await responderPedido(pedido, dados);
      if (r && !r.ok) setErro(r.error);
    });
  }

  return (
    <form onSubmit={enviar} className="grid gap-4" aria-label="Autorizar acesso da IA">
      {empresas.length === 1 ? (
        <input type="hidden" name="empresa" value={empresas[0].id} />
      ) : (
        <FormField id="empresa" label="Empresa" hint="A conexão vale só para esta empresa.">
          <NativeSelect id="empresa" name="empresa" defaultValue={ativa}>
            {empresas.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}
      {erro ? (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decisao" value="autorizar" disabled={pendente}>
          {pendente ? "Aguarde…" : "Autorizar"}
        </Button>
        <Button type="submit" name="decisao" value="recusar" variant="outline" disabled={pendente}>
          Recusar
        </Button>
      </div>
    </form>
  );
}
