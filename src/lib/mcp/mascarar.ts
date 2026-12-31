const digitos = (t: string) => t.replace(/\D/g, "");

/** Dígito verificador do CPF (módulo 11). */
function cpfValido(d: string) {
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  return [9, 10].every((n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    return ((soma * 10) % 11) % 10 === Number(d[n]);
  });
}

// Letra, dígito, ponto, hífen ou barra colados indicam outro código (chave de nota, id, peça).
const ANTES = "(?<![\\w./-])";
const DEPOIS = "(?![\\w/-]|\\.\\d)";
const re = (corpo: string) => new RegExp(ANTES + corpo + DEPOIS, "g");

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const CNPJ = re("(?:[0-9A-Z]{2}\\.[0-9A-Z]{3}\\.[0-9A-Z]{3}/[0-9A-Z]{4}-\\d{2}|\\d{14})");
const CPF_PONTUADO = re("\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}");
const ONZE = re("\\d{11}");
// Telefone com alguma pontuação, ou com o 55 na frente. Dez dígitos soltos não:
// é o formato de muitos códigos de peça (Bosch, por exemplo).
const TELEFONE = re("(?:\\+?55[ -]?)?(?:\\(\\d{2}\\)[ ]?|\\d{2}[ -])9?[ ]?\\d{4}[ -]?\\d{4}");
const LOCAL = re("9?\\d{4}-\\d{4}");
const FAIXA_DE_ANOS = /^(19|20)\d{2}-(19|20)\d{2}$/;
const COM_55 = re("\\+?55\\d{10,11}");

/**
 * Esconde CPF, CNPJ, telefone e e-mail digitados no meio de um texto livre
 * (relato, observação, descrição de conta).
 */
export function mascararTexto(t: string) {
  return t
    .replace(EMAIL, "[e-mail]")
    .replace(CNPJ, "[CNPJ]")
    .replace(CPF_PONTUADO, "[CPF]")
    .replace(COM_55, "[telefone]")
    .replace(TELEFONE, "[telefone]")
    .replace(LOCAL, (d) => (FAIXA_DE_ANOS.test(d) ? d : "[telefone]"))
    .replace(ONZE, (d) => (cpfValido(digitos(d)) ? "[CPF]" : d[2] === "9" ? "[telefone]" : d));
}

/** Códigos e datas não são texto livre: ficam como estão. */
const INTACTOS = new Set(["id", "codigo", "numero", "serie", "inicio", "fim", "hoje"]);

export function mascarar(v: unknown, chave = ""): unknown {
  if (typeof v === "string") return INTACTOS.has(chave) || /^\d{4}-\d{2}(-\d{2}|$)/.test(v) ? v : mascararTexto(v);
  if (Array.isArray(v)) return v.map((x) => mascarar(x, chave));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mascarar(x, k)]));
  return v;
}
