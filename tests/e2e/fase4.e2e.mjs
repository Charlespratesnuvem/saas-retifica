// Teste ponta a ponta da Fase 4: a OS aprovada gera a conta a receber, a nota
// de compra gera a conta a pagar, parcelamento, baixa manual e parcial,
// conexão com o serviço de cobrança, cobrança com baixa automática pelo
// webhook, aviso repetido, resposta perdida e estorno.
// A parte da cobrança usa um simulador do Asaas: precisa que o app rode com
// ASAAS_API_URL=http://127.0.0.1:<porta> e E2E_ASAAS_PORTA=<porta> aqui.
import { chromium } from 'playwright';
import { criarConta, incluirItem } from './_conta.mjs';
import { simuladorAsaas } from './_asaas.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const PORTA = process.env.E2E_ASAAS_PORTA;
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/4-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Fabi Financeiro', email: `fabi${sfx}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG }));
const reais = (v) => new RegExp('R\\$\\s' + v.replace(/\./g, '\\.'));

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.getByText(t, { exact: true }).first().waitFor();
const toastLike = (p, re) => p.locator('[data-sonner-toast]').filter({ hasText: re }).first().waitFor();
const situacao = (p, t) => p.getByTestId('situacao-conta').filter({ hasText: t }).waitFor();
async function semLaudo(p, onde) {
  const texto = (await p.locator('body').innerText()).toLowerCase();
  if (/\blaudo/.test(texto)) throw new Error(`a palavra proibida apareceu em ${onde}`);
}
async function resumo(p, id, valor) {
  await p.getByTestId(`resumo-${id}`).filter({ hasText: reais(valor) }).waitFor();
}

