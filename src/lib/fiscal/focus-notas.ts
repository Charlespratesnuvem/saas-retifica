import type { Aliquotas, ItemFiscal, NotaFiscal } from "./tipos";

// Monta o corpo das notas no formato da Focus NFe (https://doc.focusnfe.com.br).

const centavos = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const digitos = (v: string | null | undefined) => v?.replace(/\D/g, "") || undefined;
const opc = <T>(v: T | null | undefined) => v ?? undefined;

/** Data e hora de Brasília com o deslocamento, como a SEFAZ exige. */
export function agoraBrasilia(data = new Date()) {
  const local = new Date(data.getTime() - 3 * 3_600_000).toISOString().slice(0, 19);
  return `${local}-03:00`;
}

const TEXTO_HOMOLOGACAO = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";

function documento(prefixo: "destinatario" | "tomador", doc: string) {
  return doc.length === 11 ? { [`cpf_${prefixo}`]: doc } : { [`cnpj_${prefixo}`]: doc };
}

function itemNfe(i: ItemFiscal, n: number, a: Aliquotas) {
  const liquido = centavos(i.valor_bruto - i.valor_desconto);
  const semReceita = i.atividade_simples === "90";
  return {
    numero_item: n,
    codigo_produto: i.codigo,
    descricao: i.descricao.slice(0, 120),
    codigo_barras_comercial: i.gtin ?? "SEM GTIN",
    codigo_barras_tributavel: i.gtin ?? "SEM GTIN",
    codigo_ncm: opc(i.ncm),
    cest: opc(i.cest),
    cfop: opc(i.cfop),
    unidade_comercial: i.unidade.toUpperCase(),
    unidade_tributavel: i.unidade.toUpperCase(),
    quantidade_comercial: i.quantidade,
    quantidade_tributavel: i.quantidade,
    valor_unitario_comercial: i.valor_unitario,
    valor_unitario_tributavel: i.valor_unitario,
    valor_bruto: i.valor_bruto,
    valor_desconto: i.valor_desconto || undefined,
    inclui_no_total: 1,
    icms_origem: opc(i.origem),
    icms_situacao_tributaria: opc(i.csosn),
    ...(i.csosn === "101" && a.icms_iss
      ? { icms_aliquota_credito_simples: a.icms_iss, icms_valor_credito_simples: centavos((liquido * a.icms_iss) / 100) }
      : {}),
    pis_situacao_tributaria: opc(i.pis_cst),
    cofins_situacao_tributaria: opc(i.cofins_cst),
    ...(a.ibs_cbs
      ? {
          ibs_cbs_situacao_tributaria: opc(i.ibs_cbs_cst),
          ibs_cbs_classificacao_tributaria: opc(i.ibs_cbs_classe),
          codigo_atividade_simples_nacional: i.atividade_simples?.padStart(2, "0"),
          ...(semReceita
            ? {}
            : {
                ibs_cbs_base_calculo: liquido,
                ibs_aliquota_simples_nacional: a.ibs ?? 0,
                ibs_valor_simples_nacional: centavos((liquido * (a.ibs ?? 0)) / 100),
                cbs_aliquota_simples_nacional: a.cbs ?? 0,
                cbs_valor_simples_nacional: centavos((liquido * (a.cbs ?? 0)) / 100),
              }),
        }
      : {}),
  };
}

