import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  dataBr,
  ETAPA_LABEL,
  numeroOs,
  STATUS_OS_COR,
  STATUS_OS_LABEL,
  type Etapa,
  type StatusOs,
} from "@/lib/os";
import { podeEmitir, podeVerFiscal } from "@/lib/notas";
import { formatarDocumento, formatarPlaca, type TipoCliente } from "@/lib/validation/clientes";
import { podeMexer, podeVerFinanceiro, podeVerPagar } from "@/lib/financeiro";
import { uuidSchema } from "@/lib/validation/schemas";
import { publicEnv } from "@/lib/env";
import { lerQuadroConfig } from "@/lib/quadro-config";
import { RESULTADO_CONTATO_LABEL, type CobrancaSemAutorizacao, type ResultadoContato } from "@/lib/quadro";
import { ETAPA_LEAD_LABEL, hojeSp, moeda, type EtapaLead, type Orcamento as OrcamentoJson } from "@/lib/vendas";
import { LANCAMENTO_LABEL, type TipoLancamento } from "@/lib/operador";
import { BotaoAcao } from "@/components/form-acao";
import { conferirLancamento } from "../../producao/actions";
import { ContatoForm } from "../../producao/contato-form";
import { AcoesOs } from "./acoes-os";
import { EncerrarNaoAutorizada } from "./autorizacao";
import { ProducaoOs } from "./producao-os";
import { PortalLink } from "./portal-link";
import { ChecklistRecepcao, type ItemChecklist } from "./checklist";
import { DadosOsForm } from "./dados-form";
import { EnviarFoto, FotoCard, type Foto } from "./fotos";
import { Orcamento, type LinhaItem, type PecaCatalogo, type ServicoCatalogo } from "./orcamento";
import { FinanceiroOs } from "./financeiro-os";
import { ResultadoOs } from "./resultado-os";
import { NotasOs } from "./notas-os";
import { SituacaoOrcamento } from "./situacao-orcamento";

export const metadata: Metadata = { title: "Ordem de Serviço" };

const PAPEIS_OS = ["owner", "admin", "atendente", "tecnico"];

