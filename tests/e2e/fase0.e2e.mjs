// Teste ponta a ponta da Fase 0: cadastro, onboarding, empresa, convite,
// papéis, troca de empresa, desativação e logout.
// Requer o app rodando (E2E_BASE_URL) e o Supabase local (npx supabase start).
// Uso: npm run test:e2e
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_KEY) throw new Error("Defina SUPABASE_SERVICE_ROLE_KEY (npx supabase status)");

async function tokenDoConvite(email) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/convites?select=token&aceito_em=is.null&email=eq.${encodeURIComponent(email)}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  const rows = await res.json();
  if (!rows[0]?.token) throw new Error("convite não encontrado no banco");
  return rows[0].token;
}
const sfx = Date.now();
const dono = { nome: 'Ana Dona', email: `ana${sfx}@teste.com`, senha: 'senhaForte123' };
const tec = { nome: 'Carlos Técnico', email: `carlos${sfx}@teste.com`, senha: 'senhaForte456' };
function gerarCnpj() {
  const b = Array.from({ length: 8 }, () => Math.floor(Math.random() * 10)).concat([0, 0, 0, 1]);
  const dv = (arr) => { const p = arr.length === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2];
    const r = arr.reduce((a, n, i) => a + n * p[i], 0) % 11; return r < 2 ? 0 : 11 - r; };
  b.push(dv(b)); b.push(dv(b)); return b.join('');
}
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);

(async () => {
  const browser = await chromium.launch();
  const ctxA = await browser.newContext();
  const a = await ctxA.newPage();
  const erros = [];
  a.on('pageerror', e => erros.push(e.message));

  await a.goto(BASE + '/painel'); await a.waitForLoadState('networkidle');
  step('anônimo em /painel -> ' + new URL(a.url()).pathname);

  await a.goto(BASE + '/cadastro'); await a.waitForLoadState('networkidle');
  await a.fill('#nome', dono.nome); await a.fill('#email', dono.email); await a.fill('#senha', dono.senha);
  await a.click('button[type=submit]');
  await a.waitForURL('**/onboarding');
  step('cadastro -> onboarding');

  // validação de CNPJ inválido
  await a.fill('#nome_fantasia', 'Retífica Teste'); await a.fill('#cnpj', '11.111.111/1111-11');
  await a.click('button[type=submit]');
  await a.getByText('CNPJ inválido').waitFor();
  step('CNPJ inválido bloqueado no formulário');
  await a.fill('#cnpj', gerarCnpj());
  await a.click('button[type=submit]');
  await a.waitForURL('**/painel');
  await a.getByRole('heading', { name: 'Olá, Ana' }).waitFor();
  await shot(a, '01-painel');
  step('empresa criada -> painel');

  await a.goto(BASE + '/configuracoes/empresa'); await a.waitForLoadState('networkidle');
  await a.fill('#cidade', 'Campinas'); await a.fill('#uf', 'sp'); await a.fill('#codigo_ibge', '3509502');
  await a.getByRole('button', { name: 'Salvar' }).click();
  await a.getByText('Dados da empresa salvos.').waitFor();
  await a.reload(); await a.waitForLoadState('networkidle'); await a.waitForFunction(() => document.querySelector('#uf')?.value !== '');
  const uf = await a.inputValue('#uf');
  step('empresa salva, UF = ' + uf);
  await shot(a, '02-empresa');

  await a.goto(BASE + '/configuracoes/usuarios'); await a.waitForLoadState('networkidle');
  await a.fill('#convite-email', tec.email); await a.selectOption('#convite-role', 'tecnico');
  await a.getByRole('button', { name: 'Enviar convite' }).click();
  await a.getByText(`Convite enviado para ${tec.email}.`).waitFor();
  await a.getByText('Convites pendentes').waitFor();
  await shot(a, '03-usuarios');
  step('convite enviado');

  const link = BASE + '/convite/' + (await tokenDoConvite(tec.email));

  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  b.on('pageerror', e => erros.push(e.message));
  await b.goto(link); await b.waitForLoadState('networkidle');
  await b.getByText('Convite para Retífica Teste').waitFor();
  await shot(b, '04-convite');
  await b.click(`text=Criar conta com ${tec.email}`);
  await b.waitForURL('**/cadastro**');
  await b.fill('#nome', tec.nome); await b.fill('#email', tec.email); await b.fill('#senha', tec.senha);
  await b.click('button[type=submit]');
  await b.waitForURL('**/convite/**');
  await b.click('text=Aceitar convite');
  await b.waitForURL('**/painel');
  await b.getByText('Retífica Teste').first().waitFor();
  await b.getByText('Técnico').first().waitFor();
  step('técnico aceitou convite e entrou na Retífica Teste');

  await b.goto(BASE + '/configuracoes/usuarios'); await b.waitForLoadState('networkidle');
  await b.waitForURL('**/painel?erro=sem-permissao');
  step('técnico barrado em Usuários');
  await b.goto(BASE + '/configuracoes/empresa'); await b.waitForLoadState('networkidle');
  const disabled = await b.locator('#cidade').isDisabled() && (await b.getByRole('button', { name: 'Salvar' }).count()) === 0;
  step('técnico vê empresa somente leitura: ' + disabled);

  // Ana cria segunda empresa e troca
  await a.goto(BASE + '/onboarding'); await a.waitForLoadState('networkidle');
  await a.fill('#nome_fantasia', 'Retífica Filial');
  await a.getByRole('button', { name: 'Começar a usar' }).click();
  await a.waitForURL('**/painel');
  await a.locator('select[aria-label="Empresa ativa"] option:checked', { hasText: 'Retífica Filial' }).waitFor({ state: 'attached' });
  const opts = await a.locator('select[aria-label="Empresa ativa"] option').allTextContents();
  step('seletor de empresa: ' + opts.join(' | '));
  await a.goto(BASE + '/configuracoes/usuarios'); await a.waitForLoadState('networkidle');
  const linhas = await a.locator('tbody tr').count();
  step('usuários na Filial: ' + linhas);
  await a.selectOption('select[aria-label="Empresa ativa"]', { label: 'Retífica Teste' });
  await a.waitForURL('**/painel');
  await a.goto(BASE + '/configuracoes/usuarios'); await a.waitForLoadState('networkidle');
  step('usuários na Retífica Teste: ' + await a.locator('tbody tr').count());

  // Ana desativa o técnico
  await a.locator('tbody tr', { hasText: tec.nome }).getByRole('button', { name: 'Desativar' }).click();
  await a.getByText('Usuário desativado.').waitFor();
  await shot(a, '05-desativado');
  await b.goto(BASE + '/painel'); await b.waitForLoadState('networkidle');
  await b.waitForURL(/onboarding|selecionar-empresa/);
  step('técnico desativado foi para ' + new URL(b.url()).pathname);

  // sair
  await a.click('button[aria-label="Sair"]');
  await a.waitForURL('**/login');
  step('logout ok');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos passaram');
  await browser.close();
})().catch(async e => { console.error('FALHOU:', e.message); process.exit(1); });
