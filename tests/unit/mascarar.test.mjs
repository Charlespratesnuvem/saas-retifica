import assert from "node:assert/strict";
import { test } from "node:test";
import { mascarar, mascararTexto } from "../../src/lib/mcp/mascarar.ts";

test("esconde contato e documento no meio do texto", () => {
  for (const [antes, depois] of [
    ["ligar (11) 98888-4321 à tarde", "ligar [telefone] à tarde"],
    ["zap 11988884321.", "zap [telefone]."],
    ["zap +5511988884321", "zap [telefone]"],
    ["fixo 11 4000-9999", "fixo [telefone]"],
    ["fixo 4000-9999", "fixo [telefone]"],
    ["cpf 529.982.247-25", "cpf [CPF]"],
    ["cpf 52998224725", "cpf [CPF]"],
    ["CNPJ: 11.222.333/0001-81", "CNPJ: [CNPJ]"],
    ["cnpj 11222333000181, pago", "cnpj [CNPJ], pago"],
    ["novo 12.ABC.345/01DE-35", "novo [CNPJ]"],
    ["mande para ze.silva+os@gmail.com.br hoje", "mande para [e-mail] hoje"],
  ]) assert.equal(mascararTexto(antes), depois);
});

test("não estraga o que não é contato", () => {
  for (const t of [
    "bico Bosch 0445120123",
    "peça 0 445 120 123",
    "medida 0.25 e 101,60 mm",
    "R$ 12.345.678,90",
    "OS 00012 de 24/12/2026",
    "chave 35261211222333000181550010000000011000000017",
    "Mercedes OM 366 ano 1998-2004",
    "parcela 2/12, nota 000123456",
  ]) assert.equal(mascararTexto(t), t);
});

test("percorre objetos e preserva códigos, datas e números", () => {
  const v = {
    id: "0b9c2b1e-1111-4222-8333-11988884321a",
    codigo: "11988884321",
    criada: "2026-12-30T17:03:13.123456+00:00",
    mes: "2026-12",
    valor: 11988884321,
    nada: null,
    lista: [{ relato: "fone 11988884321" }],
  };
  assert.deepEqual(mascarar(v), { ...v, lista: [{ relato: "fone [telefone]" }] });
});
