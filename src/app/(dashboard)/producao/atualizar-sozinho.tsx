"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Traz para o quadro aberto o que os operadores lançaram no app. */
export function AtualizarSozinho({ segundos = 30 }: { segundos?: number }) {
  const router = useRouter();
  useEffect(() => {
    const atualizar = () => {
      if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    };
    const t = setInterval(atualizar, segundos * 1000);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", atualizar);
    };
  }, [router, segundos]);
  return null;
}
