import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { apenasDigitos, limparDocumento } from "@/lib/validation/documentos";
import {
  formatarDocumento,
  TIPOS_CLIENTE,
  TIPO_CLIENTE_LABEL,
  type TipoCliente,
} from "@/lib/validation/clientes";
import { podeCadastrar } from "./permissoes";

export const metadata: Metadata = { title: "Clientes" };

const POR_PAGINA = 25;

type Filtros = { q: string; tipo: TipoCliente | ""; inativos: boolean; pagina: number };

function lerFiltros(sp: Record<string, string | string[] | undefined>): Filtros {
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const tipo = um(sp.tipo);
  const pagina = Number.parseInt(um(sp.pagina), 10);
  return {
    q: um(sp.q).trim().slice(0, 80),
    tipo: (TIPOS_CLIENTE as readonly string[]).includes(tipo) ? (tipo as TipoCliente) : "",
    inativos: um(sp.inativos) === "1",
    pagina: Number.isFinite(pagina) && pagina > 1 ? pagina : 1,
  };
}

export default async function ClientesPage(props: PageProps<"/clientes">) {
  const filtros = lerFiltros(await props.searchParams);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Clientes</h1>
        <Suspense>
          <BotaoNovo />
        </Suspense>
      </div>

      <form className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center" role="search">
        <Input
          name="q"
          defaultValue={filtros.q}
          placeholder="Buscar por nome, CPF/CNPJ ou telefone"
          aria-label="Buscar clientes"
        />
        <NativeSelect name="tipo" defaultValue={filtros.tipo} aria-label="Tipo de cliente" className="sm:w-56">
          <option value="">Todos os tipos</option>
          {TIPOS_CLIENTE.map((t) => (
            <option key={t} value={t}>
              {TIPO_CLIENTE_LABEL[t]}
            </option>
          ))}
        </NativeSelect>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="inativos" value="1" defaultChecked={filtros.inativos} />
          Mostrar inativos
        </label>
        <Button type="submit" variant="secondary">
          Buscar
        </Button>
      </form>

      <Suspense key={JSON.stringify(filtros)} fallback={<p className="text-sm text-muted-foreground">Carregando…</p>}>
        <Lista filtros={filtros} />
      </Suspense>
    </div>
  );
}

async function BotaoNovo() {
  const ctx = await requireEmpresa();
  if (!podeCadastrar(ctx.papel)) return null;
  return (
    <Button asChild>
      <Link href="/clientes/novo">
        <Plus aria-hidden className="size-4" />
        Novo cliente
      </Link>
    </Button>
  );
}

/** Remove caracteres com significado na sintaxe de filtros do PostgREST. */
function termoSeguro(q: string) {
  return q.replace(/[,()*%\\:"]/g, " ").replace(/\s+/g, " ").trim();
}

async function Lista({ filtros }: { filtros: Filtros }) {
  await requireEmpresa();
  const supabase = await createClient();

  let query = supabase
    .from("clientes")
    .select("id, tipo, nome, razao_social, cpf_cnpj, telefone, whatsapp, cidade, uf, ativo", { count: "exact" })
    .order("nome")
    .range((filtros.pagina - 1) * POR_PAGINA, filtros.pagina * POR_PAGINA - 1);

  if (!filtros.inativos) query = query.eq("ativo", true);
  if (filtros.tipo) query = query.eq("tipo", filtros.tipo);

  const termo = termoSeguro(filtros.q);
  if (termo) {
    const digitos = apenasDigitos(termo);
    const semAcento = termo.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    const condicoes = [`busca.like.*${semAcento}*`];
    if (digitos.length >= 3) {
      condicoes.push(`cpf_cnpj.like.*${digitos}*`, `telefone.like.*${digitos}*`, `whatsapp.like.*${digitos}*`);
    }
    const doc = limparDocumento(termo);
    if (/[A-Z]/.test(doc) && /\d/.test(doc)) condicoes.push(`cpf_cnpj.like.*${doc}*`);
    query = query.or(condicoes.join(","));
  }

  const { data: clientes, count, error } = await query;
  if (error) return <p className="text-sm text-destructive">Não foi possível carregar os clientes.</p>;

  if (!clientes?.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          {termo || filtros.tipo ? "Nenhum cliente encontrado com esses filtros." : "Nenhum cliente cadastrado ainda."}
        </CardContent>
      </Card>
    );
  }

  const total = count ?? clientes.length;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const link = (pagina: number) => {
    const p = new URLSearchParams();
    if (filtros.q) p.set("q", filtros.q);
    if (filtros.tipo) p.set("tipo", filtros.tipo);
    if (filtros.inativos) p.set("inativos", "1");
    if (pagina > 1) p.set("pagina", String(pagina));
    const s = p.toString();
    return s ? `/clientes?${s}` : "/clientes";
  };

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-2 font-medium">Nome</th>
              <th className="px-3 py-2 font-medium">Documento</th>
              <th className="hidden px-3 py-2 font-medium md:table-cell">Tipo</th>
              <th className="hidden px-3 py-2 font-medium md:table-cell">Telefone</th>
              <th className="hidden px-3 py-2 font-medium lg:table-cell">Cidade</th>
            </tr>
          </thead>
          <tbody>
            {clientes.map((c) => (
              <tr key={c.id} className="border-t hover:bg-muted/30">
                <td className="px-3 py-2">
                  <Link href={`/clientes/${c.id}`} className="font-medium hover:underline">
                    {c.nome}
                  </Link>
                  {!c.ativo ? (
                    <Badge variant="outline" className="ml-2">
                      Inativo
                    </Badge>
                  ) : null}
                  {c.razao_social ? <div className="text-xs text-muted-foreground">{c.razao_social}</div> : null}
                </td>
                <td className="whitespace-nowrap px-3 py-2">{formatarDocumento(c.cpf_cnpj)}</td>
                <td className="hidden px-3 py-2 md:table-cell">{TIPO_CLIENTE_LABEL[c.tipo as TipoCliente]}</td>
                <td className="hidden px-3 py-2 md:table-cell">{c.whatsapp || c.telefone || "—"}</td>
                <td className="hidden px-3 py-2 lg:table-cell">
                  {c.cidade ? `${c.cidade}${c.uf ? `/${c.uf}` : ""}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          {total} {total === 1 ? "cliente" : "clientes"}
        </span>
        {paginas > 1 ? (
          <nav aria-label="Paginação" className="flex items-center gap-2">
            {filtros.pagina > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={link(filtros.pagina - 1)}>Anterior</Link>
              </Button>
            ) : null}
            <span>
              Página {filtros.pagina} de {paginas}
            </span>
            {filtros.pagina < paginas ? (
              <Button asChild variant="outline" size="sm">
                <Link href={link(filtros.pagina + 1)}>Próxima</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
