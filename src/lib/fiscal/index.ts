import "server-only";
import { focusnfe } from "./focus";
import type { ProvedorFiscal } from "./tipos";

/** Serviço em uso para novas conexões. */
export const PROVEDOR_PADRAO: ProvedorFiscal = focusnfe;
const PROVEDORES: readonly ProvedorFiscal[] = [focusnfe];

export function provedorPorId(id: string) {
  const p = PROVEDORES.find((x) => x.id === id);
  if (!p) throw new Error(`Serviço fiscal desconhecido: ${id}`);
  return p;
}
