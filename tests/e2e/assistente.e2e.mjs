// Teste ponta a ponta do Assistente e Relatórios: números da tela, conexão da
// chave, pergunta com consulta, proposta confirmada e recusada, falha sem
// perder a pergunta e resumo diário.
// A conversa usa um simulador da Anthropic: precisa que o app rode com
// ANTHROPIC_API_URL=http://127.0.0.1:<porta> e E2E_CLAUDE_PORTA=<porta> aqui.
import { chromium } from 'playwright';
import { criarConta } from './_conta.mjs';
import { CHAVE, simuladorClaude } from './_claude.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const PORTA = process.env.E2E_CLAUDE_PORTA;
const SHOTS = process.env.E2E_SCREENSHOTS;
const step = (m) => console.log('•', m);
const dono = { nome: 'Alba Assistente', email: `alba${Date.now()}@teste.com`, senha: 'senhaForte123' };
const reais = (v) => new RegExp('R\\$\\s' + v.replace(/\./g, '\\.'));

const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/a-${n}.png`, fullPage: true });
async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toastLike = (p, re) => p.locator('[data-sonner-toast]').filter({ hasText: re }).first().waitFor();
async function semLaudo(p, onde) {
  if (/\blaudo/.test((await p.locator('body').innerText()).toLowerCase())) throw new Error(`a palavra proibida apareceu em ${onde}`);
}
async function perguntar(p, texto, resposta) {
  const antes = await p.getByTestId('resposta').count();
  await p.getByLabel('Pergunta').fill(texto);
  await p.getByRole('button', { name: 'Enviar', exact: true }).click();
  await p.getByTestId('resposta').nth(antes).filter({ hasText: resposta }).waitFor();
}
async function lancar(p, tipo, descricao, valor) {
  await abrir(p, `/financeiro/novo?tipo=${tipo}`);
  await p.getByLabel('Descrição').fill(descricao);
  await p.getByLabel('Categoria').selectOption({ index: 1 });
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
  return p.url().replace(BASE, '');
}

(async () => {
  const sim = PORTA ? await simuladorClaude(Number(PORTA)) : null;
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  p.setDefaultTimeout(15000);
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));
  try {
    step('empresa, uma OS e uma conta a receber');
    await criarConta(p, BASE, dono);
    await p.fill('#nome_fantasia', 'Retífica Assistida');
    await p.click('button[type=submit]');
    await p.waitForURL('**/painel');
    const urlOs = await abrirOs(p);
    await lancar(p, 'receber', 'Venda de balcão', '750,00');

    step('relatório mostra os números da empresa');
    await abrir(p, '/relatorios');
    await p.getByTestId('rel-a-receber').filter({ hasText: reais('750,00') }).waitFor();
    await p.getByRole('link', { name: 'Mês anterior' }).click();
    await p.waitForURL(/inicio=/);
    await p.getByTestId('rel-recebido').filter({ hasText: reais('0,00') }).waitFor();
    await semLaudo(p, '/relatorios');
    await shot(p, 'relatorios');

    step('sem chave, o assistente explica como conectar');
    await abrir(p, '/assistente');
    await p.getByRole('link', { name: 'Conectar o assistente' }).click();
    await p.waitForURL('**/configuracoes/assistente');
    await p.waitForLoadState('networkidle');
    await p.getByText('Não conectado').waitFor();

    if (sim) {
      step('chave errada é recusada e a certa conecta');
      await p.getByLabel('Chave de API').fill('sk-ant-errada-1234567890');
      await p.getByRole('button', { name: 'Conectar' }).click();
      await p.getByRole('alert').filter({ hasText: 'não reconheceu' }).waitFor();
      await p.getByLabel('Chave de API').fill(CHAVE);
      await p.getByRole('button', { name: 'Conectar' }).click();
      await p.getByTestId('assistente-situacao').filter({ hasText: /^Conectado/ }).waitFor();

      step('pergunta consulta o relatório');
      await abrir(p, '/assistente');
      await p.getByRole('button', { name: 'Como está a empresa hoje?' }).click();
      const r = p.getByTestId('resposta').first();
      await r.filter({ hasText: 'Você recebeu' }).waitFor();
      await p.waitForURL(/\?c=/);
      if ((await r.getByRole('link').count()) !== 1) throw new Error('só o link interno deveria virar link');

      step('proposta só grava depois de confirmar');
      await perguntar(p, 'Lance a luz', 'Falta você confirmar');
      const cartao = p.getByTestId('proposta').first();
      await cartao.filter({ hasText: reais('321,09') }).waitFor();
      await shot(p, 'proposta');
      const outra = await p.context().newPage();
      await abrir(outra, '/financeiro?tipo=pagar');
      await outra.getByText('Nada a pagar.').waitFor();
      await abrir(outra, p.url().replace(BASE, ''));
      const repetido = outra.getByTestId('proposta').first().getByRole('button', { name: 'Confirmar' });
      await repetido.waitFor();
      await cartao.getByRole('button', { name: 'Confirmar' }).click();
      await cartao.getByText('Feito', { exact: true }).waitFor();
      await repetido.click();
      await outra.getByTestId('proposta').first().getByText(/já foi decidida/).waitFor();
      await abrir(outra, '/financeiro?tipo=pagar');
      await outra.getByRole('link', { name: 'Conta de luz' }).waitFor();
      if ((await outra.getByRole('link', { name: 'Conta de luz' }).count()) !== 1) throw new Error('conta lançada mais de uma vez');

      step('o assistente fica sabendo do resultado');
      await perguntar(p, 'Deu certo?', 'Sim, a conta foi lançada.');

      step('recusar não grava');
      await perguntar(p, 'Lance o aluguel', 'Confira abaixo');
      const aluguel = p.getByTestId('proposta').nth(1);
      await aluguel.filter({ hasText: /por mês, 12 vezes/ }).waitFor();
      await aluguel.getByRole('button', { name: 'Recusar' }).click();
      await aluguel.getByText('Recusada').waitFor();
      await abrir(outra, '/financeiro?tipo=pagar');
      if (await outra.getByText('Aluguel do galpão').count()) throw new Error('proposta recusada foi gravada');

      step('todas as consultas respondem com os dados da empresa');
      await perguntar(p, 'Confira tudo', 'Conferi tudo.');
      const r2 = sim.estado.consultas;
      const falhas = r2.filter((c) => c.erro);
      if (falhas.length) throw new Error(`consultas com erro: ${JSON.stringify(falhas)}`);
      const [os, atrasadas, detalhe, contas, pagas, clientes, pecas, leads] = r2;
      const conferido = {
        os: os.total === 1 && os.os[0].cliente === 'José da Frota' && /Cummins/.test(os.os[0].motor),
        atrasadas: atrasadas.total === 0,
        detalhe: detalhe.numero === 1 && detalhe.historico.length > 0,
        contas: contas.total === 1 && contas.soma === 750,
        pagas: pagas.total === 0,
        clientes: clientes.total === 1 && clientes.clientes[0].os === 1,
        pecas: pecas.total === 0,
        leads: leads.total === 1,
      };
      const errado = Object.keys(conferido).filter((k) => !conferido[k]);
      if (errado.length) throw new Error(`consultas com resultado errado: ${errado.join(', ')} ${JSON.stringify(r2)}`);

      step('ações na conta e na OS, e a recusa do sistema');
      await perguntar(p, 'Ajuste tudo', 'São quatro propostas.');
      const confirmar = async (titulo, situacao) => {
        const c = p.getByTestId('proposta').filter({ hasText: titulo }).last();
        await c.getByRole('button', { name: 'Confirmar' }).click();
        await c.getByText(situacao).waitFor();
        await p.waitForLoadState('networkidle');
      };
      await confirmar('Mudar vencimento', 'Feito');
      await confirmar('Mudar previsão de entrega', 'Feito');
      await confirmar('Registrar recebimento', 'Feito');
      await confirmar('Situação', 'Não foi feito');
      await p.getByTestId('proposta').filter({ hasText: /recep|foto|pend/i }).last().locator('.text-destructive').last().waitFor();
      await shot(p, 'acoes');
      await abrir(outra, '/relatorios');
      await outra.getByTestId('rel-recebido').filter({ hasText: reais('700,00') }).waitFor();
      await abrir(outra, urlOs);
      await outra.getByText('20/01/2027').first().waitFor();

      step('no celular a conversa cabe na tela');
      await outra.setViewportSize({ width: 390, height: 844 });
      for (const [caminho, nome] of [[p.url().replace(BASE, ''), 'celular-conversa'], ['/relatorios', 'celular-relatorios'], ['/configuracoes/assistente', 'celular-config']]) {
        await abrir(outra, caminho);
        const sobra = await outra.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (sobra > 0) throw new Error(`${caminho} passa ${sobra}px da largura do celular`);
        await shot(outra, nome);
      }

      step('falha devolve a pergunta e não trava a conversa');
      await p.getByLabel('Pergunta').fill('falhe agora');
      await p.getByRole('button', { name: 'Enviar', exact: true }).click();
      await p.getByRole('alert').filter({ hasText: 'Anthropic não respondeu' }).waitFor();
      await shot(p, 'erro');
      if ((await p.getByLabel('Pergunta').inputValue()) !== 'falhe agora') throw new Error('a pergunta se perdeu');
      await perguntar(p, 'Deu certo?', 'Sim, a conta foi lançada.');
      await semLaudo(p, '/assistente');

      step('resumo diário e consumo');
      await abrir(p, '/configuracoes/assistente');
      await p.getByTestId('consumo').filter({ hasText: '7 perguntas' }).waitFor();
      await p.getByRole('button', { name: 'Enviar um agora para mim' }).click();
      await toastLike(p, /Resumo enviado para/);
      await p.getByLabel('Enviar o resumo todo dia').check();
      await p.getByLabel('A partir das').selectOption('0');
      await p.getByRole('button', { name: 'Salvar' }).click();
      await toastLike(p, /Resumo ligado/);
      await shot(p, 'config');

      if (sim.estado.problemas.length) throw new Error(`histórico inválido: ${[...new Set(sim.estado.problemas)].join('; ')}`);
      const enviado = JSON.stringify(sim.estado.pedidos);
      for (const dado of [dono.email, '52998224725', '529.982.247-25', '988884321', '98888-4321']) {
        if (enviado.includes(dado)) throw new Error(`dado pessoal enviado ao modelo: ${dado}`);
      }
    }
    if (erros.length) throw new Error('erros na página: ' + erros.join(' | '));
    console.log('OK assistente e relatórios');
  } catch (e) {
    await p.screenshot({ path: '/tmp/falha-assistente.png', fullPage: true }).catch(() => {});
    console.error('FALHOU em', p.url(), e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    sim?.fechar();
  }
})();
