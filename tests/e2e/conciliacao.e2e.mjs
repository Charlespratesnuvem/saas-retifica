// Teste ponta a ponta da conciliação bancária: envio do OFX, baixa automática
// pelo nome, sugestão de um toque, taxa da maquininha, tarifa, transferência,
// arquivo repetido, desfazer e extrato do Asaas com aviso de pagamento perdido.
// A parte do Asaas usa o mesmo simulador da Fase 4 (E2E_ASAAS_PORTA).
import { chromium } from 'playwright';
import { criarConta } from './_conta.mjs';
import { simuladorAsaas } from './_asaas.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const PORTA = process.env.E2E_ASAAS_PORTA;
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/conc-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Caio Conciliador', email: `caio${sfx}@teste.com`, senha: 'senhaForte123' };
const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.locator('[data-sonner-toast]').filter({ hasText: t }).first().waitFor();
const mov = (p, texto) => p.getByTestId('movimento').filter({ hasText: texto });
const CONC = '/financeiro/conciliacao';

const ofx = (movs) => Buffer.from(`OFXHEADER:100\r\nDATA:OFXSGML\r\nCHARSET:1252\r\n\r\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0403<ACCTID>5550001<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>
${movs.map(([id, valor, memo]) => `<STMTTRN>\n<TRNTYPE>${valor < 0 ? 'DEBIT' : 'CREDIT'}\n<DTPOSTED>${hoje.replaceAll('-', '')}100000[-3:BRT]\n<TRNAMT>${valor.toFixed(2)}\n<FITID>${id}\n<MEMO>${memo}\n</STMTTRN>`).join('\n')}
</BANKTRANLIST><LEDGERBAL><BALAMT>4321.09<DTASOF>${hoje.replaceAll('-', '')}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`, 'latin1');

async function enviar(p, movs) {
  await abrir(p, CONC);
  await p.setInputFiles('#extrato-ofx', { name: 'cora.ofx', mimeType: 'application/octet-stream', buffer: ofx(movs) });
  await p.getByRole('button', { name: 'Enviar extrato' }).click();
}

