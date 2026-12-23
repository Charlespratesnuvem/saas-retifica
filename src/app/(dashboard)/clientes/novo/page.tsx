import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { uuidSchema } from "@/lib/validation/schemas";
import type { ClienteInput } from "@/lib/validation/clientes";
import { formatarTelefone } from "@/lib/vendas";
import { ClienteForm } from "../cliente-form";
import { PAPEIS_CADASTRO } from "../permissoes";

export const metadata: Metadata = { title: "Novo cliente" };

export default async function NovoClientePage(props: PageProps<"/clientes/novo">) {
  await requireEmpresa(PAPEIS_CADASTRO);
  const sp = await props.searchParams;
  const leadParam = Array.isArray(sp.lead) ? sp.lead[0] : sp.lead;

  let lead: { id: string; valores: ClienteInput } | null = null;
  if (leadParam && uuidSchema.safeParse(leadParam).success) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("leads")
      .select("id, nome, telefone, email, empresa, mensagem")
      .eq("id", leadParam)
      .is("cliente_id", null)
      .maybeSingle();
    if (data) {
      const tel = data.telefone ? formatarTelefone(data.telefone) : "";
      lead = {
        id: data.id,
        valores: {
          tipo: data.empresa ? "oficina_parceira" : "pf",
          nome: data.nome,
          razao_social: data.empresa ?? "",
          cpf_cnpj: "",
          ie: "",
          indicador_ie: "9",
          im: "",
          email: data.email ?? "",
          telefone: "",
          whatsapp: tel,
          cep: "",
          logradouro: "",
          numero: "",
          complemento: "",
          bairro: "",
          cidade: "",
          uf: "",
          codigo_ibge: "",
          observacoes: "",
        },
      };
    }
  }

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href={lead ? `/vendas/leads/${lead.id}` : "/clientes"} className="text-sm text-muted-foreground hover:underline">
          {lead ? "← Lead" : "← Clientes"}
        </Link>
        <h1 className="text-2xl font-semibold">Novo cliente</h1>
        {lead ? (
          <p className="text-sm text-muted-foreground">
            Dados trazidos do lead. Complete o CPF ou CNPJ; o cliente fica ligado ao lead.
          </p>
        ) : null}
      </div>
      <Card>
        <CardContent className="pt-6">
          <ClienteForm valores={lead?.valores} leadId={lead?.id} />
        </CardContent>
      </Card>
    </div>
  );
}
