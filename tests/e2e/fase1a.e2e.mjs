// Teste ponta a ponta da Fase 1a: clientes, contatos, motores e modelos de motor.
// Requer o app rodando (E2E_BASE_URL) e o Supabase local (npx supabase start).
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/1a-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Rita Recepção', email: `rita${sfx}@teste.com`, senha: 'senhaForte123' };

async function abrir(p, caminho) {
  await p.goto(BASE + caminho);
  await p.waitForLoadState('networkidle');
}

async function esperarToast(p, texto) {
  await p.getByText(texto, { exact: true }).first().waitFor();
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  // Conta e empresa nova
  await abrir(p, '/cadastro');
  await p.fill('#nome', dono.nome); await p.fill('#email', dono.email); await p.fill('#senha', dono.senha);
  await p.click('button[type=submit]');
  await p.waitForURL('**/onboarding'); await p.waitForLoadState('networkidle');
  await p.fill('#nome_fantasia', 'Retífica Clientes');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');
  step('empresa criada');

  // Lista vazia
  await abrir(p, '/clientes');
  await p.getByText('Nenhum cliente cadastrado ainda.').waitFor();
  step('lista de clientes vazia');

  // Novo cliente PF: CPF inválido é bloqueado
  await p.getByRole('link', { name: 'Novo cliente' }).click();
  await p.waitForURL('**/clientes/novo'); await p.waitForLoadState('networkidle');
  await p.fill('#nome', 'João da Silva');
  await p.fill('#cpf_cnpj', '529.982.247-24');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.getByText('CPF inválido').waitFor();
  step('CPF inválido bloqueado');

  await p.fill('#cpf_cnpj', '529.982.247-25');
  await p.fill('#whatsapp', '(19) 99999-0000');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/\/clientes\/[0-9a-f-]+\?aba=motores/); await p.waitForLoadState('networkidle');
  await esperarToast(p, 'Cliente cadastrado.');
  const urlJoao = p.url().split('?')[0];
  step('cliente PF cadastrado, aberto na aba Motores');

  // Motor do catálogo
  await p.selectOption('#motor-novo-modelo', { label: 'Mercedes-Benz OM 366' });
  await p.fill('#motor-novo-numero_motor', '366911-10-123456');
  await p.fill('#motor-novo-placa', 'abc-1234');
  await p.fill('#motor-novo-km_atual', '350000');
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await esperarToast(p, 'Motor cadastrado.');
  await p.locator('li', { hasText: 'Mercedes-Benz OM 366' }).first().waitFor();
  await p.getByText('Placa ABC-1234').waitFor();
  step('motor do catálogo cadastrado');

  // Motor sem modelo exige descrição
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await p.getByText('Escolha um modelo ou descreva o motor').waitFor();
  await p.fill('#motor-novo-descricao', 'AP 1.8 a álcool');
  await p.fill('#motor-novo-placa', 'XYZ9999X');
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await p.getByText('Placa inválida').waitFor();
  await p.fill('#motor-novo-placa', 'BRA2E19');
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await esperarToast(p, 'Motor cadastrado.');
  await p.getByText('AP 1.8 a álcool').waitFor();
  step('motor descrito cadastrado; placa inválida bloqueada');

  // Editar motor
  await p.getByRole('button', { name: 'Editar Mercedes-Benz OM 366' }).click();
  const km = p.locator('input[id$="-km_atual"]').first();
  await km.fill('351200');
  await p.getByRole('button', { name: 'Salvar motor' }).click();
  await esperarToast(p, 'Motor atualizado.');
  await p.getByText('351.200 km').waitFor();
  await shot(p, '01-motores');
  step('motor editado');

  // Frotista PJ com contatos
  await abrir(p, '/clientes/novo');
  await p.selectOption('#tipo', 'frotista_pj');
  await p.fill('#nome', 'Transportes Rápidos');
  await p.fill('#razao_social', 'Transportes Rápidos Ltda');
  await p.fill('#cpf_cnpj', '529.982.247-25');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.getByText('CNPJ inválido').waitFor();
  await p.fill('#cpf_cnpj', '11.222.333/0001-81');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  step('frotista PJ cadastrado (CPF recusado para PJ)');

  await p.getByRole('link', { name: 'Contatos' }).click();
  await p.waitForURL(/aba=contatos/); await p.waitForLoadState('networkidle');
  await p.fill('#contato-nome', 'Marcos Frota'); await p.fill('#contato-cargo', 'Manutenção');
  await p.getByRole('button', { name: 'Adicionar contato' }).click();
  await esperarToast(p, 'Contato adicionado.');
  await p.getByText('Marcos Frota').waitFor();
  await p.getByRole('button', { name: 'Remover Marcos Frota' }).click();
  await esperarToast(p, 'Contato removido.');
  await p.getByText('Nenhum contato cadastrado.').waitFor();
  step('contato adicionado e removido');

  // Documento repetido na mesma empresa
  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Outro João');
  await p.fill('#cpf_cnpj', '52998224725');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.getByText('Documento já cadastrado').waitFor();
  step('documento repetido bloqueado');

  // Busca sem acento, por documento e filtro por tipo
  await abrir(p, '/clientes?q=joao');
  await p.getByRole('link', { name: 'João da Silva' }).waitFor();
  if (await p.getByRole('link', { name: 'Transportes Rápidos' }).count()) throw new Error('busca trouxe cliente errado');
  await abrir(p, '/clientes?q=11222333');
  await p.getByRole('link', { name: 'Transportes Rápidos' }).waitFor();
  await abrir(p, '/clientes?tipo=frotista_pj');
  if (await p.getByRole('link', { name: 'João da Silva' }).count()) throw new Error('filtro por tipo falhou');
  await abrir(p, '/clientes');
  await p.getByText('2 clientes').waitFor();
  await shot(p, '02-lista');
  step('busca sem acento, por documento e filtro por tipo');

  // Editar e desativar cliente
  await abrir(p, urlJoao.replace(BASE, ''));
  await p.fill('#telefone', '(19) 3333-4444');
  await p.getByRole('button', { name: 'Salvar' }).click();
  await esperarToast(p, 'Dados do cliente salvos.');
  await p.getByRole('button', { name: 'Desativar cliente' }).click();
  await esperarToast(p, 'Cliente desativado.');
  await abrir(p, '/clientes');
  await p.getByText('1 cliente').waitFor();
  await abrir(p, '/clientes?inativos=1');
  await p.getByText('Inativo', { exact: true }).waitFor();
  step('cliente editado e desativado; some da lista padrão');

  // Catálogo de modelos
  await abrir(p, '/configuracoes/motores');
  await p.fill('#modelo-novo-fabricante', 'Scania'); await p.fill('#modelo-novo-modelo', 'DC13');
  await p.fill('#modelo-novo-cilindros', '6'); await p.selectOption('#modelo-novo-combustivel', 'diesel');
  await p.getByRole('button', { name: 'Cadastrar modelo' }).click();
  await esperarToast(p, 'Modelo cadastrado.');
  await p.getByText('Scania DC13').waitFor();
  await p.fill('#modelo-novo-fabricante', 'scania'); await p.fill('#modelo-novo-modelo', 'dc13');
  await p.getByRole('button', { name: 'Cadastrar modelo' }).click();
  await p.getByText('Modelo já cadastrado').waitFor();
  await p.locator('li', { hasText: 'Scania DC13' }).getByRole('button', { name: 'Desativar' }).click();
  await esperarToast(p, 'Modelo desativado.');
  await shot(p, '03-modelos');
  step('modelo cadastrado, repetido bloqueado, desativado');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 1a passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
