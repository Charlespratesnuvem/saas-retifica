import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatarDocumento, TIPO_CLIENTE_LABEL, type TipoCliente } from "@/lib/validation/clientes";
import { uuidSchema } from "@/lib/validation/schemas";
import { ClienteForm } from "../cliente-form";
import { podeCadastrar } from "../permissoes";
import { AtivoClienteButton } from "./ativo-button";
import { Contatos } from "./contatos";
import { Motores } from "./motores";
import { OrdensDoCliente } from "./ordens";

export const metadata: Metadata = { title: "Cliente" };

const ABAS = [
  { id: "dados", label: "Dados" },
  { id: "contatos", label: "Contatos" },
  { id: "motores", label: "Motores" },
  { id: "os", label: "Ordens de Serviço" },
] as const;
type Aba = (typeof ABAS)[number]["id"];

export default async function ClientePage(props: PageProps<"/clientes/[id]">) {
  const [{ id }, sp] = await Promise.all([props.params, props.searchParams]);
  if (!uuidSchema.safeParse(id).success) notFound();
  const abaParam = Array.isArray(sp.aba) ? sp.aba[0] : sp.aba;
  const aba: Aba = ABAS.some((a) => a.id === abaParam) ? (abaParam as Aba) : "dados";

  const ctx = await requireEmpresa();
  const supabase = await createClient();
  const { data: c } = await supabase
    .from("clientes")
    .select(
      "id, tipo, nome, razao_social, cpf_cnpj, ie, indicador_ie, im, email, telefone, whatsapp, cep, logradouro, numero, complemento, bairro, cidade, uf, codigo_ibge, observacoes, ativo",
    )
    .eq("id", id)
    .maybeSingle();
  if (!c) notFound();

  const pode = podeCadastrar(ctx.papel);
  const v = (s: string | null) => s ?? "";

  return (
    <div className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/clientes" className="text-sm text-muted-foreground hover:underline">
            ← Clientes
          </Link>
          <h1 className="text-2xl font-semibold">{c.nome}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{formatarDocumento(c.cpf_cnpj)}</span>
            <Badge variant="secondary">{TIPO_CLIENTE_LABEL[c.tipo as TipoCliente]}</Badge>
            {!c.ativo ? <Badge variant="outline">Inativo</Badge> : null}
          </div>
        </div>
        {pode ? <AtivoClienteButton id={c.id} ativo={c.ativo} /> : null}
      </div>

      <nav aria-label="Seções do cliente" className="flex gap-1 overflow-x-auto border-b">
        {ABAS.map((a) => (
          <Link
            key={a.id}
            href={a.id === "dados" ? `/clientes/${c.id}` : `/clientes/${c.id}?aba=${a.id}`}
            aria-current={aba === a.id ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground",
              aba === a.id && "border-primary font-medium text-foreground",
            )}
          >
            {a.label}
          </Link>
        ))}
      </nav>

      {aba === "dados" ? (
        <Card>
          <CardContent className="pt-6">
            <ClienteForm
              id={c.id}
              podeEditar={pode}
              valores={{
                tipo: c.tipo as TipoCliente,
                nome: c.nome,
                razao_social: v(c.razao_social),
                cpf_cnpj: formatarDocumento(c.cpf_cnpj),
                ie: v(c.ie),
                indicador_ie: String(c.indicador_ie) as "1" | "2" | "9",
                im: v(c.im),
                email: v(c.email),
                telefone: v(c.telefone),
                whatsapp: v(c.whatsapp),
                cep: v(c.cep),
                logradouro: v(c.logradouro),
                numero: v(c.numero),
                complemento: v(c.complemento),
                bairro: v(c.bairro),
                cidade: v(c.cidade),
                uf: v(c.uf),
                codigo_ibge: v(c.codigo_ibge),
                observacoes: v(c.observacoes),
              }}
            />
          </CardContent>
        </Card>
      ) : null}
      {aba === "contatos" ? <Contatos clienteId={c.id} podeEditar={pode} /> : null}
      {aba === "motores" ? <Motores clienteId={c.id} podeEditar={pode} /> : null}
      {aba === "os" ? (
        <OrdensDoCliente
          clienteId={c.id}
          podeAbrir={c.ativo && ctx.papel !== null && ["owner", "admin", "atendente", "tecnico"].includes(ctx.papel)}
        />
      ) : null}
    </div>
  );
}
