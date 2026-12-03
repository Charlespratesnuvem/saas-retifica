// Teste ponta a ponta da Fase 1b: abertura da OS, conferência e fotos da
// recepção (com upload real ao Storage), fluxo de situação até a entrega e
// cancelamento. Requer o app rodando e o Supabase local com Storage.
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/1b-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Otávio Oficina', email: `otavio${sfx}@teste.com`, senha: 'senhaForte123' };
// PNG 1x1 válido: o navegador decodifica, comprime e envia como JPEG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `foto${i}.png`, mimeType: 'image/png', buffer: PNG }));

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.getByText(t, { exact: true }).first().waitFor();

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await abrir(p, '/cadastro');
  await p.fill('#nome', dono.nome); await p.fill('#email', dono.email); await p.fill('#senha', dono.senha);
  await p.click('button[type=submit]');
  await p.waitForURL('**/onboarding'); await p.waitForLoadState('networkidle');
  await p.fill('#nome_fantasia', 'Retífica OS'); await p.click('button[type=submit]');
  await p.waitForURL('**/painel');

  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Maria Motores'); await p.fill('#cpf_cnpj', '111.444.777-35');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  await p.selectOption('#motor-novo-modelo', { label: 'MWM 4.10' });
  await p.fill('#motor-novo-numero_motor', 'MWM-777');
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await toast(p, 'Motor cadastrado.');
  const urlCliente = p.url().split('?')[0];
  step('empresa, cliente e motor prontos');

  // Abertura pela busca de cliente
  await abrir(p, '/os/nova');
  await p.fill('#busca-cliente', 'maria');
  await p.getByRole('button', { name: /Maria Motores/ }).click();
  await p.getByTestId('cliente-escolhido').waitFor();
  await p.waitForFunction(() => document.querySelector('#motor_id')?.value !== '');
  await p.fill('#relato_cliente', 'Fumaça azul e consumo de óleo');
  await p.fill('#km_motor', '250.000');
  await p.fill('#previsao_entrega', '2026-12-20');
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('heading', { name: /OS 00001/ }).waitFor();
  const urlOs = p.url();
  step('OS 00001 aberta pelo assistente');

  const concluir = p.getByRole('button', { name: 'Concluir recepção' });
  if (!(await concluir.isDisabled())) throw new Error('recepção deveria estar bloqueada');
  step('recepção bloqueada sem conferência e fotos');

  // Conferência
  await p.getByRole('button', { name: 'Marcar pendentes como recebidos' }).click();
  await toast(p, 'Itens pendentes marcados como recebidos.');
  await p.getByRole('group', { name: 'Turbina' }).getByRole('button', { name: 'Não veio' }).click();
  await p.getByText('(completa)').waitFor();
  await p.waitForLoadState('networkidle');
  step('checklist conferido (turbina não veio)');

  // Fotos: 4 enviadas, 1 removida, 1 reenviada
  await p.setInputFiles('input[type=file]', fotos(4));
  await p.getByTestId('contador-fotos').filter({ hasText: '(4 de 4 obrigatórias)' }).waitFor({ timeout: 30000 });
  const carregou = await p.locator('ul img').first().evaluate((img) => img.complete && img.naturalWidth > 0 ||
    new Promise((r) => { img.onload = () => r(img.naturalWidth > 0); img.onerror = () => r(false); }));
  if (!carregou) throw new Error('foto não carregou pela URL assinada');
  await p.getByRole('button', { name: 'Remover' }).first().click();
  await p.getByTestId('contador-fotos').filter({ hasText: '(3 de 4 obrigatórias)' }).waitFor();
  if (!(await concluir.isDisabled())) throw new Error('com 3 fotos a recepção deveria estar bloqueada');
  await p.setInputFiles('input[type=file]', fotos(1));
  await p.getByTestId('contador-fotos').filter({ hasText: '(4 de 4 obrigatórias)' }).waitFor({ timeout: 30000 });
  await shot(p, '01-recepcao');
  step('fotos comprimidas, enviadas ao Storage e exibidas; remoção ok');

  await concluir.click();
  await toast(p, 'Situação da OS atualizada.');
  await p.getByText('Em análise', { exact: true }).first().waitFor();
  if (await p.getByRole('button', { name: 'Remover' }).count()) throw new Error('fotos da recepção ainda removíveis');
  if (!(await p.getByRole('group', { name: 'Bloco' }).getByRole('button', { name: 'Veio', exact: true }).isDisabled())) {
    throw new Error('checklist deveria travar após a recepção');
  }
  step('recepção concluída; checklist e fotos da recepção travados');

  for (const [botao, situacao] of [
    ['Enviar para aprovação', 'Aguardando aprovação'],
    ['Registrar aprovação', 'Aprovada'],
    ['Iniciar execução', 'Em execução'],
  ]) {
    await p.getByRole('button', { name: botao }).click();
    await p.getByText(situacao, { exact: true }).first().waitFor();
    await p.waitForLoadState('networkidle');
  }
  await p.getByText('Etapa atual: Desmontagem').waitFor();
  await p.setInputFiles('input[type=file]', fotos(1));
  await p.getByText('Desmontagem', { exact: true }).last().waitFor({ timeout: 30000 });
  await p.getByLabel('Mostrar ao cliente').last().check();
  await toast(p, 'Foto liberada para o cliente.');
  step('aprovada, em execução, foto da desmontagem liberada ao cliente');

  await p.getByRole('button', { name: 'Marcar como pronta' }).click();
  await p.getByText('Pronta', { exact: true }).first().waitFor();
  await p.getByRole('button', { name: 'Registrar entrega' }).click();
  await p.getByText('Entregue', { exact: true }).first().waitFor();
  await p.waitForLoadState('networkidle');
  if (await p.getByRole('button', { name: 'Cancelar OS' }).count()) throw new Error('OS entregue não pode ser cancelada');
  await shot(p, '02-entregue');
  step('OS entregue');

  // Segunda OS a partir do cliente, cancelada com motivo
  await abrir(p, urlCliente.replace(BASE, '') + '?aba=os');
  await p.getByRole('link', { name: 'OS 00001' }).waitFor();
  await p.getByRole('link', { name: /Nova OS para MWM 4.10/ }).click();
  await p.waitForURL(/\/os\/nova\?cliente=/); await p.waitForLoadState('networkidle');
  await p.getByTestId('cliente-escolhido').waitFor();
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('heading', { name: /OS 00002/ }).waitFor();
  await p.getByRole('button', { name: 'Cancelar OS' }).click();
  await p.fill('input[aria-label="Motivo do cancelamento"]', 'Cliente levou para outra retífica');
  await p.getByRole('button', { name: 'Confirmar cancelamento' }).click();
  await p.getByText('Cancelada: Cliente levou para outra retífica').waitFor();
  step('OS 00002 aberta pelo cliente e cancelada com motivo');

  // Lista
  await abrir(p, '/os');
  await p.getByText('Nenhuma OS em aberto.').waitFor();
  await abrir(p, '/os?status=todas');
  await p.getByText('2 OS').waitFor();
  await abrir(p, '/os?status=todas&q=1');
  await p.getByText('1 OS').waitFor();
  await abrir(p, '/os?status=todas&q=maria');
  await p.getByText('2 OS').waitFor();
  await shot(p, '03-lista');
  step('lista filtra por situação, número e cliente');

  await p.goto(urlOs);
  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 1b passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
