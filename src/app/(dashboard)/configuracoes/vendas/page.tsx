import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Copiar, Motivos, RegenerarToken } from "./vendas-client";

export const metadata: Metadata = { title: "Captação de leads" };

export default async function ConfigVendasPage() {
  await requireEmpresa(["owner", "admin"]);
  const supabase = await createClient();
  const [{ data: integ }, { data: motivos }] = await Promise.all([
    supabase.from("integracoes_vendas").select("webhook_token, formulario_token").maybeSingle(),
    supabase.from("motivos_perda").select("id, nome, ativo").order("ordem"),
  ]);
  const base = publicEnv().NEXT_PUBLIC_APP_URL;
  const formulario = integ ? `${base}/p/contato/${integ.formulario_token}` : "";
  const exemplo = `${formulario}?utm_source=instagram&utm_medium=anuncio&utm_campaign=diesel-dezembro`;

  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Captação de leads</h1>
        <p className="text-sm text-muted-foreground">
          Leads do site, dos anúncios e do WhatsApp caem direto no funil de vendas, com a origem da campanha.
        </p>
      </div>

      {integ ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Formulário de contato</CardTitle>
              <CardDescription>
                Página pública para colocar no site, na bio do Instagram ou como destino dos anúncios. Os parâmetros utm_* do
                link são gravados no lead.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <Copiar valor={formulario} rotulo="Link do formulário" />
              <p className="text-muted-foreground">Exemplo com campanha:</p>
              <Copiar valor={exemplo} rotulo="Exemplo de link com UTM" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Webhook (n8n, landing pages, Meta Lead Ads)</CardTitle>
              <CardDescription>
                Envie um POST em JSON com o token no cabeçalho <code>Authorization: Bearer</code>. Campos: nome (obrigatório),
                telefone, email, empresa, motor, mensagem, canal, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
                pagina_origem.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <Copiar valor={`${base}/api/webhooks/leads`} rotulo="Endereço do webhook" />
              <Copiar valor={integ.webhook_token} rotulo="Token do webhook" segredo />
              <div>
                <RegenerarToken />
              </div>
              <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{`curl -X POST ${base}/api/webhooks/leads \\
  -H "Authorization: Bearer SEU_TOKEN" -H "Content-Type: application/json" \\
  -d '{"nome":"Maria","telefone":"11988887777","motor":"MWM 4.10","canal":"meta_ads","utm_campaign":"diesel"}'`}</pre>
            </CardContent>
          </Card>
        </>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Motivos de perda</CardTitle>
          <CardDescription>Escolhidos ao marcar um lead como perdido; aparecem nos indicadores de vendas.</CardDescription>
        </CardHeader>
        <CardContent>
          <Motivos motivos={motivos ?? []} />
        </CardContent>
      </Card>
    </div>
  );
}
