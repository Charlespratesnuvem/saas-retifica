"use client";

import { toast } from "sonner";
import { comprimirImagem } from "@/lib/imagem";
import type { Etapa } from "@/lib/os";
import { enviarFoto } from "./actions";

/** Comprime e envia uma foto por vez. Devolve quantas subiram. */
export async function enviarFotos(osId: string, etapa: Etapa | "recepcao", arquivos: File[], aoTerminarUma?: () => void) {
  let enviadas = 0;
  for (const arquivo of arquivos) {
    try {
      const blob = await comprimirImagem(arquivo);
      const fd = new FormData();
      fd.set("os_id", osId);
      fd.set("etapa", etapa);
      fd.set("arquivo", new File([blob], "foto.jpg", { type: "image/jpeg" }));
      const r = await enviarFoto(fd);
      if (r.ok) enviadas++;
      else toast.error(r.error);
    } catch {
      toast.error(`Não foi possível ler a foto ${arquivo.name}.`);
    }
    aoTerminarUma?.();
  }
  return enviadas;
}
