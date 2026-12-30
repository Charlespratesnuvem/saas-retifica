import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ETAPA_LABEL, type Etapa } from "@/lib/os";

export const metadata: Metadata = { title: "Tempos por operador" };

type Linha = {
  operador_id: string | null;
  operador: string;
  etapa: Etapa;
  passagens: number;
  retrabalhos: number;
  total_min: number;
  media_min: number;
};

const dataIso = (d: Date) => d.toISOString().slice(0, 10);
const valida = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

function horas(min: number) {
  const m = Math.round(Number(min));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export default async function RelatorioTemposPage(props: PageProps<"/producao/relatorio">) {
  await requireEmpresa();
  const sp = await props.searchParams;
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const hoje = new Date();
  const fim = valida(um(sp.fim)) ?? dataIso(hoje);
  const inicio = valida(um(sp.inicio)) ?? dataIso(new Date(hoje.getTime() - 29 * 86_400_000));

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("relatorio_tempos", { p_inicio: inicio, p_fim: fim });
  const linhas = (data ?? []) as Linha[];

  const porOperador = new Map<string, Linha[]>();
  for (const l of linhas) {
    const k = l.operador_id ?? "sem";
    porOperador.set(k, [...(porOperador.get(k) ?? []), l]);
  }

  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/producao" className="text-sm text-muted-foreground hover:underline">
          ← Quadro de produção
        </Link>
        <h1 className="text-2xl font-semibold">Tempos por operador e etapa</h1>
        <p className="text-sm text-muted-foreground">Etapas encerradas no período. Voltas de etapa contam como retrabalho.</p>
      </div>

      <form className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          De
          <Input type="date" name="inicio" defaultValue={inicio} className="w-44" />
        </label>
        <label className="grid gap-1 text-sm">
          Até
          <Input type="date" name="fim" defaultValue={fim} className="w-44" />
        </label>
        <Button type="submit" variant="secondary">
          Atualizar
        </Button>
      </form>

      {error ? (
        <p className="text-sm text-destructive">Não foi possível gerar o relatório.</p>
      ) : linhas.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nenhuma etapa encerrada no período.
          </CardContent>
        </Card>
      ) : (
        [...porOperador.values()].map((grupo) => {
          const total = grupo.reduce((s, l) => s + Number(l.total_min), 0);
          return (
            <Card key={grupo[0].operador_id ?? "sem"}>
              <CardContent className="grid gap-3 pt-6">
                <div className="flex items-center justify-between">
                  <h2 className="font-medium">{grupo[0].operador}</h2>
                  <span className="text-sm text-muted-foreground">{horas(total)} no total</span>
                </div>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left">
                      <tr>
                        <th className="px-3 py-2 font-medium">Etapa</th>
                        <th className="px-3 py-2 text-right font-medium">Passagens</th>
                        <th className="px-3 py-2 text-right font-medium">Retrabalhos</th>
                        <th className="px-3 py-2 text-right font-medium">Tempo total</th>
                        <th className="px-3 py-2 text-right font-medium">Média</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grupo.map((l) => (
                        <tr key={l.etapa} className="border-t">
                          <td className="px-3 py-2">{ETAPA_LABEL[l.etapa]}</td>
                          <td className="px-3 py-2 text-right">{l.passagens}</td>
                          <td className="px-3 py-2 text-right">{l.retrabalhos}</td>
                          <td className="px-3 py-2 text-right">{horas(l.total_min)}</td>
                          <td className="px-3 py-2 text-right">{horas(l.media_min)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
