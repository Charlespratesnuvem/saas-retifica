// Simulador da API de mensagens da Anthropic para os testes: roteiro fixo pela
// pergunta, conferindo o que a API de verdade exige do histórico.
import http from 'node:http';

export const CHAVE = 'sk-ant-teste-e2e-1234567890';
const PENSAMENTO = { type: 'thinking', thinking: '', signature: 'assinatura-e2e' };

export async function simuladorClaude(porta) {
  const estado = { pedidos: [], problemas: [] };
  let seq = 0;
  const servidor = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const c of req) corpo += c;
    const { pathname } = new URL(req.url, 'http://x');
    const responder = (status, dados) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(dados)); };
    const erro = (status, type, message) => responder(status, { type: 'error', error: { type, message } });
    // O SDK manda a chave de API como Bearer.
    if (req.headers.authorization !== `Bearer ${CHAVE}`) return erro(401, 'authentication_error', 'invalid x-api-key');
    if (req.method === 'GET' && pathname.startsWith('/v1/models/')) return responder(200, { type: 'model', id: pathname.split('/').pop(), display_name: 'x', created_at: '2026-01-01T00:00:00Z' });
    if (req.method !== 'POST' || pathname !== '/v1/messages') return erro(404, 'not_found_error', 'rota');

    const j = JSON.parse(corpo);
    estado.pedidos.push(j);
    conferir(j, estado.problemas);
    const mensagem = (content, stop_reason) => responder(200, {
      id: `msg_${++seq}`, type: 'message', role: 'assistant', model: j.model, content, stop_reason, stop_sequence: null,
      usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 500, cache_read_input_tokens: 0 },
    });
    const usarVarias = (chamadas) => mensagem([PENSAMENTO, ...chamadas.map(([name, input]) => ({ type: 'tool_use', id: `toolu_${++seq}`, name, input }))], 'tool_use');
    const usar = (name, input) => usarVarias([[name, input]]);
    const dizer = (text) => mensagem([PENSAMENTO, { type: 'text', text }], 'end_turn');

    const texto = (m) => (typeof m.content === 'string' ? m.content : m.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
    const pergunta = texto(j.messages.filter((m) => m.role === 'user' && texto(m)).at(-1));
    const sistema = texto(j.messages.filter((m) => m.role === 'system').at(-1));
    const hoje = sistema.match(/AAAA-MM-DD: (\d{4}-\d{2}-\d{2})/)?.[1];
    const ultimo = j.messages.at(-1);
    const resultados = ultimo.role === 'user' ? ultimo.content.filter((b) => b.type === 'tool_result') : [];
    const resultado = resultados[0];

    if (/falhe/.test(pergunta)) return erro(400, 'invalid_request_error', 'Falha simulada');
    if (/como está/i.test(pergunta)) {
      if (!resultado) return usar('relatorio', { inicio: hoje, fim: hoje });
      const r = JSON.parse(resultado.content);
      return dizer(`Você recebeu **R$ ${r.financeiro.recebido}** hoje.\n\n- Ver o [financeiro](/financeiro)\n- Não abra [isto](https://exemplo.com/x)`);
    }
    if (/lance a luz/i.test(pergunta)) {
      if (!resultado) return usar('propor_lancar_conta', { tipo: 'pagar', descricao: 'Conta de luz', categoria: 'energia', valor: 321.09, vencimento: hoje });
      // A categoria errada volta como erro e o modelo corrige.
      if (resultado.is_error) return usar('propor_lancar_conta', { tipo: 'pagar', descricao: 'Conta de luz', categoria: 'contas_consumo', valor: 321.09, vencimento: hoje });
      return dizer('Preparei a conta. Falta você confirmar.');
    }
    if (/lance o aluguel/i.test(pergunta)) {
      if (!resultado) return usar('propor_lancar_conta', { tipo: 'pagar', descricao: 'Aluguel do galpão', categoria: 'aluguel', valor: 5000, vencimento: hoje, repetir_meses: 12 });
      return dizer('Confira abaixo.');
    }
    if (/confira tudo/i.test(pergunta)) {
      const mes = { inicio: `${hoje.slice(0, 8)}01`, fim: hoje };
      const dias = { de: mes.inicio, ate: hoje };
      if (!resultado) return usarVarias([
        ['buscar_os', { cliente: 'José, da (Frota)', em_andamento: true, situacao: 'recebida', entrada_de: mes.inicio, entrada_ate: hoje }],
        ['buscar_os', { atrasadas: true }],
        ['detalhar_os', { numero: 1 }],
        ['buscar_contas', { tipo: 'receber', situacao: 'abertas', busca: 'balcao', ...dias, ate: '2099-12-31' }],
        ['buscar_contas', { tipo: 'pagar', situacao: 'pagas', ...dias }],
        ['buscar_clientes', { nome: 'jose', tipo: 'pf' }],
        ['buscar_pecas', { busca: 'pistao', so_para_comprar: true }],
        ['buscar_leads', { busca: 'jose', ...dias }],
        ['vendas_por_origem', mes],
        ['tempos_da_equipe', mes],
        ['buscar_notas', { situacao: 'autorizada', ...dias }],
      ]);
      estado.consultas = resultados.map((r) => (r.is_error ? { erro: r.content } : JSON.parse(r.content)));
      return dizer('Conferi tudo.');
    }
    if (/ajuste tudo/i.test(pergunta)) {
      if (!resultado) return usar('buscar_contas', { tipo: 'receber', situacao: 'abertas' });
      if (!/proposta/.test(resultado.content)) {
        const conta_id = JSON.parse(resultado.content).contas[0].id;
        return usarVarias([
          ['propor_mudar_vencimento', { conta_id, vencimento: '2027-01-15' }],
          ['propor_mudar_previsao_os', { os_numero: 1, previsao: '2027-01-20' }],
          ['propor_avancar_os', { os_numero: 1, para: 'em_analise' }],
          ['propor_baixar_conta', { conta_id, valor: 700, data: hoje, forma: 'pix', restante: 'desconto' }],
        ]);
      }
      return dizer('São quatro propostas.');
    }
    if (/deu certo/i.test(pergunta)) return dizer(/confirmada e executada/.test(sistema) ? 'Sim, a conta foi lançada.' : 'Ainda não.');
    return dizer('Não entendi.');
  });
  await new Promise((ok, falha) => servidor.once('error', falha).listen(porta, '127.0.0.1', ok));
  return { estado, fechar: () => servidor.close() };
}

function conferir(j, problemas) {
  if (j.tool_choice || j.temperature !== undefined) problemas.push('parâmetro que o modelo recusa');
  for (const t of j.tools) if (t.input_schema.type !== 'object') problemas.push(`esquema de ${t.name}`);
  j.messages.forEach((m, i) => {
    const anterior = j.messages[i - 1];
    const proxima = j.messages[i + 1];
    if (i === 0 && m.role !== 'user') problemas.push('primeira mensagem não é do usuário');
    if (m.role === 'system' && (anterior?.role !== 'user' || (proxima && proxima.role !== 'assistant'))) problemas.push('mensagem de sistema fora do lugar');
    if (m.role !== 'assistant') return;
    if (JSON.stringify(m.content[0]) !== JSON.stringify(PENSAMENTO)) problemas.push('raciocínio alterado no histórico');
    for (const b of m.content.filter((x) => x.type === 'tool_use')) {
      if (!proxima?.content.some?.((r) => r.type === 'tool_result' && r.tool_use_id === b.id)) problemas.push('consulta sem resultado');
    }
  });
}
