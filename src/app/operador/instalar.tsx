"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

type EventoInstalar = Event & { prompt: () => Promise<void> };

const semAssinatura = () => () => {};
const instalado = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Oferece colocar o app na tela de início. Some quando já está instalado. */
export function Instalar() {
  const [evento, setEvento] = useState<EventoInstalar | null>(null);
  const [aceito, setAceito] = useState(false);
  const jaInstalado = useSyncExternalStore(semAssinatura, instalado, () => true);
  const ehIphone = useSyncExternalStore(semAssinatura, iphone, () => false);

  useEffect(() => {
    const aoOferecer = (e: Event) => {
      e.preventDefault();
      setEvento(e as EventoInstalar);
    };
    const aoInstalar = () => setAceito(true);
    window.addEventListener("beforeinstallprompt", aoOferecer);
    window.addEventListener("appinstalled", aoInstalar);
    return () => {
      window.removeEventListener("beforeinstallprompt", aoOferecer);
      window.removeEventListener("appinstalled", aoInstalar);
    };
  }, []);

  if (jaInstalado || aceito || (!evento && !ehIphone)) return null;
  return (
    <div className="grid gap-2 rounded-xl bg-[#0f4450] p-3.5 text-sm text-white">
      <p className="font-semibold">Coloque o app na tela do celular</p>
      {evento ? (
        <button
          type="button"
          className="min-h-11 w-fit rounded-lg bg-white px-4 font-semibold text-[#0f4450]"
          onClick={() => {
            void evento.prompt();
            setEvento(null);
          }}
        >
          Instalar
        </button>
      ) : (
        <p>No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.</p>
      )}
    </div>
  );
}
