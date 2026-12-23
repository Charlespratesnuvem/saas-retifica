import "server-only";
import { asaas } from "./asaas";
import type { ProvedorCobranca } from "./tipos";

/** Serviços de cobrança disponíveis. Um serviço novo entra nesta lista. */
export const PROVEDORES: readonly ProvedorCobranca[] = [asaas];

export function provedorPorId(id: string) {
  const p = PROVEDORES.find((x) => x.id === id);
  if (!p) throw new Error(`Serviço de cobrança desconhecido: ${id}`);
  return p;
}
