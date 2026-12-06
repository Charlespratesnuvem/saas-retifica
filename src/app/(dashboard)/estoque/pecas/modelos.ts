import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ModeloOpcao } from "../peca-form";

/** Modelos de motor ativos da empresa, para marcar a compatibilidade. */
export async function listarModelos(): Promise<ModeloOpcao[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("modelos_motor")
    .select("id, fabricante, modelo")
    .eq("ativo", true)
    .order("fabricante")
    .order("modelo");
  return (data ?? []).map((m) => ({ id: m.id, nome: `${m.fabricante} ${m.modelo}` }));
}
