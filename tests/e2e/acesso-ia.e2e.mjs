// Teste ponta a ponta do Acesso da IA (MCP): um cliente MCP oficial descobre o
// servidor, se registra, pede autorização, consulta tudo e perde o acesso.
import { chromium } from 'playwright';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { criarConta } from './_conta.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const SHOTS = process.env.E2E_SCREENSHOTS;
const RETORNO = 'http://localhost:33418/callback';
const URL_MCP = new URL(BASE + '/api/mcp');
const step = (m) => console.log('•', m);
const exigir = (c, m) => { if (!c) throw new Error(m); };
const dono = { nome: 'Mário Conectado', email: `mario${Date.now()}@teste.com`, senha: 'senhaForte123' };

const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/ia-${n}.png`, fullPage: true });
async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toastLike = (p, re) => p.locator('[data-sonner-toast]').filter({ hasText: re }).first().waitFor();
const enviar = (caminho, corpo, tipo = 'application/json') => fetch(BASE + caminho, {
  method: 'POST', headers: { 'Content-Type': tipo }, body: tipo.includes('json') ? JSON.stringify(corpo) : new URLSearchParams(corpo),
});

/** Guarda em memória o que um aplicativo de IA guardaria. */
function aplicativo() {
  const g = {};
  return {
    g,
    redirectUrl: RETORNO,
    clientMetadata: { client_name: 'Teste e2e', redirect_uris: [RETORNO], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' },
    state: () => 'estado-e2e',
    clientInformation: () => g.cliente,
    saveClientInformation: (c) => { g.cliente = c; },
    tokens: () => g.tokens,
    saveTokens: (t) => { g.tokens = t; },
    redirectToAuthorization: (u) => { g.url = u; },
    saveCodeVerifier: (v) => { g.verificador = v; },
    codeVerifier: () => g.verificador,
  };
}
async function conectar(app) {
  const transporte = new StreamableHTTPClientTransport(URL_MCP, { authProvider: app });
  const cliente = new Client({ name: 'e2e', version: '1.0.0' });
  await cliente.connect(transporte);
  return cliente;
}
/** Abre a tela, decide e devolve os parâmetros que voltariam ao aplicativo. */
async function decidir(p, url, botao) {
  let volta;
  await p.route('http://localhost:33418/**', (r) => { volta = new URL(r.request().url()); return r.fulfill({ body: 'pronto' }); });
  await p.goto(String(url)); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: botao }).click();
  await p.waitForURL('http://localhost:33418/**');
  return volta.searchParams;
}
async function lancar(p, tipo, categoria, descricao, valor) {
  await abrir(p, `/financeiro/novo?tipo=${tipo}`);
  await p.getByLabel('Descrição').fill(descricao);
  await p.getByLabel('Categoria').selectOption(categoria);
  await p.getByLabel(/^Valor/).first().fill(valor);
  await p.getByRole('button', { name: /Lançar|Salvar/ }).click();
  await p.waitForURL(/\/financeiro\/[0-9a-f-]{36}$/);
}
async function abrirOs(p) {
  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'José da Frota'); await p.fill('#cpf_cnpj', '529.982.247-25'); await p.fill('#whatsapp', '(11) 98888-4321');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  await p.selectOption('#motor-novo-modelo', { label: 'Cummins 6BT 5.9' });
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await toastLike(p, 'Motor cadastrado.');
  await abrir(p, p.url().split('?')[0].replace(BASE, '') + '?aba=os');
  await p.getByRole('link', { name: /Nova OS para Cummins/ }).click();
  await p.waitForURL(/\/os\/nova\?/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/);
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  p.setDefaultTimeout(15000);
  const erros = [];
  p.on('pageerror', (e) => { if (p.url().startsWith(BASE)) erros.push(e.message); });
  try {
    step('sem autorização não há consulta, e a descoberta aponta o caminho');
    const r401 = await enviar('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const aponta = /resource_metadata="([^"]+)"/.exec(r401.headers.get('www-authenticate') ?? '')?.[1];
    exigir(r401.status === 401 && aponta, 'esperava 401 com resource_metadata');
    const recurso = await (await fetch(aponta)).json();
    exigir(recurso.resource === String(URL_MCP), `recurso ${recurso.resource}`);
    const as = await (await fetch(recurso.authorization_servers[0] + '/.well-known/oauth-authorization-server')).json();
    exigir(as.code_challenge_methods_supported.includes('S256'), 'PKCE S256');
    const falso = await enviar('/api/mcp', {}); exigir(falso.status === 401, 'corpo vazio');
    const inventado = await fetch(URL_MCP, { method: 'POST', headers: { Authorization: `Bearer ia_${'0'.repeat(64)}` }, body: '{}' });
    exigir(inventado.status === 401, 'token inventado');

    step('site desconhecido não consegue se registrar');
    for (const u of ['https://golpe.example/cb', 'https://claude.ai.golpe.example/cb', 'http://claude.ai/cb', 'https://claude.ai@golpe.example/cb', 'javascript:alert(1)'])
      exigir((await enviar('/api/oauth/registrar', { client_name: 'Claude', redirect_uris: [u] })).status === 400, `aceitou ${u}`);
    exigir((await enviar('/api/oauth/registrar', { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] })).status === 201, 'recusou o Claude');

    step('empresa com uma OS e contas');
    await criarConta(p, BASE, dono);
    await p.fill('#nome_fantasia', 'Retífica Conectada');
    await p.click('button[type=submit]');
    await p.waitForURL('**/painel');
    await abrirOs(p);
    await lancar(p, 'receber', 'venda_avulsa', 'Venda de balcão, fone (11) 97777-1234', '750,00');
    await lancar(p, 'pagar', 'aluguel', 'Aluguel do galpão', '1.000,00');

    step('aplicativo se registra e pede autorização; recusar não conecta');
    const app = aplicativo();
    await conectar(app).then(() => { throw new Error('conectou sem autorização'); }, (e) => { if (!app.g.url) throw e; });
    const recusa = await decidir(p, app.g.url, 'Recusar');
    exigir(recusa.get('error') === 'access_denied' && !recusa.get('code') && recusa.get('state') === 'estado-e2e', 'recusa');

    step('pedido adulterado não mostra o botão de autorizar');
    const trocado = new URL(app.g.url); trocado.searchParams.set('redirect_uri', 'https://golpe.example/cb');
    await p.goto(String(trocado));
    await p.getByRole('alert').filter({ hasText: 'não é aceito' }).waitFor();
    exigir((await p.getByRole('button', { name: 'Autorizar' }).count()) === 0, 'mostrou Autorizar');

    step('sem login passa pela entrada e volta para a autorização');
    const q = await (await browser.newContext()).newPage();
    q.setDefaultTimeout(15000);
    await q.goto(String(app.g.url)); await q.waitForLoadState('networkidle');
    await q.fill('#email', dono.email); await q.fill('#senha', dono.senha);
    await q.click('button[type=submit]');
    await q.getByRole('button', { name: 'Autorizar' }).waitFor();
    await q.getByText('Retífica Conectada').first().waitFor();
    await shot(q, 'autorizar');
    await q.setViewportSize({ width: 390, height: 844 });
    exigir((await q.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, 'autorização passa da largura do celular');

    step('autorizar conecta');
    const volta = await decidir(q, app.g.url, 'Autorizar');
    exigir(volta.get('state') === 'estado-e2e' && volta.get('iss') === as.issuer, 'state e iss');
    const troca = new StreamableHTTPClientTransport(URL_MCP, { authProvider: app });
    await troca.finishAuth(volta);
    exigir(app.g.tokens?.refresh_token, 'sem token de renovação');
    const mcp = await conectar(app);
    const { tools } = await mcp.listTools();
    exigir(tools.length === 15 && tools.every((t) => t.annotations?.readOnlyHint === true && t.description), `ferramentas: ${tools.map((t) => t.name)}`);

    step('todas as consultas respondem com os dados da empresa');
    const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const periodo = { inicio: `${hoje.slice(0, 7)}-01`, fim: `${hoje.slice(0, 7)}-28` > hoje ? `${hoje.slice(0, 7)}-28` : hoje };
    const args = {
      relatorio: periodo, lucro_ou_prejuizo: periodo, lucro_por_os: periodo, analise_de_clientes: { ...periodo, ordem: 'valor' },
      vendas_por_origem: periodo, tempos_da_equipe: periodo, detalhar_os: { numero: 1 }, buscar_contas: { tipo: 'receber', situacao: 'todas' },
    };
    const r = {}; let tudo = '';
    for (const { name } of tools) {
      const saida = await mcp.callTool({ name, arguments: args[name] ?? {} });
      const texto = saida.content[0].text;
      exigir(!saida.isError, `${name}: ${texto}`);
      tudo += texto; r[name] = JSON.parse(texto);
    }
    const conferido = {
      empresa: r.dados_da_empresa.nome_fantasia === 'Retífica Conectada' && r.dados_da_empresa.equipe.owner === 1 && r.dados_da_empresa.cadastros.clientes === 1,
      relatorio: r.relatorio.financeiro.a_receber_total === 750 && r.relatorio.operacao.os_abertas === 1,
      resultado: r.lucro_ou_prejuizo.resultado.lucro_ou_prejuizo === -250 && r.lucro_ou_prejuizo.resultado.despesas_da_empresa.por_categoria.aluguel === 1000,
      lucro_os: r.lucro_por_os.total === 0,
      clientes: r.analise_de_clientes.resumo.clientes_cadastrados === 1 && r.analise_de_clientes.resumo.novos_no_periodo === 1,
      quadro: r.quadro_de_producao.colunas.length === 11,
      os: r.buscar_os.os[0].cliente === 'José da Frota' && r.detalhar_os.numero === 1,
      contas: r.buscar_contas.soma === 750 && /\[telefone\]/.test(r.buscar_contas.contas[0].descricao),
    };
    const errado = Object.keys(conferido).filter((k) => !conferido[k]);
    exigir(errado.length === 0, `resultado errado: ${errado.join(', ')} ${tudo}`);
    for (const dado of [dono.email, '52998224725', '529.982.247-25', '988884321', '98888-4321', '97777-1234'])
      exigir(!tudo.includes(dado), `dado pessoal enviado à IA: ${dado}`);
    exigir(!/\blaudo/i.test(tudo + JSON.stringify(tools)), 'palavra proibida');

    step('erro de uso volta explicado, e quem usa o protocolo de 2025 também conecta');
    const semOs = await mcp.callTool({ name: 'detalhar_os', arguments: { numero: 999 } });
    exigir(semOs.isError && /não existe/.test(semOs.content[0].text), 'OS inexistente');
    const antigo = await fetch(URL_MCP, {
      method: 'POST',
      headers: { Authorization: `Bearer ${app.g.tokens.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'antigo', version: '1' } } }),
    });
    exigir(antigo.status === 200 && (await antigo.text()).includes('gestao-de-retifica'), `initialize: ${antigo.status}`);

    step('o token da IA não abre a API do Supabase');
    if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
      const direto = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/clientes?select=nome`, {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, Authorization: `Bearer ${app.g.tokens.access_token}` },
      });
      exigir(direto.status === 401, `API do Supabase respondeu ${direto.status}`);
    }

    step('renovar troca os tokens');
    const antes = { ...app.g.tokens };
    const nova = await enviar('/api/oauth/token', { grant_type: 'refresh_token', refresh_token: antes.refresh_token, client_id: app.g.cliente.client_id }, 'application/x-www-form-urlencoded');
    exigir(nova.status === 200, `renovar: ${nova.status}`);
    app.g.tokens = await nova.json();
    exigir(app.g.tokens.refresh_token !== antes.refresh_token, 'renovação não foi trocada');
    const ruim = await enviar('/api/oauth/token', { grant_type: 'refresh_token', refresh_token: 'iar_x', client_id: app.g.cliente.client_id }, 'application/x-www-form-urlencoded');
    exigir(ruim.status === 400 && (await ruim.json()).error === 'invalid_grant', 'renovação inválida');

    step('a tela mostra a conexão, e desconectar corta o acesso');
    await abrir(p, '/configuracoes/acesso-ia');
    await p.getByTestId('conexoes').filter({ hasText: 'Autorizada por Mário Conectado' }).filter({ hasText: 'Última consulta em' }).waitFor();
    exigir((await p.getByLabel('Endereço de conexão').inputValue()) === String(URL_MCP), 'endereço');
    await shot(p, 'configuracao');
    await p.setViewportSize({ width: 390, height: 844 });
    exigir((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, 'configuração passa da largura do celular');
    await p.getByRole('button', { name: 'Desconectar' }).click();
    await p.getByRole('button', { name: 'Confirmar' }).click();
    await p.getByText('Nenhuma IA conectada.').waitFor();
    const cortado = await fetch(URL_MCP, { method: 'POST', headers: { Authorization: `Bearer ${app.g.tokens.access_token}` }, body: '{}' });
    exigir(cortado.status === 401, `depois de desconectar respondeu ${cortado.status}`);

    if (erros.length) throw new Error('erros na página: ' + erros.join(' | '));
    console.log('OK acesso da IA');
  } catch (e) {
    await p.screenshot({ path: '/tmp/falha-acesso-ia.png', fullPage: true }).catch(() => {});
    console.error('FALHOU em', p.url(), e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
