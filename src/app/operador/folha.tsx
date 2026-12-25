"use client";

import { useEffect, useRef, useState } from "react";

export type DadosFolha = { medida?: string; nota?: string; foto?: File };

const CAMPO = "min-h-12 w-full rounded-lg border bg-background px-3 py-2 text-base font-normal";

/** Folha que sobe de baixo para completar "Terminei" ou "Falta peça". */
export function Folha({
  tipo,
  os,
  aoFechar,
  aoEnviar,
}: {
  tipo: "terminou" | "falta_peca";
  os: string;
  aoFechar: () => void;
  aoEnviar: (dados: DadosFolha) => Promise<boolean>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  const falta = tipo === "falta_peca";

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        aoFechar();
      }}
      aria-labelledby="folha-titulo"
      className="mx-auto mt-auto mb-0 w-full max-w-md rounded-t-2xl bg-background p-5 text-foreground backdrop:bg-black/60"
    >
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const foto = f.get("foto");
          setEnviando(true);
          const ok = await aoEnviar({
            medida: String(f.get("medida") ?? "").trim(),
            nota: String(f.get("nota") ?? "").trim(),
            foto: foto instanceof File && foto.size ? foto : undefined,
          });
          setEnviando(false);
          if (ok) aoFechar();
        }}
      >
        <h2 id="folha-titulo" className="text-xl font-bold">
          {falta ? "O que falta?" : `Terminou a ${os}?`}
        </h2>
        {falta ? (
          <label className="grid gap-1.5 text-sm font-semibold">
            Peça que falta
            <input name="nota" required minLength={3} maxLength={300} pattern=".*\S.*\S.*\S.*" placeholder="Ex.: jogo de juntas" className={CAMPO} />
          </label>
        ) : (
          <>
            <label className="grid gap-1.5 text-sm font-semibold">
              Medida final (se tiver)
              <input name="medida" maxLength={120} placeholder="Ex.: 85,02" className={CAMPO} />
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">
              Foto (se quiser)
              <input name="foto" type="file" accept="image/*" className={CAMPO} />
            </label>
          </>
        )}
        <button disabled={enviando} className="min-h-12 rounded-lg bg-[#ff6a1a] text-base font-semibold text-[#1d0c00] disabled:opacity-50">
          {enviando ? "Guardando…" : falta ? "Avisar" : "Terminei"}
        </button>
        <button type="button" className="min-h-12 rounded-lg border text-base font-semibold" onClick={aoFechar}>
          Voltar
        </button>
      </form>
    </dialog>
  );
}
