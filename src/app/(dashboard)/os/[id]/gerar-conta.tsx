"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { tratarResultado } from "@/lib/form";
import { gerarReceberOs } from "../../financeiro/actions";

export function GerarConta({ osId }: { osId: string }) {
  const [pendente, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pendente}
      onClick={() => startTransition(async () => void tratarResultado(await gerarReceberOs({ id: osId })))}
    >
      Gerar conta a receber
    </Button>
  );
}
