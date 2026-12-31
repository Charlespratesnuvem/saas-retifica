import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarEmail, escaparHtml } from "@/lib/email";
import { urlPublica } from "@/lib/env";
import { dataBr } from "@/lib/os";
import { avisoCertificado, gruposDePendencias, indicadoresDeAgora, indicadoresDoPeriodo, type Indicador, type Relatorio } from "@/lib/relatorio";
import { hojeSp } from "@/lib/vendas";

async function buscar(tenantId: string, inicio: string, fim: string) {
  const { data, error } = await createAdminClient().rpc("relatorio_empresa", { p_tenant: tenantId, p_inicio: inicio, p_fim: fim });
  if (error) throw new Error(`relatorio: ${error.message}`);
  return data as Relatorio;
}

/** Monta o e-mail: o dia anterior, o mês até ontem e o que está pendente agora. */
export async function montarResumo(tenantId: string, empresa: string) {
  const ontem = hojeSp(-1);
  const [dia, mes] = await Promise.all([buscar(tenantId, ontem, ontem), buscar(tenantId, `${ontem.slice(0, 7)}-01`, ontem)]);
  const aviso = avisoCertificado(dia);
  const blocos: [string, Indicador[]][] = [
    [`Ontem, ${dataBr(ontem)}`, indicadoresDoPeriodo(dia)],
    ["No mês, até ontem", indicadoresDoPeriodo(mes)],
    ["Agora", indicadoresDeAgora(dia)],
  ];
  const pendencias = gruposDePendencias(dia);
  const link = (caminho: string) => urlPublica(caminho).toString();

  const tabela = (itens: Indicador[]) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itens
      .map(
        (i) =>
          `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${escaparHtml(i.label)}${
            i.nota ? `<br><span style="color:#777;font-size:12px">${escaparHtml(i.nota)}</span>` : ""
          }</td><td align="right" style="padding:6px 0;border-bottom:1px solid #eee;white-space:nowrap"><strong>${escaparHtml(i.valor)}</strong></td></tr>`,
      )
      .join("")}</table>`;
  const titulo = (t: string) => `<h2 style="font-size:16px;margin:24px 0 8px">${escaparHtml(t)}</h2>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;max-width:560px">
<h1 style="font-size:20px;margin:0">Resumo do dia · ${escaparHtml(empresa)}</h1>
${aviso ? `<p style="color:#b00020"><strong>${escaparHtml(aviso)}</strong></p>` : ""}
${titulo("Para resolver")}
${
  pendencias.length === 0
    ? "<p>Nada pendente. Tudo em dia.</p>"
    : pendencias
        .map(
          (g) =>
            `<p style="margin:12px 0 4px"><strong>${escaparHtml(g.titulo)}: ${g.total}</strong></p><ul style="margin:0;padding-left:18px">${g.itens
              .slice(0, 5)
              .map((i) => `<li><a href="${link(i.href)}" style="color:#1a56db">${escaparHtml(i.texto)}</a></li>`)
              .join("")}${g.total > 5 ? `<li><a href="${link(g.verTodos)}" style="color:#1a56db">ver todos</a></li>` : ""}</ul>`,
        )
        .join("")
}
${blocos.map(([t, itens]) => titulo(t) + tabela(itens)).join("")}
<p style="margin-top:24px"><a href="${link("/relatorios")}" style="color:#1a56db">Abrir relatórios</a></p>
<p style="color:#777;font-size:12px">Para mudar a hora ou parar de receber: <a href="${link("/configuracoes/assistente")}" style="color:#777">configuração do assistente</a>.</p>
</div>`;
  const texto = [
    `Resumo do dia · ${empresa}`,
    ...(aviso ? [aviso] : []),
    "PARA RESOLVER",
    ...(pendencias.length === 0
      ? ["Nada pendente. Tudo em dia."]
      : pendencias.flatMap((g) => [`${g.titulo}: ${g.total}`, ...g.itens.slice(0, 5).map((i) => `- ${i.texto}`)])),
    ...blocos.flatMap(([t, itens]) => [t.toUpperCase(), ...itens.map((i) => `${i.label}: ${i.valor}${i.nota ? ` (${i.nota})` : ""}`)]),
    link("/relatorios"),
  ].join("\n");
  return { assunto: `Resumo de ${dataBr(ontem)} · ${empresa}`, html, texto };
}

let rodando = false;
/** Envia o resumo das empresas cuja hora chegou. A reserva no banco garante um por dia. */
export async function rodarResumos() {
  if (rodando) return;
  rodando = true;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("assistente_reservar_resumos", { p_limite: 10 });
    if (error) throw new Error(`reservar: ${error.message}`);
    for (const e of (data ?? []) as { tenant_id: string; empresa: string; emails: string[] }[]) {
      let falha: string | null = null;
      try {
        const email = await montarResumo(e.tenant_id, e.empresa);
        for (const para of e.emails) {
          if (!(await enviarEmail({ para, ...email })).ok) falha = "O e-mail não pôde ser enviado.";
        }
      } catch (erro) {
        console.error("[resumo]", e.tenant_id, erro);
        falha = "O resumo não pôde ser montado.";
      }
      if (falha) {
        await admin
          .from("assistente_config")
          .update({ resumo_erro: `${falha} Tentativa de ${dataBr(new Date().toISOString(), true)}.` })
          .eq("tenant_id", e.tenant_id);
      }
    }
  } catch (e) {
    console.error("[resumo] rotina", e);
  } finally {
    rodando = false;
  }
}
