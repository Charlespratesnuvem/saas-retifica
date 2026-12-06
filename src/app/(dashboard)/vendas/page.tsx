import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CANAL_LABEL, hojeSp, moeda, type Canal, type EtapaLead } from "@/lib/vendas";
import { Funil, type CartaoLead } from "./funil";

export const metadata: Metadata = { title: "Vendas" };

type Indicadores = {
  resumo: { leads: number; com_motor: number; orcamentos: number; aprovados: number; perdidos: number; valor_aprovado: number };
  por_canal: { canal: Canal; leads: number; orcamentos: number; aprovados: number; valor_aprovado: number }[];
  por_campanha: { campanha: string; origem: string | null; leads: number; aprovados: number }[];
  perdas: { motivo: string; quantidade: number }[];
};

function pct(a: number, b: number) {
  return b > 0 ? `${Math.round((a / b) * 100)}%` : "—";
}

export default async function VendasPage() {
  const ctx = await requireEmpresa();
  const supabase = await createClient();

  const hoje = hojeSp();
  const inicioMes = `${hoje.slice(0, 8)}01`;
  const corte = hojeSp(-30);

  const [{ data: leads }, { data: motivos }, { data: ind }] = await Promise.all([
    supabase
      .from("leads")
      .select("id, nome, telefone, motor, canal, etapa, etapa_desde, os_id, utm_campaign, perda_observacao, motivos_perda(nome)")
      .or(`etapa.not.in.(aprovado,perdido),etapa_desde.gte."${corte}"`)
      .order("etapa_desde", { ascending: false })
      .limit(500),
    supabase.from("motivos_perda").select("id, nome").eq("ativo", true).order("ordem"),
    supabase.rpc("indicadores_vendas", { p_inicio: inicioMes, p_fim: hoje }),
  ]);

  const osIds = (leads ?? []).map((l) => l.os_id).filter(Boolean) as string[];
  const [{ data: ordens }, { data: itens }] = osIds.length
    ? await Promise.all([
        supabase.from("ordens_servico").select("id, numero, orcamento_desconto, orcamento_snapshot").in("id", osIds),
        supabase.from("os_itens").select("os_id, valor_total, tipo, origem_peca").in("os_id", osIds),
      ])
    : [{ data: [] }, { data: [] }];

  const somaItens = new Map<string, number>();
  for (const i of itens ?? []) {
    if (i.tipo === "peca" && i.origem_peca === "cliente") continue;
    somaItens.set(i.os_id, (somaItens.get(i.os_id) ?? 0) + Number(i.valor_total));
  }
  const osPorId = new Map(
    (ordens ?? []).map((o) => {
      const snap = o.orcamento_snapshot as { total: number } | null;
      const valor = snap ? Number(snap.total) : (somaItens.get(o.id) ?? 0) - Number(o.orcamento_desconto ?? 0);
      return [o.id, { numero: o.numero as number, valor }];
    }),
  );

  const cartoes: CartaoLead[] = (leads ?? []).map((l) => {
    const os = l.os_id ? osPorId.get(l.os_id) : undefined;
    return {
      id: l.id,
      nome: l.nome,
      telefone: l.telefone,
      motor: l.motor,
      canal: l.canal as Canal,
      etapa: l.etapa as EtapaLead,
      desde: l.etapa_desde,
      campanha: l.utm_campaign,
      osId: l.os_id,
      osNumero: os?.numero ?? null,
      valor: os && os.valor > 0 ? os.valor : null,
      motivoPerda: [(l.motivos_perda as unknown as { nome: string } | null)?.nome, l.perda_observacao]
        .filter(Boolean)
        .join(" · "),
    };
  });

  const i = ind as Indicadores | null;
  const r = i?.resumo;
  const podeEditar = ["owner", "admin", "atendente"].includes(ctx.papel);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Vendas</h1>
          <p className="text-sm text-muted-foreground">
            O funil anda sozinho conforme a OS: recepção, orçamento, envio e aprovação. Aprovados e perdidos ficam aqui por
            30 dias.
          </p>
        </div>
        <div className="flex gap-2">
          {["owner", "admin"].includes(ctx.papel) ? (
            <Button asChild variant="outline">
              <Link href="/configuracoes/vendas">Captação de leads</Link>
            </Button>
          ) : null}
          {podeEditar ? (
            <Button asChild>
              <Link href="/vendas/leads/novo">Novo lead</Link>
            </Button>
          ) : null}
        </div>
      </div>

      {r ? (
        <section aria-label="Indicadores do mês" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            ["Leads no mês", String(r.leads), ""],
            ["Motor recebido", String(r.com_motor), `${pct(r.com_motor, r.leads)} dos leads`],
            ["Orçamentos enviados", String(r.orcamentos), `${pct(r.orcamentos, r.leads)} dos leads`],
            ["Aprovados", String(r.aprovados), `${pct(r.aprovados, r.orcamentos)} dos orçamentos`],
            ["Valor aprovado", moeda(r.valor_aprovado), `${r.perdidos} perdido${r.perdidos === 1 ? "" : "s"}`],
          ].map(([titulo, valor, sub]) => (
            <Card key={titulo}>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-normal text-muted-foreground">{titulo}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold" data-testid={`ind-${titulo}`}>
                  {valor}
                </p>
                {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
              </CardContent>
            </Card>
          ))}
        </section>
      ) : null}

      <Funil cartoes={cartoes} motivos={motivos ?? []} podeEditar={podeEditar} />

      {i && (i.por_canal.length > 0 || i.perdas.length > 0) ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Conversão por canal no mês</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="py-1 font-medium">Canal</th>
                    <th className="py-1 text-right font-medium">Leads</th>
                    <th className="py-1 text-right font-medium">Orçamentos</th>
                    <th className="py-1 text-right font-medium">Aprovados</th>
                    <th className="py-1 text-right font-medium">Conversão</th>
                    <th className="py-1 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {i.por_canal.map((c) => (
                    <tr key={c.canal} className="border-t">
                      <td className="py-1.5">{CANAL_LABEL[c.canal] ?? c.canal}</td>
                      <td className="py-1.5 text-right">{c.leads}</td>
                      <td className="py-1.5 text-right">{c.orcamentos}</td>
                      <td className="py-1.5 text-right">{c.aprovados}</td>
                      <td className="py-1.5 text-right">{pct(c.aprovados, c.leads)}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{moeda(c.valor_aprovado)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {i.por_campanha.length ? (
                <>
                  <h3 className="mt-4 mb-1 text-sm font-medium">Campanhas (utm_campaign)</h3>
                  <ul className="grid gap-1 text-sm">
                    {i.por_campanha.map((c) => (
                      <li key={`${c.campanha}-${c.origem}`} className="flex justify-between gap-2">
                        <span>
                          {c.campanha}
                          {c.origem ? <span className="text-muted-foreground"> · {c.origem}</span> : null}
                        </span>
                        <span className="text-muted-foreground">
                          {c.leads} lead{c.leads === 1 ? "" : "s"}, {c.aprovados} aprovado{c.aprovados === 1 ? "" : "s"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Motivos de perda no mês</CardTitle>
            </CardHeader>
            <CardContent>
              {i.perdas.length ? (
                <ul className="grid gap-1 text-sm">
                  {i.perdas.map((p) => (
                    <li key={p.motivo} className="flex justify-between">
                      <span>{p.motivo}</span>
                      <span className="text-muted-foreground">{p.quantidade}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nenhuma perda no mês.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
