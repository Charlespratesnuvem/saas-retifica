"use client";

import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/actions";

/**
 * Trata o retorno de uma Server Action no cliente: mostra o toast e marca os
 * campos com erro vindos da validação do servidor.
 */
export function tratarResultado<T extends FieldValues, R>(
  resultado: ActionResult<R> | undefined,
  setError?: UseFormSetError<T>,
) {
  if (!resultado) return false;
  if (resultado.ok) {
    if (resultado.message) toast.success(resultado.message);
    return true;
  }
  if (resultado.fieldErrors && setError) {
    for (const [campo, mensagens] of Object.entries(resultado.fieldErrors)) {
      if (mensagens?.[0]) setError(campo as Path<T>, { message: mensagens[0] });
    }
  }
  toast.error(resultado.error);
  return false;
}
