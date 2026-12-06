// Teste ponta a ponta da Fase 1c: ficha técnica, Análise Dimensional e
// Diagnóstico com cálculo de resultado, PDF e o restante do fluxo da OS
// até a entrega.
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/1c-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Tânia Técnica', email: `tania${sfx}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG }));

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
  await p.fill('#nome_fantasia', 'Retífica Medidas'); await p.click('button[type=submit]');
  await p.waitForURL('**/painel');

  // Ficha técnica do MWM 4.10
  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de MWM 4.10' }).click();
  await p.waitForURL(/\/configuracoes\/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click();
  await toast(p, 'Ficha padrão criada. Preencha os valores do manual do fabricante.');
  const cil = p.locator('li', { hasText: 'Cilindros · Diâmetro' });
  await cil.waitFor();
  await cil.locator('input[id$="-valor_nominal"]').fill('102,00');
  await cil.locator('input[id$="-minimo"]').fill('101,99');
  await cil.locator('input[id$="-maximo"]').fill('102,03');
  await cil.locator('input[id$="-max_ovalizacao"]').fill('0,02');
  await cil.locator('input[id$="-max_conicidade"]').fill('0,02');
  await cil.getByRole('button', { name: 'Salvar medida' }).click();
  await toast(p, 'Medida salva.');
  const emp = p.locator('li', { hasText: 'Cabeçote · Empenamento' });
  await emp.locator('input[id$="-maximo"]').fill('0,05');
  await emp.locator('input[id$="-minimo"]').fill('0,10');
  await emp.getByRole('button', { name: 'Salvar medida' }).click();
  await p.getByText('Mínimo maior que o máximo').waitFor();
  await emp.locator('input[id$="-minimo"]').fill('');
  await emp.getByRole('button', { name: 'Salvar medida' }).click();
  await toast(p, 'Medida salva.');
  await shot(p, '01-ficha');
  step('ficha padrão criada e tolerâncias preenchidas (com vírgula)');

  // Cliente, motor e OS até a análise
  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Frota Sul'); await p.selectOption('#tipo', 'frotista_pj');
  await p.fill('#cpf_cnpj', '11.222.333/0001-81');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  await p.selectOption('#motor-novo-modelo', { label: 'MWM 4.10' });
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await toast(p, 'Motor cadastrado.');
  await abrir(p, p.url().split('?')[0].replace(BASE, '') + '?aba=os');
  await p.getByRole('link', { name: /Nova OS para MWM 4.10/ }).click();
  await p.waitForURL(/\/os\/nova\?/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const urlOs = p.url();
  await p.getByRole('button', { name: 'Marcar pendentes como recebidos' }).click();
  await p.getByText('(completa)').waitFor();
  await p.setInputFiles('input[type=file]', fotos(4));
  await p.getByTestId('contador-fotos').filter({ hasText: '(4 de 4 obrigatórias)' }).waitFor({ timeout: 30000 });
  await p.getByRole('button', { name: 'Concluir recepção' }).click();
  await p.getByText('Em análise', { exact: true }).first().waitFor();
  step('OS na análise');

  // Análise
  await p.getByRole('link', { name: 'Fazer análise' }).click();
  await p.waitForURL(/\/analise$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Iniciar análise' }).click();
  await toast(p, 'Análise iniciada.');
  await p.getByRole('heading', { name: 'Medições' }).waitFor();
  const leitura = (pos, rotulo) => p.getByLabel(`Diâmetro posição ${pos} ${rotulo}`);
  for (const [r, v] of [['Topo X', '102,00'], ['Topo Y', '102,01'], ['Base X', '102,00'], ['Base Y', '102,00']]) await leitura(1, r).fill(v);
  for (const [r, v] of [['Topo X', '102,05'], ['Topo Y', '102,01'], ['Base X', '102,01'], ['Base Y', '102,01']]) await leitura(2, r).fill(v);
  await leitura(3, 'Topo X').fill('102,00');
  await p.getByRole('button', { name: 'Salvar medições' }).click();
  await p.getByText('Há posições com leituras incompletas. Preencha todas ou deixe todas em branco.').waitFor();
  await leitura(3, 'Topo X').fill('');
  await p.getByLabel('Empenamento posição 1 leitura').first().fill('0,03');
  await p.getByRole('button', { name: 'Salvar medições' }).click();
  await toast(p, 'Medições salvas.');
  const sec = p.locator('section', { hasText: 'Cilindros · Diâmetro' });
  await sec.locator('tr', { hasText: 'Dentro' }).first().waitFor();
  const linha2 = await sec.locator('tbody tr').nth(1).innerText();
  if (!/0,04/.test(linha2) || !/Fora/.test(linha2)) throw new Error('cilindro 2 deveria estar fora com ovalização 0,04: ' + linha2);
  step('medições salvas; ovalização calculada e cilindro 2 fora da tolerância');

  await p.getByRole('button', { name: 'Concluir análise' }).click();
  await toast(p, 'Escreva o diagnóstico antes de concluir');
  await p.fill('#diagnostico', 'Cilindro 2 com ovalização acima do limite. Demais medidas dentro.');
  await p.fill('#recomendacoes', 'Retificar cilindros para 0,25 mm e trocar jogo de pistões.');
  await p.getByRole('button', { name: 'Salvar diagnóstico' }).click();
  await toast(p, 'Diagnóstico salvo.');
  await p.getByRole('button', { name: 'Concluir análise' }).click();
  await toast(p, 'Análise concluída.');
  await p.getByRole('link', { name: 'Baixar PDF' }).waitFor();
  if (!(await leitura(1, 'Topo X').isDisabled())) throw new Error('medições deveriam travar após concluir');
  await shot(p, '02-analise');
  step('diagnóstico exigido; análise concluída e travada');

  const resp = await p.request.get(urlOs + '/analise/pdf');
  const corpo = await resp.body();
  if (resp.status() !== 200 || resp.headers()['content-type'] !== 'application/pdf' || corpo.subarray(0, 4).toString() !== '%PDF') {
    throw new Error(`PDF inválido: ${resp.status()} ${resp.headers()['content-type']}`);
  }
  if (!/analise-dimensional-e-diagnostico-os-00001\.pdf/.test(resp.headers()['content-disposition'] ?? '')) {
    throw new Error('nome do PDF inesperado');
  }
  if (SHOTS) (await import('node:fs')).writeFileSync(`${SHOTS}/1c-analise.pdf`, corpo);
  step(`PDF gerado (${Math.round(corpo.length / 1024)} KB)`);

  // Fluxo até a entrega
  await abrir(p, urlOs.replace(BASE, ''));
  for (const [botao, situacao] of [
    ['Enviar para aprovação', 'Aguardando aprovação'],
    ['Registrar aprovação', 'Aprovada'],
    ['Iniciar execução', 'Em execução'],
  ]) {
    await p.getByRole('button', { name: botao }).click();
    await p.getByText(situacao, { exact: true }).first().waitFor();
    await p.waitForLoadState('networkidle');
  }
  await p.getByText('Etapa atual: Usinagem').waitFor();
  await p.getByRole('button', { name: 'Marcar como pronta' }).click();
  await p.getByText('Pronta', { exact: true }).first().waitFor();
  await p.getByRole('button', { name: 'Registrar entrega' }).click();
  await p.getByText('Entregue', { exact: true }).first().waitFor();
  await p.waitForLoadState('networkidle');
  if (await p.getByRole('button', { name: 'Cancelar OS' }).count()) throw new Error('OS entregue não pode ser cancelada');
  await shot(p, '03-entregue');
  step('OS aprovada, executada e entregue');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 1c passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
