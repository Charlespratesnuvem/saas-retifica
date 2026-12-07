"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { tratarResultado } from "@/lib/form";
import { importarNota } from "../actions";

export function ImportarNota() {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [pendente, startTransition] = useTransition();

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    startTransition(async () => {
      const r = await importarNota(dados);
      if (tratarResultado(r) && r.ok && r.data) {
        ref.current?.reset();
        router.push(`/estoque/notas/${r.data.id}`);
      }
    });
  }

  return (
    <form ref={ref} onSubmit={enviar} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" aria-label="Importar XML da nota">
      <div className="grid gap-2">
        <Label htmlFor="nota-xml">Arquivo XML da NF-e de compra</Label>
        <input
          id="nota-xml"
          name="xml"
          type="file"
          accept=".xml,text/xml,application/xml"
          required
          className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-sm"
        />
      </div>
      <Button type="submit" disabled={pendente}>
        <FileUp aria-hidden className="size-4" />
        {pendente ? "Lendo a nota…" : "Importar"}
      </Button>
    </form>
  );
}
