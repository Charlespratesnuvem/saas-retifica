"use client";

import { Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function PortalLink({
  url,
  whatsapp,
  numero,
  rotulo = "Link de acompanhamento",
  mensagem,
}: {
  url: string;
  whatsapp: string | null;
  numero: string;
  rotulo?: string;
  mensagem?: string;
}) {
  const texto = mensagem ?? `Olá! Acompanhe o seu motor (${numero}) por este link: ${url}`;
  const telefone = whatsapp ? whatsapp.replace(/\D/g, "") : "";
  const wa = `https://wa.me/${telefone.length >= 10 && !telefone.startsWith("55") ? `55${telefone}` : telefone}?text=${encodeURIComponent(texto)}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input readOnly value={url} aria-label={rotulo} className="min-w-0 flex-1 text-xs" onFocus={(e) => e.target.select()} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            toast.success("Link copiado.");
          } catch {
            toast.error("Não foi possível copiar. Selecione o link e copie.");
          }
        }}
      >
        <Copy aria-hidden className="size-4" />
        Copiar
      </Button>
      <Button asChild variant="outline" size="sm">
        <a href={wa} target="_blank" rel="noreferrer">
          <MessageCircle aria-hidden className="size-4" />
          {rotulo === "Link de acompanhamento" ? "Enviar no WhatsApp" : "Enviar orçamento no WhatsApp"}
        </a>
      </Button>
    </div>
  );
}
