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
import { formatarDocumento, formatarPlaca } from "@/lib/validation/clientes";
import { uuidSchema } from "@/lib/validation/schemas";
import { AcoesOs } from "./acoes-os";
import { ChecklistRecepcao, type ItemChecklist } from "./checklist";
import { DadosOsForm } from "./dados-form";
import { EnviarFoto, FotoCard, type Foto } from "./fotos";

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
      `id, numero, tipo, status, etapa_atual, relato_cliente, km_motor, fotos_minimas, data_entrada,
       previsao_entrega, data_entrega, motivo_cancelamento,
       clientes(id, nome, cpf_cnpj, whatsapp, telefone),
       motores(id, descricao, numero_motor, placa, modelos_motor(fabricante, modelo))`,
    )
    .eq("id", id)
    .maybeSingle();
  if (!os) notFound();

  const [{ data: itens }, { data: fotosDb }, { data: historico }, { data: analise }] = await Promise.all([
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
  ]);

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
  };
  const motor = os.motores as unknown as {
    id: string;
    descricao: string | null;
    numero_motor: string | null;
    placa: string | null;
    modelos_motor: { fabricante: string; modelo: string } | null;
  };
  const nomeMotor = motor.modelos_motor
    ? `${motor.modelos_motor.fabricante} ${motor.modelos_motor.modelo}`
    : (motor.descricao ?? "Motor");

  const operador = ctx.papel !== null && PAPEIS_OS.includes(ctx.papel);
  const aberta = status !== "entregue" && status !== "cancelada";
  const naRecepcao = status === "recebida";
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
            {os.data_entrega ? ` · entregue em ${dataBr(os.data_entrega, true)}` : ""}
          </p>
        </div>
        {operador ? (
          <AcoesOs
            osId={os.id}
            status={status}
            podeAprovarCancelarEntregar={ctx.papel !== "tecnico"}
            recepcaoPronta={fotosRecepcao.length >= os.fotos_minimas && pendentes === 0}
            analiseConcluida={os.tipo === "garantia" || analise?.status === "concluida"}
          />
        ) : null}
      </div>

      {status === "cancelada" && os.motivo_cancelamento ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          Cancelada: {os.motivo_cancelamento}
        </p>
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Relato e previsão</CardTitle>
        </CardHeader>
        <CardContent>
          <DadosOsForm
            osId={os.id}
            podeEditar={operador && aberta}
            valores={{ relato_cliente: os.relato_cliente ?? "", previsao_entrega: os.previsao_entrega ?? "" }}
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
