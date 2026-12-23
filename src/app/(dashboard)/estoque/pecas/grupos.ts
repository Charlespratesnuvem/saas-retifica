import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { GrupoOpcao } from "../peca-form";

/** Grupos fiscais ativos de um tipo, para as listas de escolha dos cadastros. */
export async function listarGruposFiscais(tipo: "peca" | "servico"): Promise<GrupoOpcao[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("grupos_fiscais")
    .select("id, nome, padrao")
    .eq("tipo", tipo)
    .eq("ativo", true)
    .order("nome");
  return data ?? [];
}
