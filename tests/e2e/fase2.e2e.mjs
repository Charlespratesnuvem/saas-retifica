// Teste ponta a ponta da Fase 2: lead do formulário público com UTM e do
// webhook, funil acompanhando a OS, orçamento com preço por perfil e peça do
// cliente, aprovação pelo link sem login, perda com motivo e reabertura.
import { chromium } from "playwright";
import { criarConta, incluirItem } from "./_conta.mjs";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const PRODUCAO = Boolean(process.env.E2E_SERVICE_ROLE_KEY);
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/2-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Vera Vendas', email: `vera${sfx}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG }));
// Moeda formatada usa espaço não separável depois de R$.
const reais = (v) => new RegExp('R\\$\\s' + v.replace(/\./g, '\\.'));
const local = (url) => url.replace(/^https?:\/\/[^/]+/, BASE);

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.getByText(t, { exact: true }).first().waitFor();
const cartao = (p, coluna, nome) => p.locator(`section[aria-label="${coluna}"] article[aria-label="${nome}"]`);
async function semLaudo(p, onde) {
  const texto = (await p.locator('body').innerText()).toLowerCase();
  if (/\blaudo/.test(texto)) throw new Error(`a palavra proibida apareceu em ${onde}`);
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const anon = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));
  anon.on('pageerror', (e) => erros.push('público: ' + e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica Vendas'); await p.fill('#telefone', '(11) 4000-5555');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');

  // Ficha técnica para a análise e um serviço com preço por perfil
  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de Cummins 6BT 5.9' }).click();
  await p.waitForURL(/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click();
  await toast(p, 'Ficha padrão criada. Preencha os valores do manual do fabricante.');

  await abrir(p, '/configuracoes/servicos');
  await p.fill('#servico-novo-descricao', 'Retífica de cabeçote completa');
  await p.fill('#servico-novo-preco', '1.200,00');
  await p.fill('#servico-novo-preco_oficina', '1000');
  await p.getByRole('button', { name: 'Cadastrar serviço' }).click();
  await toast(p, 'Serviço cadastrado.');
  await p.locator('tr', { hasText: 'Retífica de cabeçote completa' }).getByText(reais('1.000,00')).waitFor();
  step('serviço com preço de cliente final e de oficina parceira');

  // Links de captação
  await abrir(p, '/configuracoes/vendas');
  const linkForm = await p.inputValue('input[aria-label="Link do formulário"]');
  await p.getByRole('button', { name: 'Mostrar' }).click();
  const token = await p.inputValue('input[aria-label="Token do webhook"]');
  if (!/^[0-9a-f]{48}$/.test(token)) throw new Error('token do webhook inesperado');

  // Formulário público com UTM
  await anon.goto(local(linkForm) + '?utm_source=instagram&utm_medium=anuncio&utm_campaign=diesel-dez');
  await anon.waitForLoadState('networkidle');
  await anon.getByRole('heading', { name: 'Peça o orçamento do seu motor' }).waitFor();
  await anon.fill('#nome', 'Zé da Oficina');
  await anon.fill('#telefone', '(11) 97777-6666');
  await anon.fill('#motor', 'Cummins 6BT do caminhão');
  await anon.fill('#mensagem', 'Motor batendo biela');
  await anon.getByRole('button', { name: 'Quero um orçamento' }).click();
  await anon.getByText('Recebemos o seu contato! Em breve falamos com você pelo WhatsApp.').waitFor();
  step('lead enviado pelo formulário público com UTM');

  // Webhook
  const ruim = await p.request.post(BASE + '/api/webhooks/leads', {
    headers: { Authorization: 'Bearer ' + '0'.repeat(48) }, data: { nome: 'Invasor' },
  });
  if (ruim.status() !== 401) throw new Error('webhook com token errado deveria dar 401, deu ' + ruim.status());
  const bom = await p.request.post(BASE + '/api/webhooks/leads', {
    headers: { Authorization: 'Bearer ' + token },
    data: { nome: 'Frota Rápida', telefone: '+55 21 99999-0000', motor: 'OM 366', canal: 'meta_ads', utm_campaign: 'frotas' },
  });
  if (bom.status() !== 201) throw new Error('webhook deveria criar o lead: ' + bom.status() + ' ' + await bom.text());
  step('webhook recusa token errado e cria lead com token certo');

  await abrir(p, '/vendas');
  await cartao(p, 'Novo lead', 'Zé da Oficina').waitFor();
  await cartao(p, 'Novo lead', 'Frota Rápida').waitFor();
  await shot(p, '01-funil-novos');
  step('os dois leads aparecem em "Novo lead"');

  // Lead → cliente → motor → OS
  await p.getByRole('link', { name: 'Zé da Oficina' }).click();
  await p.waitForURL(/\/vendas\/leads\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const urlLead = p.url();
  await p.locator('dd').getByText('diesel-dez', { exact: true }).waitFor();
  await p.locator('dd').getByText('instagram', { exact: true }).waitFor();
  await p.getByRole('link', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/\/clientes\/novo\?lead=/); await p.waitForLoadState('networkidle');
  if ((await p.inputValue('#nome')) !== 'Zé da Oficina') throw new Error('nome não veio do lead');
  if (!(await p.inputValue('#whatsapp')).includes('97777-6666')) throw new Error('WhatsApp não veio do lead');
  await p.selectOption('#tipo', 'oficina_parceira');
  await p.fill('#cpf_cnpj', '11.222.333/0001-81');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  await p.selectOption('#motor-novo-modelo', { label: 'Cummins 6BT 5.9' });
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await toast(p, 'Motor cadastrado.');
  await abrir(p, p.url().split('?')[0].replace(BASE, '') + '?aba=os');
  await p.getByRole('link', { name: /Nova OS para Cummins/ }).click();
  await p.waitForURL(/\/os\/nova\?/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const urlOs = p.url();
  await p.getByRole('link', { name: 'Funil: Motor recebido' }).waitFor();
  step('lead virou cliente (oficina parceira) e OS; funil em "Motor recebido"');

  await p.getByRole('button', { name: 'Marcar pendentes como recebidos' }).click();
  await p.getByText('(completa)').waitFor();
  await p.setInputFiles('input[type=file]', fotos(4));
  await p.getByTestId('contador-fotos').filter({ hasText: '(4 de 4 obrigatórias)' }).waitFor({ timeout: 30000 });
  await p.getByRole('button', { name: 'Concluir recepção' }).click();
  await p.getByRole('link', { name: 'Funil: Em orçamento' }).waitFor();
  step('recepção concluída; funil em "Em orçamento"');

  // Orçamento: serviço do catálogo com preço de oficina, peça da retífica e peça do cliente
  if (!(await p.getByRole('button', { name: 'Enviar para aprovação' }).isDisabled())) {
    throw new Error('sem análise e sem itens o envio deveria estar bloqueado');
  }
  const opcao = p.locator('#item-catalogo option', { hasText: 'Retífica de cabeçote completa' });
  if (!(await opcao.innerText()).replace(/\s+/g, ' ').includes('R$ 1.000,00')) throw new Error('catálogo sem o preço de oficina');
  await p.selectOption('#item-catalogo', await opcao.getAttribute('value'));
  if ((await p.inputValue('#item-valor')) !== '1.000,00') throw new Error('preço de oficina não foi sugerido');
  await p.getByRole('form', { name: 'Incluir item no orçamento' }).getByRole('button', { name: 'Incluir' }).click();
  await p.getByRole('button', { name: 'Remover Retífica de cabeçote completa' }).waitFor();
  await p.waitForLoadState('networkidle');
  await incluirItem(p, { descricao: 'Jogo de juntas', valor: '350', peca: 'retifica' });
  await incluirItem(p, { descricao: 'Pistões', quantidade: '6', peca: 'cliente' });
  await p.fill('#orc-desconto', '50');
  await p.fill('#orc-prazo', '10');
  await p.getByRole('button', { name: 'Salvar condições' }).click();
  await toast(p, 'Condições do orçamento salvas.');
  await p.getByTestId('total-orcamento').filter({ hasText: reais('1.300,00') }).waitFor();
  await p.getByText('fornecida pelo cliente').waitFor();
  step('orçamento: 1.000 (oficina) + 350 (peça) − 50 = R$ 1.300,00; pistões do cliente sem valor');

  // Análise Dimensional e Diagnóstico
  await p.getByRole('link', { name: 'Fazer análise' }).click();
  await p.waitForURL(/\/analise$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Iniciar análise' }).click();
  await toast(p, 'Análise iniciada.');
  await p.getByLabel('Altura posição 1 leitura').fill('112,5');
  await p.getByRole('button', { name: 'Salvar medições' }).click();
  await toast(p, 'Medições salvas.');
  await p.fill('#diagnostico', 'Cabeçote empenado; bloco e virabrequim dentro da tolerância.');
  await p.getByRole('button', { name: 'Salvar diagnóstico' }).click();
  await toast(p, 'Diagnóstico salvo.');
  await p.getByRole('button', { name: 'Concluir análise' }).click();
  await toast(p, 'Análise concluída.');

  await abrir(p, urlOs.replace(BASE, ''));
  await p.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await p.getByRole('link', { name: 'Funil: Aguardando aprovação' }).waitFor();
  const linkOrc = await p.inputValue('input[aria-label="Link do orçamento"]');
  const wa = await p.getByRole('link', { name: 'Enviar orçamento no WhatsApp' }).getAttribute('href');
  if (!wa?.startsWith('https://wa.me/5511977776666?text=')) throw new Error('WhatsApp do orçamento inesperado: ' + wa);
  if (await p.getByRole('button', { name: 'Remover Jogo de juntas' }).count()) throw new Error('itens deveriam travar após o envio');
  await shot(p, '02-os-orcamento');
  step('orçamento enviado: link público, WhatsApp e itens travados');

  // Cliente aprova pelo link, sem login
  await anon.goto(local(linkOrc)); await anon.waitForLoadState('networkidle');
  await anon.getByRole('heading', { name: 'Orçamento do seu motor, Zé' }).waitFor();
  await anon.getByTestId('total-publico').filter({ hasText: reais('1.300,00') }).waitFor();
  await anon.getByRole('region', { name: 'Peças que você trouxe (sem cobrança)' }).getByText('Pistões').waitFor();
  await anon.getByText('Cabeçote empenado').waitFor();
  await semLaudo(anon, 'orçamento público');
  await shot(anon, '03-orcamento-publico');
  await anon.fill('#nome-aprovacao', 'José da Silva');
  await anon.getByRole('checkbox').check();
  await anon.getByRole('button', { name: 'Aprovar orçamento' }).click();
  await anon.getByTestId('situacao-orcamento').filter({ hasText: 'Orçamento aprovado' }).waitFor();
  if (await anon.getByRole('button', { name: 'Aprovar orçamento' }).count()) throw new Error('botão de aprovar continuou na página');
  step('cliente aprovou pelo link sem login');

  await abrir(p, urlOs.replace(BASE, ''));
  await p.getByText('Aprovada', { exact: true }).first().waitFor();
  const registro = await p.getByTestId('registro-aprovacao').innerText();
  if (!registro.includes('Aprovado pelo cliente no link') || !registro.includes('José da Silva')) {
    throw new Error('registro da aprovação incompleto: ' + registro);
  }
  if (PRODUCAO && !/IP \d/.test(registro)) throw new Error('IP não registrado em produção: ' + registro);
  await p.getByText(/Aprovado pelo cliente no link por José da Silva/).first().waitFor();
  await semLaudo(p, 'página da OS');
  step(`OS aprovada com registro: ${registro}`);

  // Funil e indicadores
  await abrir(p, '/vendas');
  await cartao(p, 'Aprovado', 'Zé da Oficina').getByText(reais('1.300,00')).waitFor();
  await p.getByTestId('ind-Aprovados').filter({ hasText: /^1$/ }).waitFor();
  await p.getByTestId('ind-Valor aprovado').filter({ hasText: reais('1.300,00') }).waitFor();
  step('funil mostra o lead aprovado e os indicadores do mês');

  // Perda com motivo e reabertura
  await p.getByRole('button', { name: 'Marcar Frota Rápida como perdido' }).click();
  await p.getByLabel('Motivo da perda').selectOption({ label: 'Preço alto' });
  await p.getByLabel('Observação da perda').fill('Achou caro pelo telefone');
  await p.getByRole('button', { name: 'Confirmar perda' }).click();
  await toast(p, 'Lead marcado como perdido.');
  await cartao(p, 'Perdido', 'Frota Rápida').getByText('Preço alto · Achou caro pelo telefone').waitFor();
  await cartao(p, 'Perdido', 'Frota Rápida').getByRole('button', { name: 'Reabrir' }).click();
  await toast(p, 'Lead reaberto.');
  await cartao(p, 'Novo lead', 'Frota Rápida').waitFor();
  await shot(p, '04-funil');
  step('lead perdido com motivo e reaberto');

  await abrir(p, urlLead.replace(BASE, ''));
  await p.getByTestId('etapa-lead').filter({ hasText: 'Aprovado' }).waitFor();
  await p.getByText('Aguardando aprovação → Aprovado').waitFor();
  step('histórico do lead mostra todas as etapas');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 2 passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
