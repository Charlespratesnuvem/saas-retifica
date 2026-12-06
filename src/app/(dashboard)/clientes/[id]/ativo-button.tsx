"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { tratarResultado } from "@/lib/form";
import { definirClienteAtivo } from "../actions";

export function AtivoClienteButton({ id, ativo }: { id: string; ativo: boolean }) {
  const [pendente, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pendente}
      onClick={() =>
        startTransition(async () => void tratarResultado(await definirClienteAtivo({ id, ativo: !ativo })))
      }
    >
      {ativo ? "Desativar cliente" : "Reativar cliente"}
    </Button>
  );
}
