import "server-only";
import { serverEnv } from "@/lib/env.server";

type Email = {
  para: string;
  assunto: string;
  html: string;
  texto: string;
};

/**
 * Envia e-mail transacional pelo Resend. Sem RESEND_API_KEY (desenvolvimento),
 * apenas registra no log e devolve sucesso.
 */
export async function enviarEmail({ para, assunto, html, texto }: Email) {
  const env = serverEnv();

  if (!env.RESEND_API_KEY) {
    console.info(`[email:dev] Para: ${para} | ${assunto}\n${texto}`);
    return { ok: true as const };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [para], subject: assunto, html, text: texto }),
  });

  if (!res.ok) {
    console.error("[email] falha no Resend", res.status, await res.text());
    return { ok: false as const };
  }
  return { ok: true as const };
}

export function escaparHtml(texto: string) {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
