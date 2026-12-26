import assert from "node:assert/strict";
import { test } from "node:test";
import { ExtratoInvalido, lerOfx, textoDoArquivo } from "../../src/lib/ofx.ts";

const sgml = (linhas, extra = "") => `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>Cora SCD<FID>403</FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0403<BRANCHID>0001<ACCTID>12345-6<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261201<DTEND>20261226
${linhas}
</BANKTRANLIST><LEDGERBAL><BALAMT>1500.30<DTASOF>20261226120000[-3:BRT]</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1>${extra}</OFX>`;
const mov = (tipo, data, valor, id, memo, nome = "") =>
  `<STMTTRN>\n<TRNTYPE>${tipo}\n<DTPOSTED>${data}\n<TRNAMT>${valor}\n<FITID>${id}\n${nome ? `<NAME>${nome}\n` : ""}<MEMO>${memo}\n</STMTTRN>`;

test("SGML sem fechar tags", () => {
  const [e] = lerOfx(sgml(mov("CREDIT", "20261224100000[-3:BRT]", "800.00", "a", "Pix recebido &amp; ok") + mov("DEBIT", "20261225", "-12.5", "b", "Tarifa")));
  assert.deepEqual(e.conta, { identificacao: "403-12345-6", nome: "Cora · conta 12345-6", saldo: 1500.3, saldo_em: "2026-12-26" });
  assert.deepEqual(e.linhas.map((l) => [l.data, l.valor, l.descricao]), [
    ["2026-12-24", 800, "Pix recebido & ok"],
    ["2026-12-25", -12.5, "Tarifa"],
  ]);
});

test("XML em uma linha só, valores brasileiros e nome no NAME", () => {
  const xml = `<?xml version="1.0"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>341</BANKID><ACCTID>99</ACCTID></BANKACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261201</DTPOSTED><TRNAMT>1.234,56</TRNAMT><FITID>1</FITID><NAME>PEDRO</NAME><MEMO>PIX</MEMO></STMTTRN><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261202</DTPOSTED><TRNAMT>-1,234.56</TRNAMT><FITID>2</FITID><MEMO>TED</MEMO></STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const [e] = lerOfx(xml);
  assert.deepEqual(e.linhas.map((l) => [l.valor, l.descricao]), [[1234.56, "PEDRO PIX"], [-1234.56, "TED"]]);
  assert.equal(e.conta.saldo, null);
});

test("código repetido no arquivo não junta movimentos", () => {
  const [e] = lerOfx(sgml(mov("CREDIT", "20261224", "10", "0", "A") + mov("CREDIT", "20261224", "10", "0", "A") + mov("CREDIT", "20261224", "11", "0", "A")));
  assert.equal(new Set(e.linhas.map((l) => l.externo_id)).size, 3);
});

test("saídas sem sinal usam o tipo; valor zero sai", () => {
  const [e] = lerOfx(sgml(mov("CREDIT", "20261224", "10", "1", "A") + mov("DEBIT", "20261224", "4", "2", "B") + mov("OTHER", "20261224", "0", "3", "SALDO")));
  assert.deepEqual(e.linhas.map((l) => l.valor), [10, -4]);
});

test("arquivos que não servem", () => {
  assert.throws(() => lerOfx("data;valor\n1;2"), ExtratoInvalido);
  assert.throws(() => lerOfx("<OFX><CREDITCARDMSGSRSV1><CCSTMTRS></CCSTMTRS></OFX>"), /cartão de crédito/);
  assert.throws(() => lerOfx(sgml(mov("CREDIT", "20261340", "10", "1", "A"))), /sem data/);
});

test("codificação", () => {
  assert.equal(textoDoArquivo(Buffer.from("Transferência", "latin1")), "Transferência");
  assert.equal(textoDoArquivo(Buffer.from("Transferência", "utf8")), "Transferência");
});
