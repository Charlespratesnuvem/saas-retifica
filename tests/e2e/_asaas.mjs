// Simulador do Asaas para os testes: só as rotas que o app usa, com as mesmas
// regras que importam (chave no cabeçalho, webhook com token, status).
import http from 'node:http';

export async function simuladorAsaas(porta) {
  const estado = { clientes: [], pagamentos: [], webhooks: [], extrato: [], chamadas: [], falharProximaCriacao: false };
  let seq = 0;
  const servidor = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const c of req) corpo += c;
    const url = new URL(req.url, 'http://x');
    const rota = `${req.method} ${url.pathname}`;
    const json = corpo ? JSON.parse(corpo) : null;
    estado.chamadas.push(rota);
    const responder = (status, dados) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(dados)); };
    if (req.headers.access_token !== '$aact_hmlg_chave_de_teste_e2e') return responder(401, { errors: [{ code: 'invalid_access_token', description: 'Chave inválida' }] });
    if (rota === 'GET /myAccount/accountNumber') return responder(200, { agency: '0001', account: '123456', accountDigit: '7' });
    if (rota === 'GET /customers') return responder(200, { data: estado.clientes.filter((c) => c.cpfCnpj === url.searchParams.get('cpfCnpj')) });
    if (rota === 'POST /customers') { const c = { id: `cus_${++seq}`, ...json }; estado.clientes.push(c); return responder(200, c); }
    if (rota === 'POST /webhooks') { const w = { id: `wh_${++seq}`, ...json }; estado.webhooks.push(w); return responder(200, w); }
    if (rota === 'GET /financialTransactions') {
      const [ini, fim, pular, limite] = ['startDate', 'finishDate', 'offset', 'limit'].map((k) => url.searchParams.get(k));
      const todos = estado.extrato.filter((t) => t.date >= ini && t.date <= fim);
      const data = todos.slice(Number(pular), Number(pular) + Number(limite));
      return responder(200, { object: 'list', hasMore: Number(pular) + data.length < todos.length, totalCount: todos.length, data });
    }
    if (rota === 'GET /payments') return responder(200, { data: estado.pagamentos.filter((p) => p.externalReference === url.searchParams.get('externalReference')) });
    if (rota === 'POST /payments') {
      const id = `pay_${Date.now()}${++seq}`;
      const p = { id, status: 'PENDING', netValue: json.value - 1.99, invoiceUrl: `https://sandbox.asaas.com/i/${id}`, bankSlipUrl: null, deleted: false, ...json };
      estado.pagamentos.push(p);
      // A cobrança foi criada, mas a resposta se perdeu.
      if (estado.falharProximaCriacao) { estado.falharProximaCriacao = false; return responder(500, {}); }
      return responder(200, p);
    }
    const m = url.pathname.match(/^\/payments\/([^/]+)$/);
    const p = m && estado.pagamentos.find((x) => x.id === m[1]);
    if (p && req.method === 'GET') return responder(200, p);
    if (p && req.method === 'DELETE') { p.deleted = true; return responder(200, { id: p.id, deleted: true }); }
    return responder(404, { errors: [{ code: 'not_found', description: 'Não encontrado' }] });
  });
  await new Promise((ok, erro) => servidor.once('error', erro).listen(porta, '127.0.0.1', ok));
  return { estado, fechar: () => servidor.close() };
}
