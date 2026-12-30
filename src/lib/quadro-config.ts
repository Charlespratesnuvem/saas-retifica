import "server-only";
import { createClient } from "@/lib/supabase/server";
import { QUADRO_PADRAO, type QuadroConfig } from "@/lib/quadro";

export async function lerQuadroConfig(): Promise<QuadroConfig> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("quadro_config")
    .select("usa_desmontagem, usa_montagem, usa_numero_externo, dias_contato, dias_decisao, servicos_sem_autorizacao")
    .maybeSingle();
  return (data as QuadroConfig | null) ?? QUADRO_PADRAO;
}