function xmlNota(chave) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00">
<ide><cUF>35</cUF><natOp>Venda</natOp><mod>55</mod><serie>1</serie><nNF>778899</nNF><dhEmi>2026-12-05T10:00:00-03:00</dhEmi></ide>
<emit><CNPJ>60746948000112</CNPJ><xNome>Distribuidora Diesel Ltda</xNome><xFant>DieselPeças</xFant>
<enderEmit><xMun>Campinas</xMun><UF>SP</UF></enderEmit><IE>123456789</IE></emit>
<dest><CNPJ>11222333000181</CNPJ><xNome>Retifica</xNome></dest>
<det nItem="1"><prod><cProd>BR</cProd><cEAN>SEM GTIN</cEAN><xProd>BRONZINA</xProd><NCM>84833090</NCM><CFOP>5102</CFOP>
<uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>900.00</vUnCom><vProd>900.00</vProd></prod>
<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST></ICMS00></ICMS></imposto></det>
<total><ICMSTot><vProd>900.00</vProd><vFrete>0</vFrete><vSeg>0</vSeg><vDesc>0</vDesc><vOutro>0</vOutro><vIPI>0</vIPI><vST>0</vST><vNF>900.00</vNF></ICMSTot></total>
<cobr><dup><nDup>001</nDup><dVenc>2030-01-05</dVenc><vDup>450.00</vDup></dup><dup><nDup>002</nDup><dVenc>2030-02-05</dVenc><vDup>450.00</vDup></dup></cobr>
</infNFe></NFe><protNFe versao="4.00"><infProt><chNFe>${chave}</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>`;
}

async function osAprovada(p) {
  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de Cummins 6BT 5.9' }).click();
  await p.waitForURL(/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click();
  await toast(p, 'Ficha padrão criada. Preencha os valores do manual do fabricante.');
  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Pedro Pagador'); await p.fill('#cpf_cnpj', '529.982.247-25'); await p.fill('#whatsapp', '(11) 98888-1234');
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
  const urlOs = p.url().replace(BASE, '');
  await p.getByRole('button', { name: 'Marcar pendentes como recebidos' }).click();
  await p.getByText('(completa)').waitFor();
  await p.setInputFiles('input[type=file]', fotos(4));
  await p.getByTestId('contador-fotos').filter({ hasText: '(4 de 4 obrigatórias)' }).waitFor({ timeout: 30000 });
  await p.getByRole('button', { name: 'Concluir recepção' }).click();
  await p.getByText('Em análise', { exact: true }).first().waitFor();
  await p.waitForLoadState('networkidle');
  await incluirItem(p, { descricao: 'Retífica completa', valor: '1.200,00' });
  await incluirItem(p, { descricao: 'Pistões', quantidade: '6', peca: 'cliente' });
  await p.getByRole('link', { name: 'Fazer análise' }).click();
  await p.waitForURL(/\/analise$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Iniciar análise' }).click();
  await toast(p, 'Análise iniciada.');
  await p.getByLabel('Altura posição 1 leitura').fill('112,5');
  await p.getByRole('button', { name: 'Salvar medições' }).click();
  await toast(p, 'Medições salvas.');
  await p.fill('#diagnostico', 'Motor recuperável.');
  await p.getByRole('button', { name: 'Salvar diagnóstico' }).click();
  await toast(p, 'Diagnóstico salvo.');
  await p.getByRole('button', { name: 'Concluir análise' }).click();
  await toast(p, 'Análise concluída.');
  await abrir(p, urlOs);
  for (const [botao, s] of [['Enviar para aprovação', 'Aguardando aprovação'], ['Registrar aprovação', 'Aprovada']]) {
    await p.getByRole('button', { name: botao }).click();
    await p.getByText(s, { exact: true }).first().waitFor();
    await p.waitForLoadState('networkidle');
  }
  return urlOs;
}

async function avisar(token, id, event, payment) {
  const r = await fetch(`${BASE}/api/webhooks/asaas`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'asaas-access-token': token },
    body: JSON.stringify({ id, event, dateCreated: '2026-12-23 10:00:00', campoNovo: true, payment }),
  });
  return { status: r.status, corpo: await r.json() };
}

(async () => {
  const sim = PORTA ? await simuladorAsaas(Number(PORTA)) : null;
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica Financeira'); await p.fill('#telefone', '(11) 4000-7777');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');

  // OS → conta a receber
  const urlOs = await osAprovada(p);
  await abrir(p, urlOs);
  await p.getByTestId('financeiro-os').getByText(/falta receber/).filter({ hasText: reais('1.200,00') }).waitFor();
  await p.getByTestId('financeiro-os').getByRole('link', { name: reais('1.200,00') }).click();
  await p.waitForURL(/\/financeiro\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const urlConta = p.url().replace(BASE, '');
  await situacao(p, 'Em aberto');
  await p.getByText('Nenhum serviço de cobrança conectado.', { exact: false }).waitFor();
  step('OS aprovada gerou a conta a receber de R$ 1.200,00');

  // Entrada + 2 parcelas
  const parc = p.getByRole('form', { name: 'Parcelar conta' });
  await parc.getByLabel('Entrada hoje (R$)').fill('200');
  await parc.getByLabel('Parcelas').fill('2');
  await parc.getByRole('button', { name: 'Parcelar' }).click();
  await toast(p, 'Conta parcelada.');
  await abrir(p, urlConta);
  await p.getByRole('heading', { name: '(1/3)' }).waitFor();
  const urls = await p.locator('a', { hasText: /^[123]\/3 · / }).evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  if (urls.length !== 3) throw new Error('parcelas na tela: ' + urls.length);
  step('conta dividida em entrada de R$ 200,00 e 2 parcelas de R$ 500,00');

  // Baixa parcial da entrada
  const baixa = p.getByRole('form', { name: 'Registrar pagamento' });
  await baixa.getByLabel('Valor (R$)').fill('150');
  await baixa.getByRole('button', { name: 'Confirmar pagamento' }).click();
  await p.getByText('Escolha o que fazer com o restante').waitFor();
  await baixa.getByLabel('Continua em aberto').check();
  await baixa.getByRole('button', { name: 'Confirmar pagamento' }).click();
  await toast(p, 'Pagamento registrado.');
  await abrir(p, urlConta);
  await situacao(p, 'Recebida');
  await abrir(p, urlOs);
  await p.getByTestId('financeiro-os').getByText(/Recebido/).filter({ hasText: reais('150,00') }).filter({ hasText: reais('1.050,00') }).waitFor();
  await shot(p, '01-os-financeiro');
  step('baixa parcial: R$ 150,00 recebidos e R$ 1.050,00 em aberto na OS');

  // Desfazer e refazer
  await abrir(p, urlConta);
  await p.getByRole('button', { name: 'Desfazer pagamento' }).click();
  await p.getByLabel('Motivo para desfazer').fill('Lançado por engano');
  await p.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await toast(p, 'Pagamento desfeito. A conta voltou a ficar aberta.');
  await situacao(p, 'Em aberto');
  step('pagamento desfeito com motivo');

  // Nota de compra → contas a pagar
  await abrir(p, '/estoque/notas');
  await p.setInputFiles('#nota-xml', { name: 'nfe.xml', mimeType: 'text/xml', buffer: Buffer.from(xmlNota(('3512' + sfx + '0'.repeat(44)).slice(0, 44))) });
  await p.getByRole('button', { name: 'Importar' }).click();
  await p.waitForURL(/\/estoque\/notas\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByTestId('item-nota-1').getByRole('button', { name: 'Criar peça' }).click();
  await toast(p, 'Peça cadastrada a partir do item. Complete preço e estoque mínimo depois.');
  await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Lançar no estoque' }).click();
  await toast(p, 'Nota lançada no estoque.');
  await abrir(p, '/financeiro?tipo=pagar');
  await p.getByRole('link', { name: 'NF 778899 · DieselPeças (1/2)' }).waitFor();
  await p.getByRole('link', { name: 'NF 778899 · DieselPeças (2/2)' }).waitFor();
  step('nota de compra gerou 2 contas a pagar pelas duplicatas');

  // Conta manual a pagar, paga hoje
  await p.getByRole('link', { name: 'Nova conta a pagar' }).click();
  await p.waitForURL(/\/financeiro\/novo/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Lançar conta' }).click();
  await p.getByText('Informe a descrição').waitFor();
  await p.fill('#conta-descricao', 'Conta de luz');
  await p.selectOption('#conta-categoria', 'contas_consumo');
  await p.fill('#conta-valor', '99,90');
  await p.getByRole('button', { name: 'Lançar conta' }).click();
  await p.waitForURL(/\/financeiro\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Confirmar pagamento' }).click();
  await toast(p, 'Pagamento registrado.');
  await situacao(p, 'Paga');
  await abrir(p, '/financeiro');
  await resumo(p, 'pago', '99,90');
  await abrir(p, '/financeiro?q=pedro');
  if ((await p.getByRole('link', { name: /^OS 0000/ }).count()) !== 4) throw new Error('busca por cliente não achou as 4 contas');
  await semLaudo(p, 'financeiro');
  step('conta de luz lançada e paga; resumo e busca por cliente conferem');

  const semToken = await avisar('x'.repeat(40), 'evt', 'PAYMENT_RECEIVED', { id: 'pay_x' });
  if (semToken.status !== 401) throw new Error('webhook aceitou token errado: ' + semToken.status);
  step('webhook com token errado é recusado');

  if (sim) {
    // Conectar
    await abrir(p, '/configuracoes/cobranca');
    await p.fill('#cob-chave', 'uma-chave-qualquer-que-nao-serve');
    await p.getByRole('button', { name: 'Conectar', exact: true }).click();
    await p.locator('#cob-chave-erro').filter({ hasText: 'não parece uma chave de API do Asaas' }).waitFor();
    await p.fill('#cob-chave', '$aact_hmlg_chave_de_teste_e2e');
    await p.getByRole('button', { name: 'Conectar', exact: true }).click();
    await toast(p, 'Conta conectada. A baixa automática está ligada.');
    await p.getByTestId('conta-conectada').getByText('Baixa automática ligada.').waitFor();
    if ((await p.content()).includes('aact_hmlg')) throw new Error('a chave voltou para a tela');
    await shot(p, '02-cobranca-conectada');
    const wh = sim.estado.webhooks[0];
    if (!wh.url.endsWith('/api/webhooks/asaas') || wh.authToken.length < 32) throw new Error('webhook mal configurado');
    step('conta do Asaas conectada e webhook criado sozinho');

    // Cobrança com a resposta perdida: tentar de novo não duplica
    await abrir(p, urls[1]);
    sim.estado.falharProximaCriacao = true;
    await p.getByRole('button', { name: 'Criar cobrança' }).click();
    await toastLike(p, /O Asaas está indisponível agora/);
    await p.getByRole('button', { name: 'Tentar de novo' }).click();
    await toast(p, 'Cobrança criada. Envie o link ao cliente.');
    await p.getByTestId('cobranca').getByText('Aguardando pagamento').waitFor();
    if (sim.estado.pagamentos.length !== 1) throw new Error('cobrança duplicada no Asaas');
    if (await p.getByRole('form', { name: 'Registrar pagamento' }).count()) throw new Error('baixa manual disponível com cobrança aberta');
    const wa = decodeURIComponent(await p.getByRole('link', { name: 'Enviar no WhatsApp' }).getAttribute('href'));
    if (!wa.includes('5511988881234') || !wa.includes('https://sandbox.asaas.com/i/')) throw new Error('link do WhatsApp: ' + wa);
    await shot(p, '03-cobranca-aberta');
    step('resposta perdida: "Tentar de novo" achou a cobrança, sem duplicar');

    // Pagamento, aviso repetido e fora de ordem
    const pag = sim.estado.pagamentos[0];
    Object.assign(pag, { status: 'RECEIVED', billingType: 'PIX', clientPaymentDate: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) });
    const r1 = await avisar(wh.authToken, 'evt_1', 'PAYMENT_RECEIVED', pag);
    const r2 = await avisar(wh.authToken, 'evt_1', 'PAYMENT_RECEIVED', pag);
    const r3 = await avisar(wh.authToken, 'evt_0', 'PAYMENT_CREATED', { ...pag, status: 'PENDING' });
    if (r1.corpo.resultado !== 'processado' || r2.corpo.resultado !== 'repetido' || r3.status !== 200) throw new Error(JSON.stringify([r1, r2, r3]));
    await abrir(p, urls[1]);
    await situacao(p, 'Recebida');
    await p.getByText('Pix · baixa automática').waitFor();
    if (await p.getByRole('button', { name: 'Desfazer pagamento' }).count()) throw new Error('baixa automática não pode ser desfeita à mão');
    await shot(p, '04-baixa-automatica');
    await abrir(p, '/financeiro');
    await resumo(p, 'recebido', '500,00');
    await p.getByTestId('resumo-recebido').getByText(reais('1,99')).waitFor();
    await shot(p, '05-financeiro');
    await p.setViewportSize({ width: 390, height: 844 });
    await p.getByLabel('Abrir menu').click();
    await p.getByRole('navigation', { name: 'Menu principal' }).getByRole('link', { name: 'Financeiro' }).waitFor();
    await shot(p, '06-celular-menu');
    await p.getByLabel('Abrir menu').click();
    await shot(p, '07-celular');
    await abrir(p, urls[2]);
    await shot(p, '08-celular-conta');
    await p.setViewportSize({ width: 1280, height: 720 });
    step('pagamento deu baixa sozinho; aviso repetido e atrasado não mudaram nada');

    // Cancelar cobrança libera a baixa manual
    await abrir(p, urls[2]);
    await p.selectOption('#cobranca-metodo', 'boleto');
    await p.getByRole('button', { name: 'Criar cobrança' }).click();
    await toast(p, 'Cobrança criada. Envie o link ao cliente.');
    await p.getByRole('button', { name: 'Cancelar cobrança' }).click();
    await toast(p, 'Cobrança cancelada. A conta continua em aberto.');
    if (!sim.estado.pagamentos[1].deleted) throw new Error('cobrança não foi cancelada no Asaas');
    await p.getByRole('form', { name: 'Registrar pagamento' }).waitFor();
    step('cobrança cancelada no Asaas e conta liberada');

    // Aviso perdido: "Atualizar situação" busca o estorno
    pag.status = 'REFUNDED';
    await abrir(p, urls[1]);
    await p.getByRole('button', { name: 'Atualizar situação' }).click();
    await toast(p, 'Situação atualizada.');
    await situacao(p, 'Em aberto');
    await p.getByText('O pagamento foi estornado e a conta voltou a ficar aberta.').waitFor();
    step('estorno consultado no Asaas reabriu a conta');

    await abrir(p, '/configuracoes/cobranca');
    await p.getByRole('button', { name: 'Desconectar conta' }).click();
    await p.getByRole('button', { name: 'Desconectar', exact: true }).click();
    await toast(p, 'Conta desconectada. A chave foi apagada.');
    step('conta desconectada');
  } else {
    step('cobrança online não testada aqui (sem E2E_ASAAS_PORTA)');
  }

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 4 passaram');
  await browser.close();
  sim?.fechar();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