export function corpoNfe(n: NotaFiscal) {
  const { emitente: e, destinatario: d } = n;
  const itens = n.itens.map((i, k) => itemNfe(i, k + 1, n.aliquotas));
  const soma = (campo: "ibs_valor_simples_nacional" | "cbs_valor_simples_nacional") =>
    centavos(itens.reduce((s, i) => s + (((i as Record<string, unknown>)[campo] as number | undefined) ?? 0), 0));
  const conserto = n.finalidade !== "venda";
  return {
    natureza_operacao: n.natureza_operacao,
    data_emissao: agoraBrasilia(),
    tipo_documento: n.finalidade === "entrada_conserto" ? 0 : 1,
    finalidade_emissao: 1,
    // CFOP 2xxx e 6xxx são de outro estado.
    local_destino: /^[26]/.test(n.itens[0]?.cfop ?? "") ? 2 : 1,
    consumidor_final: d.indicador_ie === 1 ? 0 : 1,
    presenca_comprador: 1,
    cnpj_emitente: e.cnpj,
    nome_emitente: e.razao_social,
    nome_fantasia_emitente: e.nome_fantasia,
    logradouro_emitente: e.logradouro,
    numero_emitente: e.numero,
    complemento_emitente: opc(e.complemento),
    bairro_emitente: e.bairro,
    codigo_municipio_emitente: e.codigo_ibge,
    municipio_emitente: e.cidade,
    uf_emitente: e.uf,
    cep_emitente: e.cep,
    telefone_emitente: digitos(e.telefone),
    inscricao_estadual_emitente: opc(e.ie),
    regime_tributario_emitente: e.regime_tributario,
    ...documento("destinatario", d.documento),
    nome_destinatario: n.ambiente === "homologacao" ? TEXTO_HOMOLOGACAO : d.nome.slice(0, 60),
    logradouro_destinatario: opc(d.logradouro),
    numero_destinatario: opc(d.numero),
    complemento_destinatario: opc(d.complemento),
    bairro_destinatario: opc(d.bairro),
    codigo_municipio_destinatario: opc(d.codigo_ibge),
    municipio_destinatario: opc(d.cidade),
    uf_destinatario: opc(d.uf),
    cep_destinatario: opc(d.cep),
    telefone_destinatario: digitos(d.telefone),
    email_destinatario: opc(d.email),
    indicador_inscricao_estadual_destinatario: d.indicador_ie,
    inscricao_estadual_destinatario: d.indicador_ie === 1 ? digitos(d.ie) : undefined,
    modalidade_frete: 9,
    valor_produtos: n.valor_bruto,
    valor_desconto: n.valor_desconto || undefined,
    valor_total: n.valor_total,
    ...(n.aliquotas.ibs_cbs && !conserto
      ? {
          ibs_valor_total_simples_nacional: soma("ibs_valor_simples_nacional"),
          cbs_valor_total_simples_nacional: soma("cbs_valor_simples_nacional"),
        }
      : {}),
    notas_referenciadas: n.chave_referenciada ? [{ chave_nfe: n.chave_referenciada }] : undefined,
    formas_pagamento: conserto
      ? [{ forma_pagamento: "90", valor_pagamento: 0 }]
      : [
          {
            forma_pagamento: n.forma_pagamento,
            valor_pagamento: n.valor_total,
            // Maquininha separada do sistema.
            tipo_integracao: n.forma_pagamento === "03" || n.forma_pagamento === "04" ? 2 : undefined,
          },
        ],
    informacoes_adicionais_contribuinte: opc(n.informacoes),
    items: itens,
  };
}

export function corpoNfse(n: NotaFiscal) {
  const { emitente: e, destinatario: d, aliquotas: a } = n;
  const base = n.itens[0];
  const descricao = n.itens
    .map((i) => `${i.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${i.unidade} ${i.descricao}`)
    .join("\n");
  const agora = agoraBrasilia();
  return {
    data_emissao: agora,
    data_competencia: agora.slice(0, 10),
    serie_dps: Number(n.serie),
    numero_dps: n.numero,
    emitente_dps: 1,
    codigo_municipio_emissora: Number(e.codigo_ibge),
    cnpj_prestador: e.cnpj,
    inscricao_municipal_prestador: opc(e.im),
    codigo_opcao_simples_nacional: 3,
    regime_tributario_simples_nacional: 1,
    regime_especial_tributacao: 0,
    ...documento("tomador", d.documento),
    razao_social_tomador: d.nome.slice(0, 150),
    // O endereço do tomador é opcional, mas só vale completo.
    ...(d.codigo_ibge && d.cep && d.logradouro && d.numero && d.bairro
      ? {
          codigo_municipio_tomador: Number(d.codigo_ibge),
          cep_tomador: d.cep,
          logradouro_tomador: d.logradouro,
          numero_tomador: d.numero,
          complemento_tomador: opc(d.complemento),
          bairro_tomador: d.bairro,
        }
      : {}),
    telefone_tomador: digitos(d.telefone),
    email_tomador: opc(d.email),
    // Retífica: serviço prestado (e ISS devido) na cidade da empresa.
    codigo_municipio_prestacao: Number(e.codigo_ibge),
    codigo_tributacao_nacional_iss: base.codigo_servico,
    codigo_tributacao_municipal_iss: opc(base.codigo_servico_municipal),
    codigo_nbs: opc(base.nbs),
    descricao_servico: descricao.slice(0, 2000),
    valor_servico: n.valor_bruto,
    desconto_incondicionado: n.valor_desconto || undefined,
    tributacao_iss: 1,
    tipo_retencao_iss: n.iss_retido ? 2 : 1,
    percentual_aliquota_relativa_municipio: n.iss_retido ? a.icms_iss : undefined,
    percentual_total_tributos_simples_nacional: opc(a.efetiva),
    informacoes_complementares: opc(n.informacoes),
    ...(a.ibs_cbs
      ? {
          finalidade_emissao: 0,
          consumidor_final: d.indicador_ie === 1 ? 0 : 1,
          indicador_destinatario: 0,
          codigo_indicador_operacao: opc(base.indicador_operacao),
          ibs_cbs_situacao_tributaria: opc(base.ibs_cbs_cst),
          ibs_cbs_classificacao_tributaria: opc(base.ibs_cbs_classe),
        }
      : {}),
  };
}
