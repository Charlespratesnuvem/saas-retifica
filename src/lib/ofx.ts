/**
 * Leitor de extrato OFX. Aceita o formato antigo (SGML, sem fechar as tags) e o
 * novo (XML), que os bancos brasileiros misturam.
 */
export class ExtratoInvalido extends Error {}

export type LinhaExtrato = {
  externo_id: string;
  /** AAAA-MM-DD */
  data: string;
  /** Negativo = saída. */
  valor: number;
  descricao: string;
};
export type ExtratoOfx = {
  conta: { identificacao: string; nome: string; saldo: number | null; saldo_em: string | null };
  linhas: LinhaExtrato[];
};

const MAXIMO_LINHAS = 3000;

const BANCOS: Record<string, string> = {
  "001": "Banco do Brasil",
  "033": "Santander",
  "077": "Inter",
  "104": "Caixa",
  "197": "Stone",
  "208": "BTG Pactual",
  "212": "Banco Original",
  "237": "Bradesco",
  "260": "Nubank",
  "290": "PagBank",
  "323": "Mercado Pago",
  "336": "C6 Bank",
  "341": "Itaú",
  "403": "Cora",
  "422": "Safra",
  "461": "Asaas",
  "748": "Sicredi",
  "756": "Sicoob",
};

/** O cabeçalho do arquivo costuma mentir sobre a codificação. */
export function textoDoArquivo(bytes: ArrayBuffer | Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function campo(bloco: string, nome: string) {
  const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, "i"));
  return (m?.[1] ?? "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, e: string) => ENTIDADES[e.toLowerCase()])
    .replace(/\s+/g, " ")
    .trim();
}

/** Trecho entre <TAG> e </TAG>; sem fechamento, vai até o fim. */
function trecho(texto: string, nome: string) {
  const ini = texto.search(new RegExp(`<${nome}>`, "i"));
  if (ini < 0) return "";
  const resto = texto.slice(ini);
  const fim = resto.search(new RegExp(`</${nome}>`, "i"));
  return fim < 0 ? resto : resto.slice(0, fim);
}

function dataOfx(v: string) {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** "-1234.56", "1.234,56" ou "1,234.56": o último separador é o decimal. */
function valorOfx(v: string) {
  const s = v.replace(/[^\d.,-]/g, "");
  const i = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  const n = Number(i < 0 ? s : `${s.slice(0, i).replace(/[.,]/g, "")}.${s.slice(i + 1)}`);
  return s && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function lerOfx(texto: string): ExtratoOfx[] {
  if (!/<OFX>/i.test(texto)) {
    throw new ExtratoInvalido("Este não é um arquivo OFX. No banco, exporte o extrato escolhendo o formato OFX.");
  }
  const partes = texto.split(/<STMTRS>/i).slice(1);
  if (!partes.length) {
    throw new ExtratoInvalido(
      /<CCSTMTRS>/i.test(texto)
        ? "Este é o extrato de um cartão de crédito. Envie o extrato da conta."
        : "O arquivo não traz o extrato de nenhuma conta.",
    );
  }
  return partes.map((p) => lerConta(p.split(/<\/STMTRS>/i)[0], campo(texto, "ORG")));
}

function lerConta(bloco: string, organizacao: string): ExtratoOfx {
  const origem = trecho(bloco, "BANKACCTFROM");
  const banco = campo(origem, "BANKID").replace(/\D/g, "").slice(-3).padStart(3, "0");
  const numero = campo(origem, "ACCTID");
  if (!numero) throw new ExtratoInvalido("O arquivo não informa o número da conta.");

  const lidas = bloco.split(/<STMTTRN>/i).slice(1).map((t) => {
    const b = t.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
    const data = dataOfx(campo(b, "DTPOSTED"));
    const valor = valorOfx(campo(b, "TRNAMT"));
    if (!data || valor === null) throw new ExtratoInvalido("Um dos movimentos do arquivo está sem data ou sem valor.");
    const nome = campo(b, "NAME");
    const memo = campo(b, "MEMO");
    // NAME costuma ser só o começo do MEMO.
    const descricao = memo.toLowerCase().includes(nome.toLowerCase()) ? memo : nome.toLowerCase().includes(memo.toLowerCase()) ? nome : `${nome} ${memo}`;
    return { fitid: campo(b, "FITID"), tipo: campo(b, "TRNTYPE").toUpperCase(), data, valor, descricao: descricao || "Sem descrição" };
  });
  if (lidas.length > MAXIMO_LINHAS) {
    throw new ExtratoInvalido("O extrato tem movimentos demais. Exporte um período menor.");
  }

  // Alguns bancos mandam as saídas sem sinal, só com o tipo.
  const semSinal = lidas.every((l) => l.valor >= 0);
  const vistos = new Map<string, number>();
  const linhas = lidas
    .filter((l) => l.valor !== 0)
    .map((l) => {
      const valor = semSinal && l.tipo === "DEBIT" ? -l.valor : l.valor;
      // O código sozinho não basta: há banco que repete ou recomeça a contagem.
      const chave = `${l.fitid.slice(0, 200)}|${l.data}|${valor.toFixed(2)}`;
      const n = (vistos.get(chave) ?? 0) + 1;
      vistos.set(chave, n);
      return { externo_id: n > 1 ? `${chave}|${n}` : chave, data: l.data, valor, descricao: l.descricao.slice(0, 500) };
    });

  const saldo = trecho(bloco, "LEDGERBAL");
  const saldoEm = dataOfx(campo(saldo, "DTASOF"));
  return {
    conta: {
      identificacao: `${banco}-${numero.replace(/\s/g, "")}`.slice(0, 120),
      nome: `${BANCOS[banco] ?? (organizacao || `Banco ${banco}`)} · conta ${numero}`.slice(0, 120),
      saldo: saldoEm ? valorOfx(campo(saldo, "BALAMT")) : null,
      saldo_em: saldoEm,
    },
    linhas,
  };
}
