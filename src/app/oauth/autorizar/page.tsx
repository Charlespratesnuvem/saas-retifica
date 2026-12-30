import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUsuario } from "@/lib/auth";
import { lerPedido } from "@/lib/mcp/oauth";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { FormAutorizar } from "./formulario";

export const metadata: Metadata = { title: "Autorizar acesso da IA", referrer: "no-referrer" };

export default async function AutorizarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireUsuario();
  const lido = await lerPedido(await searchParams);
  const empresas = ctx.empresas.filter((e) => (PAPEIS_ASSISTENTE as readonly string[]).includes(e.papel));

  if ("erro" in lido || empresas.length === 0) {
    return (
      <Tela titulo="Não foi possível conectar">
        <p role="alert" className="text-sm">
          {"erro" in lido ? lido.erro : "Só o dono ou um administrador da empresa pode autorizar o acesso da IA."}
        </p>
      </Tela>
    );
  }
  const { destino, pedido } = lido;
  const ativa = empresas.find((e) => e.id === ctx.empresa?.id) ?? empresas[0];

  return (
    <Tela
      titulo={`Autorizar ${destino.nome}`}
      descricao={
        empresas.length === 1 ? `${destino.nome} quer ler os dados da empresa ${ativa.nome_fantasia}.` : `${destino.nome} quer ler os dados da sua empresa.`
      }
    >
      <ul className="grid list-disc gap-1 pl-5 text-sm">
        <li>
          <strong>Vai ler:</strong> relatórios, lucro e despesas, produção, OS, clientes, contas, estoque, vendas e notas.
        </li>
        <li>
          <strong>Não vai:</strong> alterar nada, nem receber CPF, CNPJ, telefone ou e-mail.
        </li>
        <li>O que for consultado passa pelo serviço da IA. Você pode desconectar quando quiser em Acesso da IA.</li>
      </ul>
      <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
        Autorize só se foi você que começou esta conexão{destino.local ? " agora, neste computador" : ""}. A resposta vai para{" "}
        <strong data-testid="destino">{destino.host}</strong>.
      </p>
      <FormAutorizar
        pedido={pedido as Record<string, string>}
        empresas={empresas.map((e) => ({ id: e.id, nome: e.nome_fantasia }))}
        ativa={ativa.id}
      />
      <p className="text-xs text-muted-foreground">Você entrou como {ctx.email}.</p>
    </Tela>
  );
}

function Tela({ titulo, descricao, children }: { titulo: string; descricao?: string; children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center bg-muted/40 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{titulo}</CardTitle>
          {descricao ? <CardDescription>{descricao}</CardDescription> : null}
        </CardHeader>
        <CardContent className="grid gap-4">{children}</CardContent>
      </Card>
    </main>
  );
}
