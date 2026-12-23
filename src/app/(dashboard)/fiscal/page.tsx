import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import {
  diasAte,
  FINALIDADE_LABEL,
  PAPEIS_VER_FISCAL,
  podeCorrigirFiscal,
  STATUS_NOTA,
  STATUS_NOTA_COR,
  STATUS_NOTA_LABEL,
  type StatusNota,
} from "@/lib/notas";
import { dataBr, numeroOs } from "@/lib/os";
import { hojeSp, moeda } from "@/lib/vendas";
import { AbasFiscal } from "./abas";

export const metadata: Metadata = { title: "Fiscal" };

const POR_PAGINA = 30;
const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function FiscalPage(props: PageProps<"/fiscal">) {
  const ctx = await requireEmpresa(PAPEIS_VER_FISCAL);
  const sp = await props.searchParams;
  const situacao = (STATUS_NOTA as readonly string[]).includes(um(sp.situacao)) ? (um(sp.situacao) as StatusNota) : "";
  const pagina = Math.max(1, Number.parseInt(um(sp.pagina), 10) || 1);
  const supabase = await createClient();

  let consulta = supabase
    .from("notas_fiscais")
    .select("id, finalidade, status, ambiente, numero, valor_total, created_at, ordens_servico(numero), clientes(nome)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);
  if (situacao) consulta = consulta.eq("status", situacao);
  const [{ data: notas, count, error }, { data: cfg }] = await Promise.all([
    consulta,
    supabase.from("fiscal_config").select("ambiente, empresa_externa_id, certificado_valido_ate, conferido_em").eq("tenant_id", ctx.empresa.id).maybeSingle(),
  ]);

  const dias = cfg?.certificado_valido_ate ? diasAte(cfg.certificado_valido_ate) : null;
  const avisos = [
    !cfg?.empresa_externa_id ? "O serviço de emissão ainda não está conectado." : null,
    cfg?.empresa_externa_id && dias === null ? "O certificado digital ainda não foi enviado." : null,
    dias !== null && dias < 0 ? "O certificado digital venceu. Nenhuma nota pode ser emitida." : null,
    dias !== null && dias >= 0 && dias < 30 ? `O certificado digital vence em ${dias} dia(s).` : null,
    cfg?.ambiente === "homologacao" ? "Modo de teste: as notas não têm valor fiscal." : null,
  ].filter((a) => a !== null);
  const paginas = Math.ceil((count ?? 0) / POR_PAGINA);
  const endereco = (n: number) => `/fiscal?${new URLSearchParams({ ...(situacao ? { situacao } : {}), pagina: String(n) })}`;

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Fiscal</h1>
      <AbasFiscal atual="/fiscal" />

      {avisos.length ? (
        <div role="status" className="grid gap-1 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          {avisos.map((a) => (
            <p key={a}>{a}</p>
          ))}
          {podeCorrigirFiscal(ctx.papel) ? (
            <Link href="/configuracoes/fiscal" className="underline">
              Abrir configuração fiscal
            </Link>
          ) : null}
        </div>
      ) : null}

      <form className="flex flex-wrap items-center gap-3" role="search">
        <NativeSelect name="situacao" defaultValue={situacao} aria-label="Situação" className="w-48">
          <option value="">Todas as situações</option>
          {STATUS_NOTA.map((s) => (
            <option key={s} value={s}>
              {STATUS_NOTA_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>

      {error ? (
        <p className="text-sm text-destructive">Não foi possível carregar as notas.</p>
      ) : !notas?.length ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nenhuma nota aqui. As notas são geradas dentro da OS, quando ela fica pronta.
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm" aria-label="Notas emitidas">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Nota</th>
                <th className="px-3 py-2 font-medium">Cliente</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Criada em</th>
                <th className="px-3 py-2 text-right font-medium">Valor</th>
                <th className="px-3 py-2 font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {notas.map((n) => {
                const os = n.ordens_servico as unknown as { numero: number };
                const cliente = n.clientes as unknown as { nome: string };
                return (
                  <tr key={n.id} className="border-t hover:bg-muted/30">
                    <td className="px-3 py-2">
                      <Link href={`/fiscal/${n.id}`} className="font-medium hover:underline">
                        {FINALIDADE_LABEL[n.finalidade]}
                        {n.numero ? ` nº ${n.numero}` : ""}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {numeroOs(os.numero)}
                        {n.ambiente === "homologacao" ? " · teste, sem valor fiscal" : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2">{cliente.nome}</td>
                    <td className="hidden px-3 py-2 whitespace-nowrap sm:table-cell">{dataBr(n.created_at)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{moeda(n.valor_total)}</td>
                    <td className="px-3 py-2">
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_NOTA_COR[n.status as StatusNota])}>
                        {STATUS_NOTA_LABEL[n.status as StatusNota]}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {paginas > 1 ? (
        <nav aria-label="Páginas" className="flex items-center gap-3 text-sm">
          {pagina > 1 ? <Link href={endereco(pagina - 1)} className="underline">Anterior</Link> : null}
          <span>
            Página {pagina} de {paginas}
          </span>
          {pagina < paginas ? <Link href={endereco(pagina + 1)} className="underline">Próxima</Link> : null}
        </nav>
      ) : null}

      {podeCorrigirFiscal(ctx.papel) ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pacote do mês para o contador</CardTitle>
            <CardDescription>
              Todos os XMLs do mês em um arquivo .zip, separados por situação, com uma planilha de resumo.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action="/fiscal/xmls" method="get" className="flex flex-wrap items-center gap-3" aria-label="Baixar XMLs do mês">
              <Input type="month" name="mes" defaultValue={hojeSp().slice(0, 7)} aria-label="Mês" required className="w-44" />
              <Button type="submit" variant="outline">
                Baixar XMLs
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
