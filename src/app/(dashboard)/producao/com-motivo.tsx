"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/actions";
import { tratarResultado } from "@/lib/form";

/** Botão que pede um texto curto antes de executar. */
export function ComMotivo({
  acao,
  rotulo,
  pergunta,
  confirmar,
  compacto = false,
}: {
  acao: (texto: string) => Promise<ActionResult>;
  rotulo: string;
  pergunta: string;
  confirmar: string;
  compacto?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [pendente, startTransition] = useTransition();
  const tamanho = compacto ? "h-7 text-xs" : undefined;

  if (!aberto) {
    return (
      <Button type="button" size="sm" variant="outline" className={tamanho} onClick={() => setAberto(true)}>
        {rotulo}
      </Button>
    );
  }
  return (
    <form
      className="flex w-full flex-wrap items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          if (tratarResultado(await acao(texto))) {
            setAberto(false);
            setTexto("");
          }
        });
      }}
    >
      <Input
        aria-label={pergunta}
        placeholder={pergunta}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        maxLength={300}
        autoFocus
        className={compacto ? "h-8 text-xs" : "max-w-sm"}
      />
      <Button type="submit" size="sm" className={tamanho} disabled={pendente || texto.trim().length < 3}>
        {confirmar}
      </Button>
      <Button type="button" size="sm" variant="ghost" className={tamanho} onClick={() => setAberto(false)}>
        Voltar
      </Button>
    </form>
  );
}
