import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarNota } from "./servico";

/**
 * Emite as notas das OS que entraram na fila (paga e pronta, entregue, ou
 * "Faturar OS"). A fila é gravada pelo banco junto com o pagamento; aqui só se
 * fala com o serviço de notas. Chamado logo depois da ação e, por segurança,
 * pela rotina de 5 em 5 minutos.
 */
export async function processarFaturamentos(alvo: { tenantId?: string; osId?: string } = {}) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("faturamento_reservar", {
    p_tenant: alvo.tenantId ?? null,
    p_os: alvo.osId ?? null,
    p_limite: 20,
  });
  if (error) throw new Error(`fila de faturamento: ${error.message}`);
  for (const f of (data ?? []) as { tenant_id: string; os_id: string }[]) {
    try {
      const { data: notas, error: erro } = await admin.rpc("faturamento_preparar", { p_tenant: f.tenant_id, p_os: f.os_id });
      if (erro) throw new Error(`preparar: ${erro.message}`);
      // Uma por vez: a falha de uma nota não impede a outra (enviarNota trata a recusa).
      for (const nota of (notas ?? []) as string[]) {
        try {
          await enviarNota(f.tenant_id, nota);
        } catch (e) {
          console.error("[faturamento] envio", nota, e);
        }
      }
    } catch (e) {
      // Continua na fila: a rotina tenta de novo em 10 minutos.
      console.error("[faturamento]", f.os_id, e);
    }
  }
}

/** Emite depois de responder ao usuário; a tela não espera o governo. */
export function faturarDepois(tenantId?: string) {
  after(async () => {
    try {
      await processarFaturamentos({ tenantId });
    } catch (e) {
      console.error("[faturamento] depois", e);
    }
  });
}