export default async function OsPage(props: PageProps<"/os/[id]">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa();
  const supabase = await createClient();

  const { data: os } = await supabase
    .from("ordens_servico")
    .select(
      `id, numero, numero_externo, entrada, tipo, status, etapa_atual, relato_cliente, km_motor, fotos_minimas, data_entrada,
       previsao_entrega, data_entrega, motivo_cancelamento, public_token, aguardando_pecas_nota, contato_proximo_em,
       nao_autorizada_em, nao_autorizada_motivo, nao_autorizada_dispensa, orcamento_recusado,
       orcamento_desconto, orcamento_prazo_dias, orcamento_validade, orcamento_condicoes, orcamento_token,
       orcamento_enviado_em, orcamento_aprovado_em, orcamento_aprovacao, orcamento_recusado_em, orcamento_recusa_motivo,
       clientes(id, nome, cpf_cnpj, whatsapp, telefone, email, tipo),
       motores(id, descricao, numero_motor, placa, modelo_motor_id, modelos_motor(fabricante, modelo))`,
    )
    .eq("id", id)
    .maybeSingle();
  if (!os) notFound();

  const [
    { data: itens },
    { data: fotosDb },
    { data: historico },
    { data: analise },
    { data: etapas },
    { data: equipe },
    { data: itensOrc },
    { data: servicosCat },
    { data: lead },
    { data: pecasCat },
    { data: compativeis },
    { data: contatos },
    { data: semAutorizacaoDb },
    { data: aConferir },
    quadro,
  ] = await Promise.all([
    supabase
      .from("os_checklist_itens")
      .select("id, item, recebido, estado, observacao")
      .eq("os_id", id)
      .order("ordem"),
    supabase
      .from("os_fotos")
      .select("id, etapa, storage_path, legenda, visivel_portal, created_at")
      .eq("os_id", id)
      .order("created_at"),
    supabase
      .from("os_historico")
      .select("id, de, para, observacao, created_at")
      .eq("os_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("analises_dimensionais").select("id, status, concluida_em").eq("os_id", id).maybeSingle(),
    supabase
      .from("os_etapas")
      .select("id, etapa, operador_id, iniciada_em, finalizada_em, duracao_min, retrabalho, observacao")
      .eq("os_id", id)
      .order("iniciada_em"),
    supabase.rpc("nomes_equipe"),
    supabase
      .from("os_itens")
      .select("id, tipo, descricao, quantidade, unidade, valor_unitario, valor_total, origem_peca, peca_id, estoque_situacao")
      .eq("os_id", id)
      .order("ordem"),
    supabase
      .from("servicos")
      .select("id, descricao, unidade, preco, preco_oficina, preco_frotista")
      .eq("ativo", true)
      .order("descricao"),
    supabase.from("leads").select("id, etapa").eq("os_id", id).maybeSingle(),
    supabase
      .from("pecas_estoque")
      .select("id, codigo, descricao, unidade, preco_venda, preco_oficina, preco_frotista, disponivel")
      .eq("ativo", true)
      .order("descricao")
      .limit(3000),
    supabase.from("pecas_aplicacoes").select("peca_id, modelo_motor_id"),
    supabase
      .from("os_contatos")
      .select("id, resultado, observacao, retornar_em, user_id, created_at")
      .eq("os_id", id)
      .order("created_at", { ascending: false }),
    supabase.rpc("sem_autorizacao_da_os", { p_os_id: id }),
    supabase
      .from("os_lancamentos")
      .select("id, tipo, etapa, user_id, feito_em, medida, nota, motivo")
      .eq("os_id", id)
      .eq("situacao", "conferir")
      .order("feito_em"),
    lerQuadroConfig(),
  ]);
  const nomes = new Map(((equipe ?? []) as { user_id: string; nome: string }[]).map((e) => [e.user_id, e.nome]));

  const caminhos = (fotosDb ?? []).map((f) => f.storage_path);
  const { data: assinadas } = caminhos.length
    ? await supabase.storage.from("os-fotos").createSignedUrls(caminhos, 3600)
    : { data: [] };
  const urlPorCaminho = new Map((assinadas ?? []).map((a) => [a.path, a.signedUrl]));
  const fotos: Foto[] = (fotosDb ?? []).map((f) => ({
    id: f.id,
    etapa: f.etapa,
    legenda: f.legenda,
    visivel_portal: f.visivel_portal,
    url: urlPorCaminho.get(f.storage_path) ?? null,
  }));

  const status = os.status as StatusOs;
  const cliente = os.clientes as unknown as {
    id: string;
    nome: string;
    cpf_cnpj: string;
    whatsapp: string | null;
    telefone: string | null;
    tipo: TipoCliente;
    email: string | null;
  };
  const motor = os.motores as unknown as {
    id: string;
    descricao: string | null;
    numero_motor: string | null;
    placa: string | null;
    modelo_motor_id: string | null;
    modelos_motor: { fabricante: string; modelo: string } | null;
  };
  const idsCompativeis = new Set(
    (compativeis ?? []).filter((c) => c.modelo_motor_id === motor.modelo_motor_id).map((c) => c.peca_id),
  );
  const pecas: PecaCatalogo[] = (pecasCat ?? []).map((p) => ({
    id: p.id,
    codigo: p.codigo,
    descricao: p.descricao,
    unidade: p.unidade,
    preco: p.preco_venda === null ? null : Number(p.preco_venda),
    preco_oficina: p.preco_oficina === null ? null : Number(p.preco_oficina),
    preco_frotista: p.preco_frotista === null ? null : Number(p.preco_frotista),
    disponivel: Number(p.disponivel),
    compativel: idsCompativeis.has(p.id),
  }));
  const nomeMotor = motor.modelos_motor
    ? `${motor.modelos_motor.fabricante} ${motor.modelos_motor.modelo}`
    : (motor.descricao ?? "Motor");

  const semAutorizacao = (semAutorizacaoDb as CobrancaSemAutorizacao | null) ?? { itens: [], total: 0 };
  const balcao = ["owner", "admin", "atendente"].includes(ctx.papel);
  const operador = ctx.papel !== null && PAPEIS_OS.includes(ctx.papel);
  const aberta = status !== "entregue" && status !== "cancelada";
  const naRecepcao = status === "recebida";
  const orcamentoEditavel = status === "recebida" || status === "em_analise";
  const fotosRecepcao = fotos.filter((f) => f.etapa === "recepcao");
  const outrasFotos = fotos.filter((f) => f.etapa !== "recepcao");
  const pendentes = (itens ?? []).filter((i) => i.recebido === null).length;
  const etapaFotos = (os.etapa_atual as Etapa | null) ?? "recepcao";

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/os" className="text-sm text-muted-foreground hover:underline">
            ← Ordens de Serviço
          </Link>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold">
            {numeroOs(os.numero)}
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_OS_COR[status])}>
              {STATUS_OS_LABEL[status]}
            </span>
            {os.tipo === "garantia" ? (
              <span className="rounded-full border px-2.5 py-0.5 text-xs font-semibold">Garantia</span>
            ) : null}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Entrada em {dataBr(os.data_entrada, true)}
            {os.previsao_entrega ? ` · previsão ${dataBr(os.previsao_entrega)}` : ""}
            {os.numero_externo ? ` · Master Key ${os.numero_externo}` : ""}
            {os.data_entrega ? ` · entregue em ${dataBr(os.data_entrega, true)}` : ""}
          </p>
        </div>
        {operador ? (
          <AcoesOs
            osId={os.id}
            status={status}
            entrada={os.entrada}
            podeAprovarCancelarEntregar={ctx.papel !== "tecnico"}
            recepcaoPronta={fotosRecepcao.length >= os.fotos_minimas && pendentes === 0}
            analiseConcluida={os.tipo === "garantia" || analise?.status === "concluida"}
            temOrcamento={os.tipo === "garantia" || (itensOrc ?? []).length > 0}
          />
        ) : null}
      </div>

      {status === "cancelada" && os.motivo_cancelamento ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          Cancelada: {os.motivo_cancelamento}
        </p>
      ) : null}

      {os.nao_autorizada_em ? (
        <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm" data-testid="nao-autorizada">
          Cliente não autorizou o serviço ({os.nao_autorizada_motivo}). O orçamento era de{" "}
          {moeda((os.orcamento_recusado as OrcamentoJson | null)?.total)}.{" "}
          {os.nao_autorizada_dispensa
            ? `Cobrança dispensada: ${os.nao_autorizada_dispensa}.`
            : "A cobrança é só da lavação e da análise."}
        </p>
      ) : null}

      {operador && (status === "aprovada" || status === "em_execucao") ? (
        <ProducaoOs osId={os.id} falta={os.aguardando_pecas_nota} podeDevolver={os.entrada === "autorizada"} />
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cliente</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            <Link href={`/clientes/${cliente.id}`} className="font-medium hover:underline">
              {cliente.nome}
            </Link>
            <span className="text-muted-foreground">{formatarDocumento(cliente.cpf_cnpj)}</span>
            <span className="text-muted-foreground">{cliente.whatsapp || cliente.telefone || "Sem telefone"}</span>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Motor</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            <span className="font-medium">{nomeMotor}</span>
            <span className="text-muted-foreground">
              {[
                motor.numero_motor && `Nº ${motor.numero_motor}`,
                motor.placa && `Placa ${formatarPlaca(motor.placa)}`,
                os.km_motor !== null && `${os.km_motor.toLocaleString("pt-BR")} km na entrada`,
              ]
                .filter(Boolean)
                .join(" · ") || "Sem identificação adicional"}
            </span>
            {os.etapa_atual ? (
              <span>Etapa atual: {ETAPA_LABEL[os.etapa_atual as Etapa]}</span>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {status !== "cancelada" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Acompanhamento do cliente</CardTitle>
            <CardDescription>
              Link público, sem login, com a etapa atual e as fotos marcadas como &quot;Mostrar ao cliente&quot;.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PortalLink
              url={`${publicEnv().NEXT_PUBLIC_APP_URL}/p/os/${os.public_token}`}
              whatsapp={cliente.whatsapp}
              numero={numeroOs(os.numero)}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Relato e previsão</CardTitle>
        </CardHeader>
        <CardContent>
          <DadosOsForm
            osId={os.id}
            podeEditar={operador && aberta}
            valores={{
              relato_cliente: os.relato_cliente ?? "",
              previsao_entrega: os.previsao_entrega ?? "",
              numero_externo: os.numero_externo ?? "",
            }}
            usaNumeroExterno={quadro.usa_numero_externo}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recepção</CardTitle>
          <CardDescription>
            {naRecepcao
              ? `Confira o que veio com o motor e tire pelo menos ${os.fotos_minimas} fotos. Itens listados aqui são do cliente e não entram em estoque nem em nota.`
              : "Conferência encerrada. Itens listados aqui são do cliente e não entram em estoque nem em nota."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {itens?.length ? (
            <ChecklistRecepcao
              osId={os.id}
              itens={itens as ItemChecklist[]}
              podeEditar={operador && naRecepcao}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Esta OS não tem checklist.</p>
          )}

          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">
                Fotos da recepção{" "}
                <span
                  className={cn(
                    "font-normal",
                    fotosRecepcao.length < os.fotos_minimas ? "text-destructive" : "text-muted-foreground",
                  )}
                  data-testid="contador-fotos"
                >
                  ({fotosRecepcao.length} de {os.fotos_minimas} obrigatórias)
                </span>
              </h3>
              {operador && naRecepcao ? <EnviarFoto osId={os.id} etapa="recepcao" /> : null}
            </div>
            <GradeFotos
              fotos={fotosRecepcao}
              osId={os.id}
              podeEditar={operador && aberta}
              podeRemover={operador && naRecepcao}
            />
          </div>
        </CardContent>
      </Card>

      {!naRecepcao && status !== "cancelada" ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div className="grid gap-1.5">
              <CardTitle className="text-base">Análise Dimensional e Diagnóstico</CardTitle>
              <CardDescription>
                {analise?.status === "concluida"
                  ? `Concluída em ${dataBr(analise.concluida_em, true)}.`
                  : analise
                    ? "Em andamento."
                    : status === "em_analise"
                      ? "Ainda não iniciada. É obrigatória para enviar a OS para aprovação."
                      : "Não realizada."}
              </CardDescription>
            </div>
            <div className="flex gap-2">
              {analise?.status === "concluida" ? (
                <Button asChild variant="outline" size="sm">
                  <a href={`/os/${os.id}/analise/pdf`} target="_blank" rel="noreferrer">
                    Baixar PDF
                  </a>
                </Button>
              ) : null}
              {analise || status === "em_analise" ? (
                <Button asChild size="sm" variant={analise?.status === "concluida" ? "ghost" : "default"}>
                  <Link href={`/os/${os.id}/analise`}>{analise ? "Abrir análise" : "Fazer análise"}</Link>
                </Button>
              ) : null}
            </div>
          </CardHeader>
        </Card>
      ) : null}

      {status !== "cancelada" || (itensOrc ?? []).length ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0">
            <div className="grid gap-1.5">
              <CardTitle className="text-base">Orçamento</CardTitle>
              <CardDescription>
                {orcamentoEditavel
                  ? "Serviços e peças que vão para o cliente aprovar. Preço sugerido pela tabela do perfil do cliente."
                  : os.entrada === "autorizada" || os.nao_autorizada_em
                    ? "Travado."
                    : "Travado. Para revisar, volte a OS para análise."}
              </CardDescription>
            </div>
            {lead ? (
              <Link href={`/vendas/leads/${lead.id}`} className="text-sm text-muted-foreground hover:underline">
                Funil: {ETAPA_LEAD_LABEL[lead.etapa as EtapaLead]}
              </Link>
            ) : null}
          </CardHeader>
          <CardContent className="grid gap-5">
            <SituacaoOrcamento
              status={status}
              numero={numeroOs(os.numero)}
              whatsapp={cliente.whatsapp}
              url={os.orcamento_token ? `${publicEnv().NEXT_PUBLIC_APP_URL}/p/orcamento/${os.orcamento_token}` : null}
              enviadoEm={os.orcamento_enviado_em}
              aprovadoEm={os.orcamento_aprovado_em}
              aprovacao={os.orcamento_aprovacao as { canal: string; nome?: string; ip?: string; na_entrada?: boolean } | null}
              recusadoEm={os.orcamento_recusado_em}
              recusaMotivo={os.orcamento_recusa_motivo}
            />
            {os.tipo === "normal" && os.entrada === "completa" && ["recebida", "em_analise", "aguardando_aprovacao"].includes(status) && semAutorizacao.total > 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="sem-autorizacao">
                Avise o cliente: mesmo sem autorizar o serviço, ele paga {moeda(semAutorizacao.total)} (
                {semAutorizacao.itens.map((i) => i.descricao).join(" e ")}).
              </p>
            ) : null}
            {status === "aguardando_aprovacao" && balcao ? (
              <section id="autorizacao" aria-label="Resposta do cliente" className="grid scroll-mt-20 gap-4 rounded-md border p-4">
                <h3 className="text-sm font-medium">
                  Resposta do cliente
                  {os.contato_proximo_em && !os.orcamento_recusado_em ? (
                    <span className="font-normal text-muted-foreground"> · próxima ligação em {dataBr(os.contato_proximo_em)}</span>
                  ) : null}
                </h3>
                <ContatoForm osId={os.id} numero={numeroOs(os.numero)} amanha={hojeSp(1)} recusado={os.orcamento_recusado_em !== null} />
                {os.tipo === "normal" ? (
                  <EncerrarNaoAutorizada
                    key={os.orcamento_recusado_em ?? "aberto"}
                    osId={os.id}
                    sugestao={semAutorizacao}
                    motivoInicial={os.orcamento_recusado_em ? (os.orcamento_recusa_motivo ?? "") : ""}
                  />
                ) : null}
              </section>
            ) : null}
            {contatos?.length ? (
              <ul className="grid gap-1 text-sm" aria-label="Ligações">
                {contatos.map((k) => (
                  <li key={k.id}>
                    <span className="text-muted-foreground">{dataBr(k.created_at, true)}</span>{" "}
                    {RESULTADO_CONTATO_LABEL[k.resultado as ResultadoContato]}
                    {k.retornar_em ? ` (${dataBr(k.retornar_em)})` : ""}
                    {k.observacao ? `: ${k.observacao}` : ""}
                    {k.user_id ? <span className="text-muted-foreground"> · {nomes.get(k.user_id) ?? "equipe"}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            <Orcamento
              osId={os.id}
              itens={(itensOrc ?? []).map((i) => ({
                ...i,
                quantidade: Number(i.quantidade),
                valor_unitario: Number(i.valor_unitario),
                valor_total: Number(i.valor_total),
              })) as LinhaItem[]}
              servicos={(servicosCat ?? []).map((s) => ({
                ...s,
                preco: s.preco === null ? null : Number(s.preco),
                preco_oficina: s.preco_oficina === null ? null : Number(s.preco_oficina),
                preco_frotista: s.preco_frotista === null ? null : Number(s.preco_frotista),
              })) as ServicoCatalogo[]}
              pecas={pecas}
              tipoCliente={cliente.tipo}
              dados={{
                desconto: Number(os.orcamento_desconto ?? 0),
                prazo_dias: os.orcamento_prazo_dias,
                validade: os.orcamento_validade,
                condicoes: os.orcamento_condicoes,
              }}
              podeEditar={operador && orcamentoEditavel}
            />
          </CardContent>
        </Card>
      ) : null}

      {os.tipo === "normal" && podeVerFinanceiro(ctx.papel) && ["aprovada", "em_execucao", "pronta", "entregue"].includes(status) ? (
        <FinanceiroOs osId={os.id} podeGerar={podeMexer(ctx.papel, "receber")} />
      ) : null}

      {podeVerFiscal(ctx.papel) && status !== "cancelada" ? (
        <section id="faturar" className="scroll-mt-20">
        <NotasOs
          osId={os.id}
          podeGerar={podeEmitir(ctx.papel)}
          faturavel={os.tipo === "normal" && ["pronta", "entregue"].includes(status)}
          emailCliente={cliente.email}
        />
        </section>
      ) : null}

      {podeVerPagar(ctx.papel) && status !== "cancelada" ? (
        <ResultadoOs osId={os.id} podeLancar={podeMexer(ctx.papel, "pagar")} />
      ) : null}

      {!naRecepcao ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Fotos do processo</CardTitle>
            <CardDescription>
              Marque &quot;Mostrar ao cliente&quot; nas fotos que podem aparecer no acompanhamento online.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {operador && aberta ? (
              <div>
                <EnviarFoto osId={os.id} etapa={etapaFotos} />
              </div>
            ) : null}
            {outrasFotos.length ? (
              <GradeFotos fotos={outrasFotos} osId={os.id} podeEditar={operador && aberta} podeRemover={operador && aberta} />
            ) : (
              <p className="text-sm text-muted-foreground">Nenhuma foto do processo ainda.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {aConferir?.length ? (
        <Card id="conferir" className="border-red-500">
          <CardHeader>
            <CardTitle className="text-base">Conferir lançamentos do operador</CardTitle>
            <p className="text-sm text-muted-foreground">
              O operador lançou no app, mas a OS já tinha mudado. Nada foi alterado: acerte pelo quadro, se precisar, e marque como conferido.
            </p>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-3 text-sm" aria-label="Lançamentos a conferir">
              {aConferir.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                  <div>
                    <p className="font-medium">
                      {nomes.get(l.user_id) ?? "Operador"}: “{LANCAMENTO_LABEL[l.tipo as TipoLancamento]}” em {ETAPA_LABEL[l.etapa as Etapa]}
                    </p>
                    <p className="text-muted-foreground">
                      {[dataBr(l.feito_em, true), l.medida ? `medida final ${l.medida}` : null, l.nota ? `falta ${l.nota}` : null, l.motivo]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {balcao ? <BotaoAcao acao={conferirLancamento.bind(null, id, l.id)}>Conferido</BotaoAcao> : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {etapas?.length ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-base">Produção</CardTitle>
            <Button asChild variant="ghost" size="sm">
              <Link href="/producao">Abrir quadro</Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="px-3 py-2 font-medium">Etapa</th>
                    <th className="px-3 py-2 font-medium">Operador</th>
                    <th className="px-3 py-2 font-medium">Início</th>
                    <th className="px-3 py-2 text-right font-medium">Tempo</th>
                  </tr>
                </thead>
                <tbody>
                  {etapas.map((e) => (
                    <tr key={e.id} className="border-t">
                      <td className="px-3 py-2">
                        {ETAPA_LABEL[e.etapa as Etapa]}
                        {e.retrabalho ? <span className="ml-2 text-xs text-amber-700 dark:text-amber-300">retrabalho</span> : null}
                        {e.observacao ? <div className="text-xs text-muted-foreground">{e.observacao}</div> : null}
                      </td>
                      <td className="px-3 py-2">{e.operador_id ? (nomes.get(e.operador_id) ?? "—") : "—"}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{dataBr(e.iniciada_em, true)}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {e.finalizada_em ? `${Number(e.duracao_min).toLocaleString("pt-BR")} min` : "em andamento"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-2 text-sm">
            {(historico ?? []).map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{dataBr(h.created_at, true)}</span>
                <span>
                  {h.de ? `${STATUS_OS_LABEL[h.de as StatusOs]} → ` : "Aberta em "}
                  {STATUS_OS_LABEL[h.para as StatusOs]}
                </span>
                {h.observacao ? <span className="text-muted-foreground">· {h.observacao}</span> : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}

function GradeFotos({
  fotos,
  osId,
  podeEditar,
  podeRemover,
}: {
  fotos: Foto[];
  osId: string;
  podeEditar: boolean;
  podeRemover: boolean;
}) {
  if (!fotos.length) return <p className="text-sm text-muted-foreground">Nenhuma foto ainda.</p>;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {fotos.map((f) => (
        <FotoCard key={f.id} foto={f} osId={osId} podeEditar={podeEditar} podeRemover={podeRemover} />
      ))}
    </ul>
  );
}
