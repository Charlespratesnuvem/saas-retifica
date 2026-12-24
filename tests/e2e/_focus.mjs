// Simulador da Focus NFe para os testes: só as rotas que o app usa. As duas
// bases (homologação e produção) ficam em /homologacao/v2 e /producao/v2.
import http from 'node:http';

export const TOKEN_CONTA = 'token-principal-de-teste-e2e';
const TOKENS = { homologacao: 'token-hml-empresa-e2e-123', producao: 'token-prd-empresa-e2e-123' };

export async function simuladorFocus(porta) {
  const estado = { empresa: null, senhaCertificado: null, hooks: [], notas: new Map(), corpos: {}, recebidas: [], xmls: {}, manifestos: [], perderProximaResposta: false, enviosNfe: 0 };
  let seq = 0;
  let numero = 100;
  const autorizar = (n) => {
    Object.assign(n, { status: 'autorizado' });
    if (n.rota === 'nfe') {
      n.numero = String(++numero);
      const chave = `35261212ABC34501DE3555001${String(numero).padStart(9, '0')}1123456789`; // 44 posições
      Object.assign(n, { serie: '1', status_sefaz: '100', mensagem_sefaz: 'Autorizado o uso da NF-e', chave_nfe: 'NFe' + chave,
        caminho_xml_nota_fiscal: `/arquivos/${n.ref}.xml`, caminho_danfe: `/arquivos/${n.ref}.pdf` });
    } else {
      Object.assign(n, { numero: String(++seq), codigo_verificacao: `NFSE${seq}`, url: 'https://www.nfse.gov.br/consulta', caminho_xml_nota_fiscal: `/arquivos/${n.ref}.xml`, url_danfse: `/arquivos/${n.ref}.pdf` });
    }
  };
  const visao = (n) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== 'rota' && k !== 'corpo'));

  const servidor = http.createServer(async (req, res) => {
    let bruto = '';
    for await (const c of req) bruto += c;
    const url = new URL(req.url, 'http://x');
    const responder = (status, dados, tipo = 'application/json') => { res.writeHead(status, { 'Content-Type': tipo }); res.end(tipo === 'application/json' ? JSON.stringify(dados) : dados); };
    const m = url.pathname.match(/^\/(homologacao|producao)(\/v2)?(\/.*)$/);
    if (!m) return responder(404, {});
    const [, ambiente, , caminho] = m;
    const token = Buffer.from((req.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString().replace(/:$/, '');
    const json = bruto ? JSON.parse(bruto) : null;
    const rota = `${req.method} ${caminho}`;

    if (caminho.startsWith('/empresas')) {
      if (token !== TOKEN_CONTA) return responder(401, { codigo: 'nao_autorizado', mensagem: 'Token inválido' });
      const e = () => ({ id: 77, cnpj: estado.empresa.cnpj, token_producao: TOKENS.producao, token_homologacao: TOKENS.homologacao, certificado_valido_ate: estado.certificado ?? null });
      if (req.method === 'GET') return responder(200, estado.empresa ? [e()] : []);
      if (json.arquivo_certificado_base64) {
        if (json.senha_certificado !== 'senha-certa') return responder(422, { codigo: 'erro_validacao', mensagem: 'Senha do certificado incorreta' });
        estado.certificado = new Date(Date.now() + 200 * 86400e3).toISOString();
      }
      estado.empresa = { ...estado.empresa, ...json };
      return responder(200, e());
    }
    if (token !== TOKENS[ambiente]) return responder(401, { codigo: 'nao_autorizado', mensagem: 'Token inválido' });
    if (rota === 'GET /hooks') return responder(200, estado.hooks.filter((h) => h.ambiente === ambiente));
    if (rota === 'POST /hooks') { const h = { id: `h${++seq}`, ambiente, ...json }; estado.hooks.push(h); return responder(200, h); }
    if (caminho.startsWith('/hooks/')) { estado.hooks = estado.hooks.filter((h) => h.id !== caminho.slice(7)); return responder(200, {}); }
    if (caminho.startsWith('/ncms/')) return caminho.endsWith('00000000') ? responder(404, { codigo: 'nao_encontrado' }) : responder(200, { codigo: caminho.slice(6) });
    if (caminho.startsWith('/arquivos/')) {
      return caminho.endsWith('.pdf') ? responder(200, '%PDF-1.4 teste', 'application/pdf') : responder(200, `<nota arquivo="${caminho}">ção</nota>`, 'application/xml');
    }
    if (rota === 'GET /nfes_recebidas') return responder(200, estado.recebidas.filter((n) => n.versao > Number(url.searchParams.get('versao'))));
    const rec = caminho.match(/^\/nfes_recebidas\/(\w+)(\.xml|\/manifesto)$/);
    if (rec?.[2] === '.xml') return responder(200, estado.xmls[rec[1]], 'application/xml');
    if (rec) {
      estado.manifestos.push({ chave: rec[1], ...json });
      const n = estado.recebidas.find((x) => x.chave_nfe === rec[1]);
      Object.assign(n, { manifestacao_destinatario: json.tipo, nfe_completa: true, versao: n.versao + 1 });
      return responder(200, { status: 'evento_registrado' });
    }

    const nota = caminho.match(/^\/(nfe|nfsen)(?:\/([\w-]+))?(\/carta_correcao)?$/);
    if (!nota) return responder(404, { codigo: 'nao_encontrado', mensagem: 'Rota' });
    const chave = (ref) => `${ambiente}:${ref}`;
    if (req.method === 'POST' && !nota[2]) {
      const ref = url.searchParams.get('ref');
      const atual = estado.notas.get(chave(ref));
      if (atual && atual.status !== 'erro_autorizacao') return responder(422, { codigo: 'nota_existente', mensagem: 'Referência já usada' });
      if (nota[1] === 'nfe') estado.enviosNfe++;
      const n = { ref, rota: nota[1], corpo: json, status: 'processando_autorizacao' };
      estado.notas.set(chave(ref), n);
      if (nota[1] === 'nfe') {
        if (json.items[0].cfop === '5999') { Object.assign(n, { status: 'erro_autorizacao', status_sefaz: '327', mensagem_sefaz: 'Rejeição: CFOP inválido para a operação' }); return responder(200, visao(n)); }
        autorizar(n);
      }
      // A nota chegou, mas a resposta se perdeu.
      if (estado.perderProximaResposta) { estado.perderProximaResposta = false; return responder(500, {}); }
      return responder(nota[1] === 'nfe' ? 201 : 202, visao(n));
    }
    const n = estado.notas.get(chave(nota[2]));
    if (!n || n.rota !== nota[1]) return responder(404, { codigo: 'nao_encontrado', mensagem: 'Nota não encontrada' });
    if (nota[3]) { n.carta = json.correcao; return responder(200, { status: 'autorizado', numero_carta_correcao: 1, caminho_xml_carta_correcao: `/arquivos/${n.ref}-cce.xml` }); }
    if (req.method === 'DELETE') Object.assign(n, { status: 'cancelado', justificativa: json.justificativa, caminho_xml_cancelamento: `/arquivos/${n.ref}-can.xml` });
    return responder(200, visao(n));
  });
  await new Promise((ok, erro) => servidor.once('error', erro).listen(porta, '127.0.0.1', ok));
  return { estado, autorizar, nota: (ambiente, ref) => estado.notas.get(`${ambiente}:${ref}`), fechar: () => servidor.close() };
}
