import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { diasAte, PAPEIS_CORRIGIR, percentual, podeConectarFiscal, podeConfigurarFiscal, podeEmitir } from "@/lib/notas";
import { dataBr } from "@/lib/os";
import { moeda } from "@/lib/vendas";
import {
  AcoesConexao,
  Ambiente,
  Certificado,
  Conectar,
  Conferido,
  DadosFiscais,
  EmissaoAutomatica,
  Grupos,
  Inutilizar,
  NumeracaoNfe,
  Receitas,
  type Grupo,
  type MesReceita,
} from "./fiscal-client";

export const metadata: Metadata = { title: "Configuração fiscal" };

type Aliquota = {
  efetiva: number | null;
  meses_faltando: number;
  manual: boolean;
  acima_do_limite?: boolean;
  rbt12?: number;
  faixa?: number;
  cbs?: number;
  ibs?: number;
};

const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const numero = (v: unknown, casas = 2) =>
  v === null || v === undefined ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: casas });

function rotuloMes(mes: string) {
  const [a, m] = mes.split("-");
  return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(m) - 1]}/${a}`;
}

function textoAliquota(a: Aliquota) {
  if (a.acima_do_limite) return "Receita acima de R$ 4,8 milhões. Fale com o contador.";
  if (a.efetiva === null) return `Faltam ${a.meses_faltando} mês(es) de receita.`;
  const base = `${percentual(a.efetiva)} efetiva, ${a.faixa}ª faixa`;
  const reforma = a.cbs ? `, com CBS ${percentual(a.cbs)} e IBS ${percentual(a.ibs)}` : "";
  return `${base}${reforma}${a.manual ? " (digitada pelo contador)" : ""}`;
}

export default async function ConfigFiscalPage() {
  const ctx = await requireEmpresa(PAPEIS_CORRIGIR);
  const supabase = await createClient();
  const [{ data: c }, { data: grupos }, { data: simples }] = await Promise.all([
    supabase.from("fiscal_config").select("*").eq("tenant_id", ctx.empresa.id).maybeSingle(),
    supabase.from("grupos_fiscais").select("*").eq("ativo", true).order("padrao", { ascending: false }).order("nome"),
    supabase.rpc("fiscal_resumo_simples"),
  ]);
  if (!c) return <p className="text-sm text-destructive">Não foi possível carregar a configuração fiscal.</p>;

  const configura = podeConfigurarFiscal(ctx.papel);
  const conecta = podeConectarFiscal(ctx.papel);
  const conectado = !!c.empresa_externa_id;
  const producao = c.ambiente === "producao";
  const dias = c.certificado_valido_ate ? diasAte(c.certificado_valido_ate) : null;
  const resumo = simples as {
    servicos: Aliquota;
    pecas: Aliquota;
    meses: { mes: string; informada: number | null; emitida: number | null }[];
  } | null;
  const meses: MesReceita[] = (resumo?.meses ?? []).map((m) => ({
    mes: m.mes,
    rotulo: rotuloMes(m.mes),
    valor: numero(m.informada),
    emitida: m.emitida ? moeda(m.emitida) : null,
  }));

  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Configuração fiscal</h1>
        <p className="text-sm text-muted-foreground">
          O contador pode corrigir tudo nesta página, menos a conta do serviço e o certificado. Para dar acesso, convide-o em{" "}
          <Link href="/configuracoes/usuarios" className="underline">
            Usuários
          </Link>{" "}
          com o papel Contador.
        </p>
      </div>

      <Card data-testid="situacao-fiscal">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            Situação <Badge variant={producao ? "default" : "outline"}>{producao ? "Produção" : "Modo de teste (homologação)"}</Badge>
          </CardTitle>
          <CardDescription>
            {producao ? "As notas emitidas têm valor fiscal." : "As notas saem no ambiente de teste do governo, sem valor fiscal."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <ul className="grid gap-1">
            <li>Serviço de emissão: {conectado ? "Focus NFe conectada" : "não conectado"}</li>
            <li className={dias !== null && dias < 30 ? "font-medium text-destructive" : undefined}>
              Certificado digital:{" "}
              {dias === null
                ? "não enviado"
                : dias < 0
                  ? `venceu em ${dataBr(c.certificado_valido_ate)}`
                  : `vale até ${dataBr(c.certificado_valido_ate)}${dias < 30 ? ` (faltam ${dias} dias)` : ""}`}
            </li>
            <li>
              Dados fiscais: {c.conferido_em ? `conferidos em ${dataBr(c.conferido_em, true)}` : "ainda não conferidos pelo contador"}
            </li>
            <li>
              Emissão automática:{" "}
              {c.emissao_automatica
                ? "ligada. A nota sai sozinha quando a OS pronta é paga, ou na entrega se ainda não foi paga"
                : "desligada. As notas saem só pelo botão Faturar OS"}
            </li>
            {conectado ? (
              <li>
                Última conferência automática: {c.sincronizado_em ? dataBr(c.sincronizado_em, true) : "ainda não rodou"}
                {c.sincronizacao_erro ? <span className="text-destructive"> · {c.sincronizacao_erro}</span> : null}
              </li>
            ) : null}
          </ul>
          <div className="flex flex-wrap gap-2">
            {configura && !c.conferido_em ? <Conferido /> : null}
            {configura ? <EmissaoAutomatica ligada={c.emissao_automatica} /> : null}
            {conecta ? <Ambiente producao={producao} /> : null}
          </div>
          {conectado && configura ? <AcoesConexao /> : null}
        </CardContent>
      </Card>

      {conecta ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Serviço de emissão</CardTitle>
              <CardDescription>
                A Focus NFe faz a ligação com a SEFAZ e a prefeitura. Crie a conta em focusnfe.com.br e copie o token principal de produção.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Conectar conectado={conectado} />
            </CardContent>
          </Card>
          {conectado ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Certificado digital A1</CardTitle>
                <CardDescription>
                  O arquivo e a senha vão direto para o serviço de emissão e não ficam guardados neste sistema.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Certificado />
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dados fiscais da empresa</CardTitle>
          <CardDescription>Qualquer mudança aqui pede uma nova conferência do contador.</CardDescription>
        </CardHeader>
        <CardContent>
          <DadosFiscais
            podeEditar={configura}
            v={{
              ie: txt(c.ie),
              im: txt(c.im),
              cnae: txt(c.cnae),
              regime_tributario: txt(c.regime_tributario),
              aliquota_servicos_manual: numero(c.aliquota_servicos_manual, 4),
              aliquota_pecas_manual: numero(c.aliquota_pecas_manual, 4),
              ibs_cbs_desde: txt(c.ibs_cbs_desde),
              serie_nfse: txt(c.serie_nfse),
              proximo_numero_nfse: txt(c.proximo_numero_nfse),
              observacao_nfse: txt(c.observacao_nfse),
              observacao_nfe: txt(c.observacao_nfe),
            }}
          />
        </CardContent>
      </Card>

      {resumo ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Simples Nacional</CardTitle>
            <CardDescription>
              A receita dos últimos 12 meses define a alíquota. Mês sem valor digitado usa a soma das notas emitidas pelo sistema.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid gap-1 text-sm" data-testid="aliquotas">
              <div>
                <dt className="inline font-medium">Serviços (Anexo III): </dt>
                <dd className="inline">{textoAliquota(resumo.servicos)}</dd>
              </div>
              <div>
                <dt className="inline font-medium">Peças (Anexo I): </dt>
                <dd className="inline">{textoAliquota(resumo.pecas)}</dd>
              </div>
            </dl>
            <Receitas meses={meses} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Grupos fiscais</CardTitle>
          <CardDescription>
            A tributação de peças e serviços. O grupo padrão vale para quem não tem grupo escolhido no cadastro.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Grupos grupos={(grupos ?? []) as Grupo[]} podeEditar={configura} />
        </CardContent>
      </Card>

      {conectado ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Numeração da NF-e</CardTitle>
            <CardDescription>
              Se a empresa já emite NF-e por outro sistema, informe o próximo número antes de ligar a produção.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {configura ? <NumeracaoNfe /> : null}
            {podeEmitir(ctx.papel) ? (
              <details>
                <summary className="cursor-pointer text-sm font-medium">Inutilizar números pulados</summary>
                <div className="mt-3">
                  <Inutilizar ambiente={c.ambiente} />
                </div>
              </details>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
