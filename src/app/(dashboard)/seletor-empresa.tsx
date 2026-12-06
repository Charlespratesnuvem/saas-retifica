"use client";

import { useTransition } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { tratarResultado } from "@/lib/form";
import { trocarEmpresa } from "./actions";

type Props = {
  atual: string;
  empresas: { id: string; nome_fantasia: string }[];
};

export function SeletorEmpresa({ atual, empresas }: Props) {
  const [pendente, startTransition] = useTransition();
  return (
    <NativeSelect
      aria-label="Empresa ativa"
      className="w-auto max-w-64"
      defaultValue={atual}
      disabled={pendente}
      onChange={(e) => {
        const id = e.target.value;
        startTransition(async () => void tratarResultado(await trocarEmpresa(id)));
      }}
    >
      {empresas.map((e) => (
        <option key={e.id} value={e.id}>
          {e.nome_fantasia}
        </option>
      ))}
    </NativeSelect>
  );
}
