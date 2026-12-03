import { Wrench } from "lucide-react";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-muted/40 px-4 py-12">
      <div className="flex items-center gap-2 text-lg font-semibold">
        <Wrench aria-hidden className="size-5" />
        Gestão de Retífica
      </div>
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
