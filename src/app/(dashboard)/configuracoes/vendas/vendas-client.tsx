"use client";

import { useState, useTransition } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tratarResultado } from "@/lib/form";
import { criarMotivo, definirMotivoAtivo, regenerarTokenWebhook } from "./actions";

export function Copiar({ valor, rotulo, segredo = false }: { valor: string; rotulo: string; segredo?: boolean }) {
  const [visivel, setVisivel] = useState(!segredo);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        readOnly
        aria-label={rotulo}
        value={visivel ? valor : "•".repeat(24)}
        className="min-w-0 flex-1 font-mono text-xs"
        onFocus={(e) => visivel && e.target.select()}
      />
      {segredo ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setVisivel((v) => !v)}>
          {visivel ? "Ocultar" : "Mostrar"}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(valor);
            toast.success("Copiado.");
          } catch {
            toast.error("Não foi possível copiar.");
          }
        }}
      >
        <Copy aria-hidden className="size-4" />
        Copiar
      </Button>
    </div>
  );
}

export function RegenerarToken() {
  const [pendente, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pendente}
      onClick={() =>
        startTransition(async () => {
          if (!window.confirm("Gerar um novo token? O token atual para de funcionar na hora.")) return;
          tratarResultado(await regenerarTokenWebhook());
        })
      }
    >
      Gerar novo token
    </Button>
  );
}

export function Motivos({ motivos }: { motivos: { id: string; nome: string; ativo: boolean }[] }) {
  const [nome, setNome] = useState("");
  const [pendente, startTransition] = useTransition();
  return (
    <div className="grid gap-3">
      <ul className="divide-y text-sm">
        {motivos.map((m) => (
          <li key={m.id} className="flex items-center justify-between py-2">
            <span className={m.ativo ? "" : "text-muted-foreground line-through"}>{m.nome}</span>
            <Button
              size="sm"
              variant="ghost"
              disabled={pendente}
              onClick={() =>
                startTransition(async () => void tratarResultado(await definirMotivoAtivo({ id: m.id, ativo: !m.ativo })))
              }
            >
              {m.ativo ? "Desativar" : "Reativar"}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            if (tratarResultado(await criarMotivo({ nome }))) setNome("");
          });
        }}
      >
        <Input aria-label="Novo motivo de perda" placeholder="Novo motivo" value={nome} onChange={(e) => setNome(e.target.value)} />
        <Button type="submit" disabled={pendente || nome.trim().length < 2}>
          Incluir
        </Button>
      </form>
    </div>
  );
}
