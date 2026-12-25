// App dos operadores: abre e lança sem internet, envia quando a conexão volta,
// não aplica por cima do que mudou, e não perde nada quando a sessão acaba.
import { chromium, devices } from 'playwright';
import { criarConta } from './_conta.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/operador-${n}.png` });
const step = (m) => console.log('•', m);
const exigir = (ok, msg) => { if (!ok) throw new Error(msg); };
const dono = { nome: 'Olavo Operador', email: `olavo${Date.now()}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const foto = { name: 'f.png', mimeType: 'image/png', buffer: PNG };

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.locator('[data-sonner-toast]').filter({ hasText: t }).first().waitFor({ timeout: 15000 });
const cartao = (p, coluna, os) => p.locator(`section[aria-label="${coluna}"] article[aria-label="${os}"]`);
const conexao = (p, t) => p.getByTestId('conexao').filter({ hasText: t }).waitFor({ timeout: 30000 }).catch(async () => { throw new Error(`esperava "${t}"; na tela: ${await p.getByTestId('conexao').innerText()}`); });
async function entrar(p) {
  await p.fill('#email', dono.email); await p.fill('#senha', dono.senha);
  await p.click('button[type=submit]');
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica do App'); await p.fill('#telefone', '(11) 4000-1234');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');
  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Cliente Sigiloso'); await p.fill('#cpf_cnpj', '529.982.247-25'); await p.fill('#whatsapp', '(11) 98888-7777');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  await p.selectOption('#motor-novo-modelo', { label: 'Cummins 6BT 5.9' });
  await p.getByRole('button', { name: 'Cadastrar motor' }).click(); await toast(p, 'Motor cadastrado.');
  await abrir(p, p.url().split('?')[0].replace(BASE, '') + '?aba=os');
  const novaOs = await p.getByRole('link', { name: /Nova OS para Cummins/ }).getAttribute('href');
  const urls = [];
  for (let i = 0; i < 3; i++) {
    await abrir(p, novaOs);
    await p.getByLabel('Sim, já veio com o serviço definido').check();
    await p.setInputFiles('#aut-fotos', [foto]);
    await p.selectOption('#aut-servico-0', { label: 'Plaina de cabeçote' });
    await p.fill('#aut-valor-0', '150,00');
    await p.fill('#aut-nome', 'Carlos'); await p.selectOption('#aut-canal', 'whatsapp');
    await p.getByRole('button', { name: 'Abrir OS' }).click();
    await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
    urls.push(p.url().replace(BASE, ''));
  }
  step('três OS autorizadas na fila da usinagem');

  const celular = await browser.newContext({ ...devices['Pixel 7'] });
  const c = await celular.newPage();
  c.on('pageerror', (e) => erros.push('app: ' + e.message));
  await c.goto(BASE + '/operador'); await c.waitForURL(/\/login\?next=/); await c.waitForLoadState('networkidle');
  await entrar(c);
  await c.waitForURL(/\/operador$/);
  await conexao(c, 'Conectado. Tudo enviado.');
  const peca = (grupo, os) => c.getByRole('region', { name: grupo }).getByRole('article', { name: os });
  await peca('Na fila', 'OS 00001').getByText('Plaina de cabeçote').waitFor();
  const texto = await c.locator('main').innerText();
  exigir(!/Sigiloso|150,00|R\$/.test(texto), 'o app não deveria mostrar cliente nem preço');
  const guardada = () => c.evaluate(async () => Boolean(await caches.match('/operador')));
  for (let i = 0; i < 60 && !(await guardada()); i++) await c.waitForTimeout(500);
  exigir(await guardada(), 'a página deveria ficar guardada no aparelho');
  const manifesto = await (await c.request.get(BASE + '/operador.webmanifest', { headers: { Cookie: '' } })).json();
  exigir(manifesto.start_url === '/operador', 'manifesto errado');
  await shot(c, '01-lista');
  step('app mostra a fila sem cliente nem preço e se guarda no aparelho');

  // Sem internet: abre de novo, começa e termina
  await celular.setOffline(true);
  await c.reload();
  await conexao(c, 'Sem internet. Pode continuar lançando.');
  await peca('Na fila', 'OS 00001').getByRole('button', { name: 'Começar' }).click();
  await peca('Fazendo agora', 'OS 00001').getByText('Guardado, aguardando envio').waitFor();
  await peca('Na fila', 'OS 00002').getByRole('button', { name: 'Começar' }).click();
  await conexao(c, '2 lançamentos guardados');
  await peca('Fazendo agora', 'OS 00001').getByRole('button', { name: 'Terminei' }).click();
  await c.getByLabel('Medida final (se tiver)').fill('85,02');
  await c.getByLabel('Foto (se quiser)').setInputFiles([foto]);
  await shot(c, '02-terminei');
  await c.getByRole('dialog').getByRole('button', { name: 'Terminei' }).click();
  await peca('Terminadas hoje', 'OS 00001').getByText('Guardado, aguardando envio').waitFor();
  await c.reload();
  await conexao(c, '3 lançamentos guardados');
  await peca('Terminadas hoje', 'OS 00001').getByText('85,02').waitFor();
  await shot(c, '03-sem-internet');
  await abrir(p, '/producao');
  await cartao(p, 'Usinagem', 'OS 00001').getByText('Na fila').waitFor();
  step('sem internet o app abre, lança e guarda, mesmo fechado e aberto de novo');

  // Enquanto isso, no quadro, a OS 2 anda sem o operador saber
  await cartao(p, 'Usinagem', 'OS 00002').getByRole('button', { name: 'Começar OS 00002' }).click();
  await p.getByRole('button', { name: 'Avançar OS 00002 para Conferência' }).click();
  await cartao(p, 'Conferência', 'OS 00002').waitFor(); await p.waitForLoadState('networkidle');

  await celular.setOffline(false);
  await conexao(c, 'Conectado. Tudo enviado.');
  await c.getByRole('alert').filter({ hasText: 'OS 00002, "Comecei": a oficina vai conferir. A OS já não estava em Usinagem' }).waitFor();
  exigir(!(await c.getByRole('alert').filter({ hasText: 'não deu certo' }).count()), 'nenhum envio deveria falhar');
  await shot(c, '04-enviado');
  // O quadro aberto se atualiza sem ninguém mexer
  await cartao(p, 'Conferência', 'OS 00001').waitFor({ timeout: 45000 });
  await cartao(p, 'Conferência', 'OS 00002').getByRole('link', { name: 'Conferir' }).waitFor();
  await shot(p, '05-quadro');
  step('a internet volta, o app envia sozinho e o quadro aberto se atualiza');

  await cartao(p, 'Conferência', 'OS 00002').getByRole('link', { name: 'Conferir' }).click();
  await p.waitForURL(/#conferir$/); await p.waitForLoadState('networkidle');
  await p.getByRole('list', { name: 'Lançamentos a conferir' }).getByText('Olavo Operador: “Comecei” em Usinagem').waitFor();
  await shot(p, '06-conferir');
  await p.getByRole('button', { name: 'Conferido' }).click(); await toast(p, 'Lançamento conferido.');
  await p.getByRole('list', { name: 'Lançamentos a conferir' }).waitFor({ state: 'detached' });
  await abrir(p, urls[0]);
  await p.getByText('Medida final: 85,02').waitFor();
  const fotosOs1 = await c.evaluate(async () => (await fetch('/api/operador')).status);
  exigir(fotosOs1 === 200, 'a lista deveria responder 200');
  exigir((await p.locator('img[src*="/os-fotos/"]').count()) === 2, 'a foto do operador deveria estar na OS');
  step('lançamento que não coube fica para conferir; medida e foto chegam na OS');

  // Falta de peça, com internet
  await peca('Na fila', 'OS 00003').getByRole('button', { name: 'Começar' }).click();
  await peca('Fazendo agora', 'OS 00003').getByRole('button', { name: 'Falta peça' }).click();
  await c.getByLabel('Peça que falta').fill('Jogo de juntas');
  await c.getByRole('button', { name: 'Avisar' }).click();
  await peca('Esperando peça', 'OS 00003').getByText('Falta: Jogo de juntas').waitFor();
  await conexao(c, 'Conectado. Tudo enviado.');
  await abrir(p, '/producao');
  await cartao(p, 'Aguardando peças', 'OS 00003').getByText(/Falta: Jogo de juntas/).waitFor();
  step('falta de peça avisada pelo app aparece no quadro');

  // Sessão acabou: nada se perde
  await celular.clearCookies();
  await peca('Esperando peça', 'OS 00003').getByRole('button', { name: 'Peça chegou' }).click();
  await conexao(c, 'Entre de novo para enviar. 1 lançamento guardado.');
  await c.getByRole('link', { name: 'Entrar' }).click();
  await c.waitForURL(/\/login/); await c.waitForLoadState('networkidle');
  await entrar(c);
  await c.waitForURL(/\/operador$/);
  await conexao(c, 'Conectado. Tudo enviado.');
  await peca('Fazendo agora', 'OS 00003').waitFor();
  await abrir(p, '/producao');
  await cartao(p, 'Usinagem', 'OS 00003').getByText('com Olavo Operador').waitFor();
  step('sessão vencida pede para entrar e envia o que estava guardado');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos do app dos operadores passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
