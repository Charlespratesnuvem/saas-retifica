"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

export function AvisoPermissao() {
  const erro = useSearchParams().get("erro");
  useEffect(() => {
    if (erro === "sem-permissao") toast.error("Você não tem permissão para acessar aquela página.");
  }, [erro]);
  return null;
}
