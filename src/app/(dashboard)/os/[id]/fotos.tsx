"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { tratarResultado } from "@/lib/form";
import { comprimirImagem } from "@/lib/imagem";
import { ETAPA_LABEL, type Etapa } from "@/lib/os";
import { definirFotoNoPortal, enviarFoto, removerFoto } from "../actions";

export type Foto = {
  id: string;
  etapa: string;
  legenda: string | null;
  visivel_portal: boolean;
  url: string | null;
};

export function EnviarFoto({ osId, etapa }: { osId: string; etapa: Etapa | "recepcao" }) {
  const input = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(0);

  async function enviar(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    const lista = Array.from(arquivos);
    setEnviando(lista.length);
    let enviadas = 0;
    for (const arquivo of lista) {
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
      setEnviando((n) => n - 1);
    }
    if (enviadas) toast.success(enviadas === 1 ? "Foto enviada." : `${enviadas} fotos enviadas.`);
    if (input.current) input.current.value = "";
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="sr-only"
        aria-label={`Adicionar fotos (${ETAPA_LABEL[etapa]})`}
        onChange={(e) => void enviar(e.target.files)}
      />
      <Button type="button" variant="outline" size="sm" disabled={enviando > 0} onClick={() => input.current?.click()}>
        <Camera aria-hidden className="size-4" />
        {enviando > 0 ? `Enviando ${enviando}…` : `Adicionar fotos (${ETAPA_LABEL[etapa]})`}
      </Button>
    </>
  );
}

export function FotoCard({
  foto,
  osId,
  podeEditar,
  podeRemover,
}: {
  foto: Foto;
  osId: string;
  podeEditar: boolean;
  podeRemover: boolean;
}) {
  const [pendente, startTransition] = useTransition();
  const [visivel, setVisivel] = useOptimistic(foto.visivel_portal);
  return (
    <li className="grid gap-2 rounded-md border p-2 text-xs">
      {foto.url ? (
        <a href={foto.url} target="_blank" rel="noreferrer">
          {/* URL assinada e temporária do Storage: o otimizador de imagens não se aplica. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={foto.url} alt={foto.legenda ?? `Foto de ${ETAPA_LABEL[foto.etapa as Etapa]}`} className="aspect-square w-full rounded object-cover" />
        </a>
      ) : (
        <div className="grid aspect-square place-items-center rounded bg-muted text-muted-foreground">Sem prévia</div>
      )}
      <span className="text-muted-foreground">{ETAPA_LABEL[foto.etapa as Etapa]}</span>
      {podeEditar ? (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={visivel}
            disabled={pendente}
            onChange={(e) => {
              const novo = e.target.checked;
              startTransition(async () => {
                setVisivel(novo);
                tratarResultado(await definirFotoNoPortal({ id: foto.id, os_id: osId, visivel: novo }));
              });
            }}
          />
          Mostrar ao cliente
        </label>
      ) : foto.visivel_portal ? (
        <span>Visível ao cliente</span>
      ) : null}
      {podeRemover ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pendente}
          onClick={() => startTransition(async () => void tratarResultado(await removerFoto({ id: foto.id, os_id: osId })))}
        >
          Remover
        </Button>
      ) : null}
    </li>
  );
}
