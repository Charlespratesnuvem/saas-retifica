import { Fragment } from "react";
import Link from "next/link";

/** Só caminhos das telas do sistema viram link; endereço de fora aparece como texto. */
const INTERNO = /^\/(os|financeiro|clientes|estoque|vendas|fiscal|producao|relatorios|configuracoes)(\/[\w/-]*)?$/;

function linha(t: string) {
  return t.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g).map((parte, i) => {
    const link = parte.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      return INTERNO.test(link[2]) ? (
        <Link key={i} href={link[2]} className="font-medium underline underline-offset-2">
          {link[1].replaceAll("**", "")}
        </Link>
      ) : (
        <Fragment key={i}>{link[1]}</Fragment>
      );
    }
    if (parte.startsWith("**") && parte.endsWith("**") && parte.length > 4) return <strong key={i}>{linha(parte.slice(2, -2))}</strong>;
    return <Fragment key={i}>{parte}</Fragment>;
  });
}

/** Mostra o texto do assistente: parágrafos, listas, negrito e links internos. Nada de HTML. */
export function TextoAssistente({ texto }: { texto: string }) {
  const blocos: { lista: boolean; linhas: string[] }[] = [];
  for (const bruta of texto.split("\n")) {
    const item = bruta.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
    const t = item ? item[1] : bruta.replace(/^#+\s+/, "").trim();
    const ultimo = blocos.at(-1);
    if (!t) blocos.push({ lista: false, linhas: [] });
    else if (ultimo && ultimo.lista === Boolean(item) && ultimo.linhas.length) ultimo.linhas.push(t);
    else blocos.push({ lista: Boolean(item), linhas: [t] });
  }
  return (
    <div className="grid gap-2 text-sm leading-relaxed break-words">
      {blocos
        .filter((b) => b.linhas.length)
        .map((b, i) =>
          b.lista ? (
            <ul key={i} className="grid list-disc gap-1 pl-5">
              {b.linhas.map((l, j) => (
                <li key={j}>{linha(l)}</li>
              ))}
            </ul>
          ) : (
            <p key={i}>
              {b.linhas.map((l, j) => (
                <Fragment key={j}>
                  {j ? <br /> : null}
                  {linha(l)}
                </Fragment>
              ))}
            </p>
          ),
        )}
    </div>
  );
}
