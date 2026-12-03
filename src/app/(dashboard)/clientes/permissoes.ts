import type { Papel } from "@/lib/validation/schemas";

/** Papéis que cadastram e editam clientes, contatos e motores. */
export const PAPEIS_CADASTRO = ["owner", "admin", "atendente"] as const satisfies readonly Papel[];

export function podeCadastrar(papel: Papel | null) {
  return papel !== null && (PAPEIS_CADASTRO as readonly Papel[]).includes(papel);
}
