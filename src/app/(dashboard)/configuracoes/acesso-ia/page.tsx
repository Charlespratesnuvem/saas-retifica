import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireEmpresa } from "@/lib/auth";
import { leituraConfigurada } from "@/lib/mcp/leitura";
import { urlDoRecurso } from "@/lib/mcp/oauth";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { createClient } from "@/lib/supabase/server";
import { Desconectar, Endereco } from "./acoes";

export const metadata: Metadata = { title: "Acesso da IA" };

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

const EXEMPLOS = ["Tive lucro ou prejuízo neste mês? Onde gastei mais?", "Quais OS estão atrasadas e onde está o gargalo da produção?", "Quais clientes mais compram e quais sumiram?"];

export default async function AcessoIaPage() {
  await requireEmpresa(PAPEIS_ASSISTENTE);
  const supabase = await createClient();
  const [{ data: conexoes, error }, { data: equipe }] = await Promise.all([
    supabase
      .from("ia_conexoes")
      .select("id, aplicativo, user_id, created_at, ia_consultas(created_at)")
      .is("revogada_em", null)
      .order("created_at", { ascending: false })
      .order("created_at", { referencedTable: "ia_consultas", ascending: false })
      .limit(1, { referencedTable: "ia_consultas" }),
    supabase.rpc("nomes_equipe"),
  ]);
  if (error) console.error("[acesso-ia]", error);
  const nomes = new Map(((equipe ?? []) as { user_id: string; nome: string }[]).map((n) => [n.user_id, n.nome]));

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Acesso da IA</h1>
        <p className="text-sm text-muted-foreground">
          Pergunte sobre a empresa no Claude ou no ChatGPT, com os números do sistema na hora. A IA só lê, não altera nada.
        </p>
      </div>

      {leituraConfigurada() ? null : (
        <p role="status" className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          O acesso ainda não foi ativado neste servidor.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Conectar</CardTitle>
          <CardDescription>Faça uma vez, de preferência no computador. Depois funciona também no celular.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <Endereco url={urlDoRecurso()} />
          <ol className="grid list-decimal gap-1 pl-5">
            <li>
              No Claude, abra a página de{" "}
              <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" className="underline">
                conectores
              </a>{" "}
              e escolha adicionar um conector personalizado.
            </li>
            <li>Dê o nome Retífica, cole o endereço acima e toque em conectar.</li>
            <li>Na tela que abrir, confira a empresa e toque em Autorizar.</li>
          </ol>
          <div>
            <p className="font-medium">Exemplos do que perguntar</p>
            <ul className="list-disc pl-5 text-muted-foreground">
              {EXEMPLOS.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
          <p className="text-muted-foreground">
            O que a IA consultar passa pelo serviço dela. Nomes de clientes, valores e descrições são enviados; CPF, CNPJ, telefone e e-mail, não.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Conexões ativas</CardTitle>
        </CardHeader>
        <CardContent>
          {error ? <p className="text-sm text-destructive">Não foi possível carregar as conexões. Atualize a página.</p> : null}
          {conexoes?.length ? (
            <ul className="divide-y" data-testid="conexoes">
              {conexoes.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium">{c.aplicativo}</p>
                    <p className="text-muted-foreground">
                      Autorizada por {nomes.get(c.user_id) ?? "ex-usuário"} em {quando(c.created_at)}.{" "}
                      {c.ia_consultas[0] ? `Última consulta em ${quando(c.ia_consultas[0].created_at)}.` : "Nenhuma consulta ainda."}
                    </p>
                  </div>
                  <Desconectar id={c.id} />
                </li>
              ))}
            </ul>
          ) : error ? null : (
            <p className="text-sm text-muted-foreground">Nenhuma IA conectada.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
