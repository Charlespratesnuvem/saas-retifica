// Teste ponta a ponta da Fase 1d: Kanban de chão de fábrica (regras, retrabalho,
// expedição), relatório de tempos e portal público do cliente.
import { chromium } from "playwright";
import { criarConta, incluirItem } from "./_conta.mjs";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/1d-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Paulo Produção', email: `paulo${sfx}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG }));

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.getByText(t, { exact: true }).first().waitFor();
const coluna = (p, nome) => p.locator(`section[aria-label="${nome}"]`);

async function emColuna(p, nome, os = 'OS 00001') {
  await coluna(p, nome).locator(`article[aria-label="${os}"]`).waitFor();
}

async function avancar(p, destino) {
  await p.getByRole('button', { name: `Avançar OS 00001 para ${destino}` }).click();
  await emColuna(p, destino);
  await p.waitForLoadState('networkidle');
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica Fábrica'); await p.fill('#telefone', '(11) 4000-1234');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');

  await abrir(p, '/configuracoes/quadro');
  await p.getByLabel('Desmontagem, antes da Lavação').check();
  await p.getByLabel('Montagem, entre a Usinagem e a Conferência').check();
  await p.getByRole('button', { name: 'Salvar' }).click();
  await toast(p, 'Quadro atualizado.');
  step('etapas opcionais ligadas');

  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de Cummins 6BT 5.9' }).click();
  await p.waitForURL(/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click();
  await toast(p, 'Ficha padrão criada. Preencha os valores do manual do fabricante.');

  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Carlos Caminhoneiro'); await p.fill('#cpf_cnpj', '529.982.247-25');
  await p.fill('#whatsapp', '(11) 98888-7777');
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
  const linkPortal = await p.inputValue('input[aria-label="Link de acompanhamento"]');
  const wa = await p.getByRole('link', { name: 'Enviar no WhatsApp' }).getAttribute('href');
  if (!wa?.startsWith('https://wa.me/5511988887777?text=')) throw new Error('link do WhatsApp inesperado: ' + wa);
  await p.getByRole('button', { name: 'Marcar pendentes como recebidos' }).click();
  await p.getByText('(completa)').waitFor();
  await p.setInputFiles('input[type=file]', fotos(4));
  await p.getByTestId('contador-fotos').filter({ hasText: '(4 de 4 obrigatórias)' }).waitFor({ timeout: 30000 });
  await p.getByRole('button', { name: 'Concluir recepção' }).click();
  await p.getByText('Em análise', { exact: true }).first().waitFor();
  step('OS em análise; link de acompanhamento e WhatsApp prontos');

  // Portal sem login
  const anon = await (await browser.newContext()).newPage();
  anon.on('pageerror', (e) => erros.push('portal: ' + e.message));
  await anon.goto(linkPortal.replace(/^https?:\/\/[^/]+/, BASE)); await anon.waitForLoadState('networkidle');
  await anon.getByRole('heading', { name: 'Olá, Carlos! Acompanhe o seu motor' }).waitFor();
  await anon.getByTestId('situacao').filter({ hasText: 'Em análise · Desmontagem' }).waitFor();
  if (await anon.locator('img').count()) throw new Error('portal mostrou foto não liberada');
  await anon.getByText('Caminhoneiro').count().then((n) => { if (n) throw new Error('portal mostrou o sobrenome'); });
  step('portal abre sem login, mostra a etapa e esconde fotos não liberadas');

  // Kanban na análise
  await abrir(p, '/producao');
  await emColuna(p, 'Desmontagem');
  await avancar(p, 'Lavação');
  await avancar(p, 'Diagnóstico');
  if (await p.getByRole('button', { name: /^Avançar OS 00001/ }).count()) {
    throw new Error('sem aprovação o cartão não pode ir para a usinagem');
  }
  step('Kanban: desmontagem → lavagem → análise; usinagem bloqueada sem aprovação');

  // Foto liberada aparece no portal
  await abrir(p, urlOs.replace(BASE, ''));
  await p.setInputFiles('input[type=file]', fotos(1));
  await p.getByText('Nenhuma foto do processo ainda.').waitFor({ state: 'detached', timeout: 30000 });
  await p.getByLabel('Mostrar ao cliente').last().check();
  await toast(p, 'Foto liberada para o cliente.');
  await anon.reload(); await anon.waitForLoadState('networkidle');
  await anon.locator('img').first().waitFor();
  if ((await anon.locator('img').count()) !== 1) throw new Error('portal deveria mostrar só a foto liberada');
  await anon.locator('li', { hasText: 'Diagnóstico (agora)' }).first().waitFor();
  step('foto liberada aparece no portal');

  // Análise e aprovação
  await p.getByRole('link', { name: 'Fazer análise' }).click();
  await p.waitForURL(/\/analise$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Iniciar análise' }).click();
  await toast(p, 'Análise iniciada.');
  await p.getByLabel('Altura posição 1 leitura').fill('112,5');
  await p.getByRole('button', { name: 'Salvar medições' }).click();
  await toast(p, 'Medições salvas.');
  await p.fill('#diagnostico', 'Motor em condições de retífica completa.');
  await p.getByRole('button', { name: 'Salvar diagnóstico' }).click();
  await toast(p, 'Diagnóstico salvo.');
  await p.getByRole('button', { name: 'Concluir análise' }).click();
  await toast(p, 'Análise concluída.');
  await abrir(p, urlOs.replace(BASE, ''));
  await incluirItem(p, { descricao: 'Retífica completa', valor: '2500' });
  await p.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await p.getByText('Aguardando aprovação', { exact: true }).first().waitFor();
  await p.getByRole('button', { name: 'Registrar aprovação' }).click();
  await p.getByText('Aprovada', { exact: true }).first().waitFor();
  step('análise concluída e orçamento aprovado');

  // Kanban na execução, com retrabalho
  await abrir(p, '/producao');
  await emColuna(p, 'Usinagem');
  await coluna(p, 'Usinagem').getByText('Na fila').waitFor();
  await p.getByRole('button', { name: 'Começar OS 00001' }).click();
  await coluna(p, 'Usinagem').getByText('Na fila').waitFor({ state: 'detached' });
  await p.waitForLoadState('networkidle');
  await avancar(p, 'Montagem');
  await p.getByRole('button', { name: 'Voltar OS 00001 para Usinagem' }).click();
  await emColuna(p, 'Usinagem');
  await coluna(p, 'Usinagem').getByText('Retrabalho').waitFor();
  await p.waitForLoadState('networkidle');
  await avancar(p, 'Montagem');
  await avancar(p, 'Conferência');
  await avancar(p, 'Pronto, a faturar');
  await coluna(p, 'Pronto, a faturar').getByText('A receber', { exact: true }).waitFor();
  await shot(p, '01-kanban');
  step('Kanban: usinagem → montagem → volta (retrabalho) → conferência → pronto, a faturar');

  await anon.reload(); await anon.waitForLoadState('networkidle');
  await anon.getByTestId('situacao').filter({ hasText: 'Pronta · Pronto' }).waitFor();
  await anon.getByText('Seu motor está pronto para retirada.').waitFor();
  await shot(anon, '02-portal');
  step('portal mostra o motor pronto');

  await abrir(p, urlOs.replace(BASE, ''));
  await p.getByRole('button', { name: 'Registrar entrega' }).click();
  await p.getByText('Entregue', { exact: true }).first().waitFor();
  await p.getByRole('cell', { name: /Montagem/ }).first().waitFor();
  await abrir(p, '/producao');
  await coluna(p, 'Pronto, a faturar').getByText('Já entregue').waitFor();
  await abrir(p, urlOs.replace(BASE, ''));
  await p.getByLabel('Emitir as notas fiscais agora').uncheck();
  await p.getByRole('button', { name: 'Faturar OS' }).click();
  await p.getByText('OS faturada.').first().waitFor();
  await abrir(p, '/producao');
  if (await p.locator('article[aria-label="OS 00001"]').count()) throw new Error('OS entregue e faturada continua no quadro');
  step('entregue sem faturar fica no quadro; faturada, sai');

  await abrir(p, '/producao/relatorio');
  await p.getByRole('heading', { name: 'Paulo Produção' }).waitFor();
  const usinagem = await p.locator('tr', { hasText: 'Usinagem' }).innerText();
  if (!/\b2\b/.test(usinagem) || !/\b1\b/.test(usinagem)) throw new Error('relatório deveria ter 2 passagens e 1 retrabalho na usinagem: ' + usinagem);
  await shot(p, '03-relatorio');
  step('relatório de tempos por operador e etapa, com retrabalho');

  await anon.goto(BASE + '/p/os/' + 'f'.repeat(48)); await anon.waitForLoadState('networkidle');
  await anon.getByText('Link de acompanhamento inválido').waitFor();
  step('token inválido mostra aviso');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 1d passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
