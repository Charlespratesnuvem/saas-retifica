import type { Metadata } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Gestão de Retífica", template: "%s · Gestão de Retífica" },
  description: "Gestão completa para retíficas de motores",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full">
      <body className="min-h-full flex flex-col">
        {children}
        {/* Embaixo para não cobrir os botões de ação do topo das telas (ex.: situação da OS). */}
        <Toaster richColors position="bottom-right" />
      </body>
    </html>
  );
}
