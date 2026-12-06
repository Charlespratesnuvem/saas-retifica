import "server-only";
import { headers } from "next/headers";

/**
 * IP de quem fez a requisição, como o Caddy informa (X-Forwarded-For).
 * O Caddy descarta o cabeçalho vindo do cliente quando ele não é um proxy
 * confiável, então o primeiro endereço da lista é o do visitante.
 */
export async function ipDaRequisicao() {
  const h = await headers();
  const lista = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = lista || h.get("x-real-ip")?.trim() || "";
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null;
}

export async function navegadorDaRequisicao() {
  return (await headers()).get("user-agent")?.slice(0, 300) ?? null;
}
