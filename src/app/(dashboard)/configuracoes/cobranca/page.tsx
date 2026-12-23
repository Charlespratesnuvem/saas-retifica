import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PROVEDORES } from "@/lib/cobranca";
import { Conectar, ContaConectada } from "./cobranca-client";

export const metadata: Metadata = { title: "Cobrança online" };

export default async function ConfigCobrancaPage() {
  await requireEmpresa(["owner", "admin"]);
  const supabase = await createClient();
  const [{ data: conta }, { data: comErro }] = await Promise.all([
    supabase
      .from("integracoes_cobranca")
      .select("provedor, ambiente, conta_nome, webhook_ok")
      .eq("ativo", true)
      .maybeSingle(),
    supabase.rpc("avisos_cobranca_com_erro"),
  ]);
  const provedores = PROVEDORES.map((p) => ({ id: p.id, nome: p.nome }));

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Cobrança online</h1>
        <p className="text-sm text-muted-foreground">
          Conecte a conta da retífica para cobrar por Pix, boleto ou cartão. O dinheiro cai direto na sua conta e a baixa é automática.
        </p>
      </div>

      {conta ? (
        <ContaConectada
          provedor={provedores.find((p) => p.id === conta.provedor)?.nome ?? conta.provedor}
          conta={conta.conta_nome}
          teste={conta.ambiente === "teste"}
          avisosLigados={conta.webhook_ok}
        />
      ) : null}
      {Number(comErro) > 0 ? (
        <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm" role="status">
          {Number(comErro) === 1 ? "1 aviso de pagamento não pôde ser processado" : `${comErro} avisos de pagamento não puderam ser processados`}{" "}
          nos últimos 30 dias. Abra as contas em aberto no Financeiro e use &quot;Atualizar situação&quot;.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{conta ? "Trocar de conta" : "Conectar conta"}</CardTitle>
          <CardDescription>
            {conta
              ? "As cobranças já enviadas pela conta atual continuam dando baixa."
              : "No site do Asaas (não no aplicativo), entre em Integrações e crie uma em Chaves de API. Ela aparece uma vez só. Vale conta de pessoa física ou jurídica, e dá para trocar depois."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Conectar provedores={provedores} />
        </CardContent>
      </Card>
    </div>
  );
}
