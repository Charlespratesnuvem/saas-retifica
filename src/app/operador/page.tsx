import type { Metadata, Viewport } from "next";
import { requireEmpresa } from "@/lib/auth";
import { AppOperador } from "./app-operador";

export const metadata: Metadata = {
  title: "Minhas peças",
  manifest: "/operador.webmanifest",
  icons: { apple: "/operador-192.png" },
  appleWebApp: { capable: true, title: "Produção" },
};
export const viewport: Viewport = { themeColor: "#0f4450" };

/** Só a casca: a lista vem pela API, para a página guardada no aparelho não envelhecer. */
export default async function OperadorPage() {
  const ctx = await requireEmpresa(["owner", "admin", "atendente", "tecnico"]);
  return <AppOperador userId={ctx.userId} empresaId={ctx.empresa.id} nome={ctx.nome} empresa={ctx.empresa.nome_fantasia} />;
}
