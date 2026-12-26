"use client";

import { FormAcao } from "@/components/form-acao";
import { Label } from "@/components/ui/label";
import { enviarExtrato } from "./actions";

export function EnviarExtrato() {
  return (
    <FormAcao acao={enviarExtrato} rotulo="Enviar extrato" enviando="Lendo o extrato…" nome="Enviar extrato" className="grid gap-3" limpar>
      {() => (
        <div className="grid gap-2">
          <Label htmlFor="extrato-ofx">Arquivo OFX</Label>
          <input
            id="extrato-ofx"
            name="ofx"
            type="file"
            accept=".ofx,application/x-ofx,application/octet-stream"
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-sm"
          />
        </div>
      )}
    </FormAcao>
  );
}