async function conta(p, descricao, valor) {
  await abrir(p, '/financeiro/novo?tipo=receber');
  await p.fill('#conta-descricao', descricao);
  await p.selectOption('#conta-pessoa', { label: 'Pedro Pagador' });
  await p.fill('#conta-valor', valor);
  await p.getByRole('button', { name: 'Lançar conta' }).click();
  await p.waitForURL(/\/financeiro\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  return p.url().replace(BASE, '');
}
async function situacao(p, url, texto) {
  await abrir(p, url);
  await p.getByTestId('situacao-conta').filter({ hasText: texto }).waitFor();
}

(async () => {
  const sim = PORTA ? await simuladorAsaas(Number(PORTA)) : null;
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  p.setDefaultTimeout(20000);
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica Conciliada'); await p.fill('#telefone', '(11) 4000-7777');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');
  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Pedro Pagador'); await p.fill('#cpf_cnpj', '529.982.247-25'); await p.fill('#whatsapp', '(11) 98888-1234');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/);

  const pix = await conta(p, 'Retífica paga no Pix', '800');
  const esposa = await conta(p, 'Paga pela esposa', '350');
  const cartao = await conta(p, 'Paga no cartão', '1000');

  await abrir(p, CONC);
  await p.setInputFiles('#extrato-ofx', { name: 'x.ofx', mimeType: 'application/octet-stream', buffer: Buffer.from('data;valor') });
  await p.getByRole('button', { name: 'Enviar extrato' }).click();
  await toast(p, 'Este não é um arquivo OFX');
  step('arquivo errado é recusado com explicação');

  const movs = [
    ['a1', 800, 'Transf Pix recebida - PEDRO PAGADOR'],
    ['a2', 350, 'Transf Pix recebida - JOANA PRADO'],
    ['a3', 960, 'Recebimento maquininha cartão'],
    ['a4', -12.9, 'Tarifa de manutenção'],
    ['a5', -500, 'TED enviada conta própria'],
  ];
  await enviar(p, movs);
  await toast(p, '5 movimentos novos. 1 conferido sozinho, 4 para você conferir.');
  await p.getByRole('link', { name: 'Para conferir (4)' }).waitFor();
  await p.getByTestId('conta-bancaria').filter({ hasText: 'Cora · conta 5550001' }).filter({ hasText: '4.321,09' }).waitFor();
  await shot(p, '01-para-conferir');
  await situacao(p, pix, 'Recebida');
  await p.getByText('Conferido no extrato').waitFor();
  await shot(p, '02-conta-conferida');
  await situacao(p, esposa, 'Em aberto');
  step('OFX lido: Pix com o nome do cliente deu baixa sozinho; valor igual com outro nome ficou para conferir');

  await enviar(p, movs);
  await toast(p, 'Nada novo');
  await p.getByRole('link', { name: 'Para conferir (4)' }).waitFor();
  step('o mesmo arquivo de novo não duplica');

  await abrir(p, '/painel');
  await p.getByTestId('conferencias').getByRole('link', { name: '4 movimentos do banco sem par' }).click();
  await p.waitForURL('**' + CONC); await p.waitForLoadState('networkidle');
  await mov(p, 'JOANA PRADO').getByRole('button', { name: 'É esta' }).click();
  await toast(p, 'Movimento conferido.');
  await mov(p, 'JOANA PRADO').waitFor({ state: 'detached' });
  await situacao(p, esposa, 'Recebida');
  step('sugestão aceita com um toque');

  await abrir(p, CONC);
  const maq = mov(p, 'maquininha');
  await maq.getByRole('button', { name: 'Escolher contas' }).click();
  await maq.getByLabel('Buscar contas').fill('pedro');
  await maq.getByRole('button', { name: 'Buscar' }).click();
  await maq.getByLabel(/Paga no cartão/).check();
  await maq.getByText('O extrato tem').filter({ hasText: '40,00 a menos' }).waitFor();
  await maq.getByLabel('Taxa descontada (maquininha ou banco)').check();
  await shot(p, '03-diferenca');
  await maq.getByRole('button', { name: 'Confirmar' }).click();
  await toast(p, 'Movimento conferido.');
  await maq.waitFor({ state: 'detached' });
  await situacao(p, cartao, 'Recebida');
  step('cartão conferido, com a taxa da maquininha lançada');

  await abrir(p, CONC);
  const tarifa = mov(p, 'Tarifa de manutenção');
  await tarifa.getByRole('button', { name: 'É taxa do banco' }).click();
  await toast(p, 'Lançado no Financeiro.');
  await tarifa.waitFor({ state: 'detached' });
  await abrir(p, '/financeiro?tipo=pagar&situacao=pagas');
  await p.getByRole('link', { name: 'Tarifa de manutenção' }).waitFor();
  await p.getByRole('link', { name: 'Taxa: Recebimento maquininha cartão' }).waitFor();
  await p.getByTestId('resumo-pago').filter({ hasText: '52,90' }).waitFor();
  step('tarifa lançada com um toque; resumo do mês confere');

  await abrir(p, CONC);
  await mov(p, 'TED enviada').getByRole('button', { name: 'Não é receita nem despesa' }).click();
  await mov(p, 'TED enviada').getByRole('button', { name: 'É transferência entre minhas contas' }).click();
  await p.getByText('Tudo conferido.').waitFor();

  await abrir(p, `${CONC}?aba=conciliada`);
  await shot(p, '04-conferidos');
  await mov(p, 'JOANA PRADO').getByRole('button', { name: 'Desfazer' }).click();
  await mov(p, 'JOANA PRADO').getByRole('button', { name: 'Confirmar' }).click();
  await toast(p, 'Desfeito.');
  await situacao(p, esposa, 'Em aberto');
  step('transferência marcada; desfazer reabriu a conta');

  if (sim) {
    await abrir(p, '/configuracoes/cobranca');
    await p.fill('#cob-chave', '$aact_hmlg_chave_de_teste_e2e');
    await p.getByRole('button', { name: 'Conectar', exact: true }).click();
    await toast(p, 'Conta conectada.');
    const cobrada = await conta(p, 'Cobrada no Asaas', '500');
    await p.getByRole('button', { name: 'Criar cobrança' }).click();
    await toast(p, 'Cobrança criada.');
    // Pago, mas o aviso nunca chegou.
    const pag = sim.estado.pagamentos.at(-1);
    Object.assign(pag, { status: 'RECEIVED', billingType: 'PIX', clientPaymentDate: hoje });
    sim.estado.extrato.push(
      { id: 'ft1', value: 500, balance: 500, type: 'PAYMENT_RECEIVED', date: hoje, description: 'Cobrança recebida - PEDRO PAGADOR', paymentId: pag.id },
      { id: 'ft2', value: -1.99, balance: 498.01, type: 'PAYMENT_FEE', date: hoje, description: 'Taxa de Pix', paymentId: pag.id },
      ...Array.from({ length: 120 }, (_, i) => ({ id: `fx${i}`, value: -0.01, balance: 497 - i, type: 'TIPO_NOVO_FEE', date: hoje, description: `Outra taxa ${i}` })),
      { id: 'ft3', value: 77, balance: 440, type: 'TIPO_QUE_NAO_EXISTE', date: hoje, description: 'Crédito estranho' },
    );
    await abrir(p, CONC);
    // A rotina do servidor pode ter lido antes do extrato existir: repete até a próxima leitura.
    for (let i = 0; ; i++) {
      await p.getByRole('button', { name: 'Atualizar agora' }).click();
      await p.locator('[data-sonner-toast]').filter({ hasText: /Extrato atualizado|acabou de ser/ }).first().waitFor();
      await p.waitForTimeout(2000);
      await abrir(p, CONC);
      if (await mov(p, 'Crédito estranho').count()) break;
      if (i >= 6) throw new Error('o extrato do Asaas não chegou');
      await p.waitForTimeout(8000);
    }
    if (await mov(p, 'Cobrança recebida').count()) throw new Error('a cobrança do Asaas ficou sem par');
    if (await mov(p, 'Outra taxa').count()) throw new Error('taxa do Asaas ficou para conferir');
    await shot(p, '05-asaas');
    await situacao(p, cobrada, 'Recebida');
    await p.getByText('Conferido no extrato').waitFor();
    await abrir(p, `${CONC}?aba=conciliada`);
    await p.locator('body').filter({ hasText: 'Página 1 de' }).waitFor();
    step('extrato do Asaas lido sozinho; aviso perdido recuperado e conta paga');
  } else {
    step('extrato do Asaas não testado aqui (sem E2E_ASAAS_PORTA)');
  }

  await p.setViewportSize({ width: 390, height: 844 });
  await abrir(p, CONC);
  const largura = await p.evaluate(() => document.documentElement.scrollWidth);
  if (largura > 390) throw new Error(`a tela passa da largura do celular: ${largura}`);
  await shot(p, '06-celular');
  if (/\blaudo/i.test(await p.locator('body').innerText())) throw new Error('a palavra proibida apareceu');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da conciliação passaram');
  await browser.close();
  sim?.fechar();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
