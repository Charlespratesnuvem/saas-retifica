import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { FormChave, FormResumo } from "./formularios";

export const metadata: Metadata = { title: "Configurar assistente" };

/** Dólares por milhão de tokens do modelo usado (tabela da Anthropic, dezembro de 2026). */
const PRECO = { entrada: 4, cache_gravado: 5, cache_lido: 0.2, saida: 20 };

type Consumo = Record<"perguntas_hoje" | "perguntas_mes" | keyof typeof PRECO, number>;

export default async function ConfigAssistentePage() {
  await requireEmpresa(PAPEIS_ASSISTENTE);
  const supabase = await createClient();
  const [{ data: config }, { data }] = await Promise.all([
    supabase.from("assistente_config").select("conectado, resumo_diario, resumo_hora, resumo_erro").maybeSingle(),
    supabase.rpc("assistente_consumo"),
  ]);
  const conectado = config?.conectado ?? false;
  const consumo = data as Consumo | null;
  const custo = consumo
    ? (Object.keys(PRECO) as (keyof typeof PRECO)[]).reduce((s, k) => s + (Number(consumo[k]) * PRECO[k]) / 1_000_000, 0)
    : 0;

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Configurar assistente</h1>
        <p className="text-sm text-muted-foreground">Resumo diário por e-mail e o assistente que responde perguntas e prepara ações.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Resumo diário por e-mail</CardTitle>
          <CardDescription>O dia anterior, o mês e o que está pendente. Vai para o e-mail do dono. Não usa inteligência artificial e não tem custo.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {config?.resumo_erro ? (
            <p role="status" className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
              {config.resumo_erro}
            </p>
          ) : null}
          <FormResumo ligado={config?.resumo_diario ?? false} hora={config?.resumo_hora ?? 7} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            Assistente
            <Badge variant={conectado ? "default" : "outline"} data-testid="assistente-situacao">
              {conectado ? "Conectado" : "Não conectado"}
            </Badge>
          </CardTitle>
          <CardDescription>
            Usa a Claude, da Anthropic, paga por uso na conta da empresa. Em{" "}
            <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer" className="underline">
              platform.claude.com
            </a>
            , coloque crédito, crie uma chave de API e cole aqui. Vale também definir lá um limite de gasto por mês.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Para responder, o sistema envia à Anthropic os dados que a pergunta exige, como nomes de clientes, valores e descrições. Os campos de CPF,
            CNPJ, telefone e e-mail não são enviados.
          </p>
          {consumo && Number(consumo.perguntas_mes) > 0 ? (
            <p className="text-sm" data-testid="consumo">
              Este mês: {consumo.perguntas_mes} {Number(consumo.perguntas_mes) === 1 ? "pergunta" : "perguntas"}, cerca de US${" "}
              {custo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (estimativa; o valor certo está na sua conta da Anthropic).
            </p>
          ) : null}
          <FormChave conectado={conectado} />
        </CardContent>
      </Card>
    </div>
  );
}
