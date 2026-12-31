"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { BotaoAcao } from "@/components/form-acao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { desconectarIa } from "./actions";

export function Endereco({ url }: { url: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      toast.success("Endereço copiado.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o endereço e copie.");
    }
  }
  return (
    <div className="flex gap-2">
      <Input readOnly value={url} aria-label="Endereço de conexão" onFocus={(e) => e.currentTarget.select()} />
      <Button type="button" variant="outline" onClick={copiar}>
        {copiado ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
        Copiar
      </Button>
    </div>
  );
}

export function Desconectar({ id }: { id: string }) {
  return (
    <BotaoAcao acao={() => desconectarIa(id)} confirmar="Cortar o acesso?">
      Desconectar
    </BotaoAcao>
  );
}
