// Teste ponta a ponta da Fase 3: cadastro de peça com motor compatível,
// importação do XML da nota de compra (vínculo, fator de conversão, criar
// peça a partir do item), custo médio, peça do estoque no orçamento,
// reserva na aprovação, bloqueio da OS pronta sem saldo, entrada manual e
// baixa. Peça do cliente não mexe no estoque.
import { chromium } from "playwright";
import { criarConta, incluirItem } from "./_conta.mjs";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/3-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Edu Estoque', email: `edu${sfx}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG }));
const reais = (v) => new RegExp('R\\$\\s' + v.replace(/\./g, '\\.'));

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.getByText(t, { exact: true }).first().waitFor();
const toastLike = (p, re) => p.locator('[data-sonner-toast]').filter({ hasText: re }).first().waitFor();
async function semLaudo(p, onde) {
  const texto = (await p.locator('body').innerText()).toLowerCase();
  if (/\blaudo/.test(texto)) throw new Error(`a palavra proibida apareceu em ${onde}`);
}
async function valorCard(p, rotulo) {
  return (await p.getByTestId(`peca-${rotulo}`).innerText()).replace(/\s+/g, ' ').trim();
}

// XML de NF-e de compra (modelo 55) com dois itens: bronzinas em caixa e um item de consumo.
function xmlNota(chave) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
<NFe><infNFe Id="NFe${chave}" versao="4.00">
<ide><cUF>35</cUF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>${String(sfx).slice(-6)}</nNF>
<dhEmi>2026-12-05T10:00:00-03:00</dhEmi></ide>
<emit><CNPJ>60746948000112</CNPJ><xNome>Distribuidora Diesel Ltda</xNome><xFant>DieselPeças</xFant>
<enderEmit><xMun>Campinas</xMun><UF>SP</UF><fone>1932221111</fone></enderEmit><IE>123456789</IE></emit>
<dest><CNPJ>11222333000181</CNPJ><xNome>Retifica</xNome></dest>
<det nItem="1"><prod><cProd>BR-6BT</cProd><cEAN>7891234567895</cEAN><xProd>JOGO BRONZINA MANCAL 6BT STD CX C/2</xProd>
<NCM>84833090</NCM><CFOP>5102</CFOP><uCom>CX</uCom><qCom>1.0000</qCom><vUnCom>800.00</vUnCom><vProd>800.00</vProd>
<cEANTrib>7891234567895</cEANTrib><vFrete>40.00</vFrete></prod>
<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST></ICMS00></ICMS></imposto></det>
<det nItem="2"><prod><cProd>CONS-01</cProd><cEAN>SEM GTIN</cEAN><xProd>DESENGRAXANTE 5L</xProd>
<NCM>34029039</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>60.00</vUnCom><vProd>60.00</vProd></prod>
<imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>
<total><ICMSTot><vProd>860.00</vProd><vFrete>40.00</vFrete><vSeg>0</vSeg><vDesc>0</vDesc><vOutro>0</vOutro>
<vIPI>0</vIPI><vST>0</vST><vNF>900.00</vNF></ICMSTot></total>
<cobr><dup><nDup>001</nDup><dVenc>2027-01-05</dVenc><vDup>900.00</vDup></dup></cobr>
</infNFe></NFe>
<protNFe versao="4.00"><infProt><chNFe>${chave}</chNFe><cStat>100</cStat></infProt></protNFe>
</nfeProc>`;
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica Estoque'); await p.fill('#telefone', '(11) 4000-6666');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');

  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de Cummins 6BT 5.9' }).click();
  await p.waitForURL(/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click();
  await toast(p, 'Ficha padrão criada. Preencha os valores do manual do fabricante.');

  // Cadastro de peça
  await abrir(p, '/estoque');
  await p.getByText('Nenhuma peça cadastrada ainda.', { exact: false }).waitFor();
  await p.getByRole('link', { name: 'Nova peça' }).click();
  await p.waitForURL('**/estoque/pecas/nova'); await p.waitForLoadState('networkidle');
  await p.fill('#peca-descricao', 'Jogo de bronzinas de mancal 6BT');
  await p.fill('#peca-fabricante', 'Metal Leve');
  await p.fill('#peca-unidade', 'jg');
  await p.fill('#peca-estoque_minimo', '1');
  await p.fill('#peca-preco_venda', '450,00');
  await p.fill('#peca-preco_oficina', '400');
  await p.fill('#peca-ncm', '8483.30.90');
  await p.getByLabel('Cummins 6BT 5.9').check();
  await p.getByRole('button', { name: 'Cadastrar peça' }).click();
  await p.waitForURL(/\/estoque\/pecas\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const urlPeca = p.url().replace(BASE, '');
  await p.getByText('P00001', { exact: false }).first().waitFor();
  if ((await valorCard(p, 'Saldo')) !== '0 jg') throw new Error('saldo inicial inesperado: ' + await valorCard(p, 'Saldo'));
  step('peça cadastrada com código automático P00001, preço por perfil e motor compatível');

  // Nota de compra (XML)
  const chave = ('3512' + String(sfx) + '0'.repeat(44)).slice(0, 44);
  await abrir(p, '/estoque/notas');
  await p.setInputFiles('#nota-xml', { name: 'nfe.xml', mimeType: 'text/xml', buffer: Buffer.from(xmlNota(chave)) });
  await p.getByRole('button', { name: 'Importar' }).click();
  await p.waitForURL(/\/estoque\/notas\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const urlNota = p.url().replace(BASE, '');
  await p.getByText('DieselPeças', { exact: false }).first().waitFor();
  await p.getByRole('button', { name: 'Faltam 2 itens' }).waitFor();
  step('XML importado: fornecedor criado e 2 itens para conferir');

  const sel1 = p.getByLabel('Peça do item 1');
  const opc = await sel1.locator('option', { hasText: 'Jogo de bronzinas de mancal 6BT' }).getAttribute('value');
  await sel1.selectOption(opc);
  await toast(p, 'Item ligado à peça.');
  await p.waitForLoadState('networkidle');
  await p.getByLabel('Fator de conversão do item 1').fill('2');
  await p.getByLabel('Fator de conversão do item 1').blur();
  await toast(p, 'Item ligado à peça.');
  await p.getByTestId('item-nota-1').getByText(reais('420,00')).waitFor();
  await p.getByTestId('item-nota-2').getByRole('button', { name: 'Criar peça' }).click();
  await toast(p, 'Peça cadastrada a partir do item. Complete preço e estoque mínimo depois.');
  await p.waitForLoadState('networkidle');
  await shot(p, '01-nota-conferencia');
  await p.getByRole('button', { name: 'Lançar no estoque' }).click();
  await toast(p, 'Nota lançada no estoque.');
  await p.getByText('Lançada', { exact: true }).first().waitFor();
  step('nota conferida (caixa com 2, item de consumo virou peça) e lançada');

  await abrir(p, urlPeca);
  if ((await valorCard(p, 'Saldo')) !== '2 jg') throw new Error('saldo após a nota: ' + await valorCard(p, 'Saldo'));
  if (!reais('420,00').test(await valorCard(p, 'Custo médio'))) throw new Error('custo médio: ' + await valorCard(p, 'Custo médio'));
  await p.getByText('Entrada por nota').waitFor();
  step('saldo 2 jg com custo médio R$ 420,00 ((800 + 40 de frete) / 2)');

  // Cliente, motor e OS
  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Pedro Estoque');
  await p.fill('#cpf_cnpj', '529.982.247-25');
  await p.fill('#whatsapp', '(11) 98888-1234');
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

  // Orçamento com peça do estoque
  const form = p.getByRole('form', { name: 'Incluir item no orçamento' });
  await form.getByLabel('Peça', { exact: true }).check();
  await form.getByLabel('Da retífica (cobrada)').check();
  const grupo = p.locator('#item-peca optgroup[label="Compatíveis com este motor"]');
  const opcaoPeca = grupo.locator('option', { hasText: 'Jogo de bronzinas de mancal 6BT' });
  if (!(await opcaoPeca.innerText()).includes('disp. 2 jg')) throw new Error('disponível não aparece no orçamento');
  await p.selectOption('#item-peca', await opcaoPeca.getAttribute('value'));
  if ((await p.inputValue('#item-valor')) !== '450,00') throw new Error('preço da peça não foi sugerido');
  await form.getByLabel('Qtd.').fill('3');
  await p.getByText('Disponível menor que a quantidade', { exact: false }).waitFor();
  await form.getByRole('button', { name: 'Incluir' }).click();
  await p.getByRole('button', { name: 'Remover Jogo de bronzinas de mancal 6BT' }).waitFor();
  await p.waitForLoadState('networkidle');
  await p.getByText('do estoque (reserva na aprovação)').waitFor();
  await incluirItem(p, { descricao: 'Retífica do virabrequim', valor: '600' });
  await incluirItem(p, { descricao: 'Pistões', quantidade: '6', peca: 'cliente' });
  await p.getByTestId('total-orcamento').filter({ hasText: reais('1.950,00') }).waitFor();
  step('orçamento com a peça do estoque (preço sugerido e aviso de falta), serviço e peça do cliente');

  // Análise e aprovação
  await p.getByRole('link', { name: 'Fazer análise' }).click();
  await p.waitForURL(/\/analise$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Iniciar análise' }).click();
  await toast(p, 'Análise iniciada.');
  await p.getByLabel('Altura posição 1 leitura').fill('112,5');
  await p.getByRole('button', { name: 'Salvar medições' }).click();
  await toast(p, 'Medições salvas.');
  await p.fill('#diagnostico', 'Mancais fora da tolerância; trocar bronzinas.');
  await p.getByRole('button', { name: 'Salvar diagnóstico' }).click();
  await toast(p, 'Diagnóstico salvo.');
  await p.getByRole('button', { name: 'Concluir análise' }).click();
  await toast(p, 'Análise concluída.');
  await abrir(p, urlOs);
  for (const [botao, situacao] of [
    ['Enviar para aprovação', 'Aguardando aprovação'],
    ['Registrar aprovação', 'Aprovada'],
  ]) {
    await p.getByRole('button', { name: botao }).click();
    await p.getByText(situacao, { exact: true }).first().waitFor();
    await p.waitForLoadState('networkidle');
  }
  await abrir(p, urlOs);
  await p.getByText('reservada no estoque').waitFor();
  step('aprovação reservou a peça do estoque');

  await abrir(p, urlPeca);
  if ((await valorCard(p, 'Reservado para OS')) !== '3') throw new Error('reservado: ' + await valorCard(p, 'Reservado para OS'));
  if ((await valorCard(p, 'Disponível')) !== '-1') throw new Error('disponível: ' + await valorCard(p, 'Disponível'));
  await p.getByText('Faltam 1 jg para atender as OS aprovadas', { exact: false }).waitFor();
  await abrir(p, '/estoque?filtro=comprar');
  await p.getByRole('link', { name: 'Jogo de bronzinas de mancal 6BT' }).waitFor();
  await shot(p, '02-a-comprar');
  step('peça aparece em "A comprar" com disponível −1');

  // OS não fica pronta sem saldo
  await abrir(p, urlOs);
  await p.getByRole('button', { name: 'Iniciar execução' }).click();
  await p.getByText('Em execução', { exact: true }).first().waitFor();
  await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Marcar como pronta' }).click();
  await toastLike(p, /Falta peça no estoque: Jogo de bronzinas de mancal 6BT \(P00001\) tem saldo 2 e a OS precisa de 3/);
  await abrir(p, urlOs);
  await p.getByText('Em execução', { exact: true }).first().waitFor();
  step('sem saldo a OS não fica pronta e a mensagem diz o que falta');

  // Entrada manual e baixa
  await abrir(p, urlPeca);
  const entrada = p.getByRole('form', { name: 'Entrada manual' });
  await entrada.getByLabel('Quantidade (jg)').fill('1');
  await entrada.getByLabel('Custo unitário (R$)').fill('390');
  await entrada.getByRole('button', { name: 'Lançar entrada' }).click();
  await toast(p, 'Entrada lançada.');
  await p.waitForLoadState('networkidle');
  await abrir(p, urlPeca);
  if ((await valorCard(p, 'Saldo')) !== '3 jg') throw new Error('saldo após entrada manual: ' + await valorCard(p, 'Saldo'));
  if (!reais('410,00').test(await valorCard(p, 'Custo médio'))) throw new Error('custo médio após entrada: ' + await valorCard(p, 'Custo médio'));

  await abrir(p, urlOs);
  await p.getByRole('button', { name: 'Marcar como pronta' }).click();
  await p.getByText('Pronta', { exact: true }).first().waitFor();
  await abrir(p, urlOs);
  await p.getByText('baixada do estoque').waitFor();
  await semLaudo(p, 'página da OS');
  await abrir(p, urlPeca);
  if ((await valorCard(p, 'Saldo')) !== '0 jg') throw new Error('saldo após baixa: ' + await valorCard(p, 'Saldo'));
  if ((await valorCard(p, 'Reservado para OS')) !== '0') throw new Error('reserva não foi consumida');
  await p.getByText('Saída para OS').waitFor();
  await shot(p, '03-peca-movimentos');
  step('entrada manual (custo médio R$ 410,00) e baixa de 3 jg quando a OS ficou pronta');

  // A peça do cliente nunca entrou no estoque
  await abrir(p, '/estoque?q=pistoes');
  await p.getByText('Nenhuma peça encontrada com esses filtros.').waitFor();
  await abrir(p, urlNota);
  await p.getByRole('button', { name: 'Estornar entrada' }).click();
  await p.getByLabel('Motivo do estorno').fill('Teste de estorno');
  await p.getByRole('button', { name: 'Confirmar estorno' }).click();
  await toastLike(p, /Estoque insuficiente de Jogo de bronzinas de mancal 6BT/);
  step('peça do cliente fora do estoque; estorno sem saldo é recusado');
  await semLaudo(p, 'nota de entrada');

  if (erros.length) throw new Error('erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 3 passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
