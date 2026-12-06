"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tratarResultado } from "@/lib/form";
import { formatarDocumento } from "@/lib/validation/clientes";
import type { EtapaLead } from "@/lib/vendas";
import { buscarClientes, type ClienteBusca } from "../../../os/actions";
import { excluirLead, reabrirLead, vincularCliente } from "../../actions";
import { FormPerda } from "../../funil";

export function AcoesLead({
  leadId,
  etapa,
  temOs,
  motivos,
  podeExcluir,
}: {
  leadId: string;
  etapa: EtapaLead;
  temOs: boolean;
  motivos: { id: string; nome: string }[];
  podeExcluir: boolean;
}) {
  const router = useRouter();
  const [perdendo, setPerdendo] = useState(false);
  const [pendente, startTransition] = useTransition();

  if (perdendo) {
    return (
      <div className="w-72 rounded-md border p-3">
        <FormPerda leadId={leadId} motivos={motivos} temOs={temOs} aoFechar={() => setPerdendo(false)} />
      </div>
    );
  }
  return (
    <>
      {etapa !== "aprovado" && etapa !== "perdido" ? (
        <Button variant="outline" onClick={() => setPerdendo(true)}>
          Marcar como perdido
        </Button>
      ) : null}
      {etapa === "perdido" ? (
        <Button
          variant="outline"
          disabled={pendente}
          onClick={() => startTransition(async () => void tratarResultado(await reabrirLead(leadId)))}
        >
          Reabrir lead
        </Button>
      ) : null}
      {podeExcluir ? (
        <Button
          variant="ghost"
          disabled={pendente}
          onClick={() =>
            startTransition(async () => {
              if (!window.confirm("Excluir este lead? Use só para contatos inválidos ou spam.")) return;
              if (tratarResultado(await excluirLead(leadId))) router.push("/vendas");
            })
          }
        >
          Excluir
        </Button>
      ) : null}
    </>
  );
}

export function VincularCliente({ leadId }: { leadId: string }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<ClienteBusca[]>([]);
  const [pendente, startTransition] = useTransition();
  const ultima = useRef(0);

  useEffect(() => {
    if (busca.trim().length < 2) return;
    const id = ++ultima.current;
    const t = setTimeout(async () => {
      const r = await buscarClientes(busca);
      if (id === ultima.current) setResultados(r);
    }, 250);
    return () => clearTimeout(t);
  }, [busca]);

  if (!aberto) {
    return (
      <Button variant="outline" onClick={() => setAberto(true)}>
        Escolher cliente já cadastrado
      </Button>
    );
  }
  return (
    <div className="grid w-full max-w-md gap-2">
      <Input
        aria-label="Buscar cliente"
        placeholder="Nome, CPF/CNPJ ou telefone"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        autoFocus
      />
      <ul className="grid gap-1">
        {resultados.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              disabled={pendente}
              className="w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
              onClick={() =>
                startTransition(async () => {
                  if (tratarResultado(await vincularCliente({ lead_id: leadId, cliente_id: c.id }))) setAberto(false);
                })
              }
            >
              {c.nome} <span className="text-muted-foreground">· {formatarDocumento(c.cpf_cnpj)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
