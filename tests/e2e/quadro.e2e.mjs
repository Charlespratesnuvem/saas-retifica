// Quadro de produção: entrada de serviço já autorizado, falta de peça, volta
// para análise, resposta do cliente, cobrança sem autorização, faturamento e
// entrega pelo quadro.
import { chromium } from 'playwright';
import { criarConta, incluirItem } from './_conta.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/quadro-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const exigir = (ok, msg) => { if (!ok) throw new Error(msg); };
const dono = { nome: 'Quitéria Quadro', email: `quiteria${Date.now()}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG }));

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.locator('[data-sonner-toast]').filter({ hasText: t }).first().waitFor({ timeout: 15000 }).catch(async () => { throw new Error(`esperava "${t}"; na tela: ${await p.locator('[data-sonner-toast]').allInnerTexts()}`); });
const cartao = (p, coluna, os) => p.locator(`section[aria-label="${coluna}"] article[aria-label="${os}"]`);
const reais = (v) => new RegExp('R\\$\\s' + v.replace(/\./g, '\\.'));

/** Da OS em análise até aguardar a autorização do cliente. */
async function analisarEEnviar(p, urlOs, valor) {
  await abrir(p, urlOs + '/analise');
  await p.getByRole('button', { name: 'Iniciar análise' }).click(); await toast(p, 'Análise iniciada.');
  await p.getByLabel('Altura posição 1 leitura').fill('112,5');
  await p.getByRole('button', { name: 'Salvar medições' }).click(); await toast(p, 'Medições salvas.');
  await p.fill('#diagnostico', 'Motor recuperável.');
  await p.getByRole('button', { name: 'Salvar diagnóstico' }).click(); await toast(p, 'Diagnóstico salvo.');
  await p.getByRole('button', { name: 'Concluir análise' }).click(); await toast(p, 'Análise concluída.');
  if (valor) { await abrir(p, urlOs); await incluirItem(p, { descricao: 'Retífica completa', valor }); }
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica do Quadro'); await p.fill('#telefone', '(11) 4000-1234');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');
  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de Cummins 6BT 5.9' }).click();
  await p.waitForURL(/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click(); await toast(p, 'Ficha padrão criada');

  await abrir(p, '/configuracoes/servicos');
  for (const [servico, valor] of [['Lavagem química', '80'], ['Análise Dimensional e Diagnóstico', '120']]) {
    await p.getByRole('button', { name: `Editar ${servico}` }).click();
    await p.locator('tr').getByLabel('Cliente final (R$)').fill(valor);
    await p.getByRole('button', { name: 'Salvar serviço' }).click(); await toast(p, 'Serviço atualizado.');
    await p.getByRole('button', { name: `Editar ${servico}` }).waitFor(); await p.waitForLoadState('networkidle');
  }

  // Configuração recusa prazo sem sentido
  await abrir(p, '/configuracoes/quadro');
  await p.fill('#dias_decisao', '5'); await p.getByRole('button', { name: 'Salvar' }).click();
  await toast(p, 'O prazo para decidir precisa ser maior');
  await shot(p, '01-configuracao');
  step('serviços cobrados sem autorização com preço; prazo inválido recusado');

  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Carlos Caminhoneiro'); await p.fill('#cpf_cnpj', '529.982.247-25'); await p.fill('#whatsapp', '(11) 98888-7777');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  await p.selectOption('#motor-novo-modelo', { label: 'Cummins 6BT 5.9' });
  await p.getByRole('button', { name: 'Cadastrar motor' }).click(); await toast(p, 'Motor cadastrado.');
  await abrir(p, p.url().split('?')[0].replace(BASE, '') + '?aba=os');
  const novaOs = (await p.getByRole('link', { name: /Nova OS para Cummins/ }).getAttribute('href'));

  // Serviço já autorizado
  await abrir(p, novaOs);
  await p.getByLabel('Sim, já veio com o serviço definido').check();
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.getByText('Tire ou escolha pelo menos 1 foto da peça').waitFor();
  await p.setInputFiles('#aut-fotos', fotos(1));
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.getByText('Informe quem autorizou').waitFor();
  await p.selectOption('#aut-servico-0', { label: 'Plaina de cabeçote' });
  await p.fill('#aut-valor-0', '150,00');
  await p.fill('#aut-nome', 'Carlos'); await p.selectOption('#aut-canal', 'whatsapp');
  await p.fill('#numero_externo', '4521');
  await shot(p, '02-entrada-autorizada');
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const os1 = p.url().replace(BASE, '');
  await p.getByText(/Entrou já autorizado por Carlos pelo WhatsApp/).waitFor();
  await abrir(p, '/producao');
  await cartao(p, 'Usinagem', 'OS 00001').getByText('Na fila').waitFor();
  await cartao(p, 'Usinagem', 'OS 00001').getByText('Master Key 4521').waitFor();
  exigir(!(await p.locator('section[aria-label="Montagem"]').count()), 'Montagem deveria nascer desligada');
  step('serviço já autorizado entra com foto e vai direto para a fila da usinagem');

  await abrir(p, '/os?q=4521');
  await p.getByRole('link', { name: 'OS 00001' }).waitFor();
  await abrir(p, novaOs);
  await p.fill('#numero_externo', '4521'); await p.getByRole('button', { name: 'Abrir OS' }).click();
  await toast(p, 'Já existe uma OS com o número 4521 do Master Key');
  step('acha a OS pelo número do Master Key e não deixa repetir');

  // Falta de peça
  await abrir(p, '/producao');
  await cartao(p, 'Usinagem', 'OS 00001').getByRole('button', { name: 'Falta peça' }).click();
  await p.getByLabel('Qual peça falta?').fill('Jogo de juntas');
  await p.getByRole('button', { name: 'Marcar', exact: true }).click();
  await cartao(p, 'Aguardando peças', 'OS 00001').getByText(/Falta: Jogo de juntas/).waitFor();
  await cartao(p, 'Aguardando peças', 'OS 00001').getByRole('button', { name: 'Peça chegou' }).click();
  await cartao(p, 'Usinagem', 'OS 00001').waitFor();
  step('falta de peça vai para Aguardando peças e volta quando chega');

  // Precisou de análise
  await abrir(p, os1);
  await p.getByRole('button', { name: 'Precisa de análise' }).click();
  await p.getByLabel('Por que precisa de análise?').fill('Apareceu trinca');
  await p.getByRole('button', { name: 'Voltar para análise' }).click(); await toast(p, 'A OS voltou para a análise.');
  await abrir(p, '/producao');
  await cartao(p, 'Lavação', 'OS 00001').waitFor();
  await p.getByRole('button', { name: 'Avançar OS 00001 para Diagnóstico' }).click();
  await cartao(p, 'Diagnóstico', 'OS 00001').waitFor(); await p.waitForLoadState('networkidle');
  step('o autorizado que precisa de análise volta para a Lavação');

  await analisarEEnviar(p, os1, null);
  await abrir(p, '/producao');
  await cartao(p, 'Orçamento', 'OS 00001').getByRole('button', { name: 'Enviar ao cliente' }).click();
  await cartao(p, 'Aguardando autorização', 'OS 00001').waitFor();

  // Cliente autoriza por telefone
  await abrir(p, os1);
  await p.getByTestId('sem-autorizacao').getByText(reais('200,00')).waitFor();
  await p.getByLabel('O que o cliente respondeu').selectOption('vai_pensar');
  await p.getByRole('button', { name: 'Registrar', exact: true }).click(); await toast(p, 'Ligação registrada.');
  await p.getByLabel('Ligações').getByText('Vai pensar').waitFor(); await p.waitForLoadState('networkidle');
  await p.getByLabel('O que o cliente respondeu').selectOption('autorizou');
  await p.getByRole('button', { name: 'Registrar', exact: true }).click(); await toast(p, 'Autorização registrada');
  await p.getByText(/Aprovação registrada por telefone/).waitFor();
  step('ligações ficam registradas e a autorização por telefone libera a OS');

  // Segunda OS, completa, que o cliente recusa
  await abrir(p, novaOs);
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const os2 = p.url().replace(BASE, '');
  await abrir(p, '/producao');
  await p.getByTestId('aviso-entradas').getByText(/1 OS na recepção/).waitFor();
  await abrir(p, os2);
  await p.getByRole('button', { name: 'Marcar pendentes como recebidos' }).click(); await p.getByText('(completa)').waitFor();
  await p.setInputFiles('input[type=file]', fotos(4));
  await p.getByTestId('contador-fotos').filter({ hasText: '(4 de 4 obrigatórias)' }).waitFor({ timeout: 30000 });
  await p.getByRole('button', { name: 'Concluir recepção' }).click();
  await p.getByText('Em análise', { exact: true }).first().waitFor();
  await analisarEEnviar(p, os2, '2500');
  await p.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await p.getByText('Aguardando aprovação', { exact: true }).first().waitFor(); await p.waitForLoadState('networkidle');

  const anon = await (await browser.newContext()).newPage();
  anon.on('pageerror', (e) => erros.push('link: ' + e.message));
  const link = await p.inputValue('input[aria-label="Link do orçamento"]');
  await anon.goto(link.replace(/^https?:\/\/[^/]+/, BASE)); await anon.waitForLoadState('networkidle');
  await anon.getByTestId('sem-autorizacao').getByText(reais('200,00')).waitFor();
  await shot(anon, '03-link-orcamento');

  await p.getByLabel('O que o cliente respondeu').selectOption('recusou');
  await p.getByLabel('Motivo da recusa').fill('Achou caro');
  await p.getByRole('button', { name: 'Registrar', exact: true }).click(); await toast(p, 'Recusa registrada');
  await abrir(p, '/painel');
  await p.getByTestId('ligar-hoje').getByText('decidir').waitFor();
  await abrir(p, '/producao/ligar');
  await p.getByRole('group', { name: 'OS 00002' }).getByText(/Cliente não autorizou: Achou caro/).waitFor();
  await shot(p, '04-ligar-hoje');
  await p.getByRole('link', { name: 'Encerrar e cobrar lavação e análise' }).click();
  await p.waitForURL(/#autorizacao$/); await p.waitForLoadState('networkidle');
  exigir((await p.inputValue('#nao-autorizada-motivo')) === 'Achou caro', 'o motivo da recusa deveria vir preenchido');
  await shot(p, '05-encerrar');
  await p.getByRole('button', { name: 'Encerrar orçamento' }).click(); await toast(p, 'A OS está pronta para faturar');
  await p.getByTestId('nao-autorizada').getByText(reais('2.500,00')).waitFor();
  await p.getByTestId('financeiro-os').getByText(/falta receber R\$\s200,00/).waitFor();
  await abrir(p, '/producao');
  await cartao(p, 'Pronto, a faturar', 'OS 00002').getByText('Não autorizado').waitFor();
  await shot(p, '06-quadro');
  await anon.reload(); await anon.getByText('Este orçamento foi encerrado sem autorização').waitFor();
  step('recusado cobra só lavação e análise e aparece em Pronto, a faturar');

  await cartao(p, 'Pronto, a faturar', 'OS 00002').getByRole('link', { name: 'Faturar' }).click();
  await p.waitForURL(/#faturar$/); await p.waitForLoadState('networkidle');
  await p.getByLabel('Emitir as notas fiscais agora').uncheck();
  await p.getByRole('button', { name: 'Faturar OS' }).click(); await toast(p, 'OS faturada.');
  await abrir(p, '/producao');
  await cartao(p, 'Faturado, a retirar', 'OS 00002').getByRole('button', { name: 'Entregar' }).click();
  await p.locator('article[aria-label="OS 00002"]').waitFor({ state: 'detached' });
  step('faturada vai para a retirada e sai do quadro na entrega');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos do quadro passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
