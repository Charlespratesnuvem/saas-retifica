// Teste ponta a ponta da Fase 5: CNPJ com letras, conexão e certificado,
// receita e alíquota do Simples, contador que corrige mas não emite, OS separada
// em NFS-e e NF-e, rejeição e reenvio, resposta perdida, aviso automático, carta
// de correção, cancelamento, notas recebidas, pacote mensal e produção.
// Usa um simulador da Focus NFe: precisa que o app rode com
// FOCUSNFE_API_URL=http://127.0.0.1:<porta> e E2E_FOCUS_PORTA=<porta> aqui.
// Sem o simulador (produção), confere só os cadastros e as pendências.
import { chromium } from 'playwright';
import { unzipSync, strFromU8 } from 'fflate';
import { criarConta, incluirItem } from './_conta.mjs';
import { simuladorFocus, TOKEN_CONTA } from './_focus.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const PORTA = process.env.E2E_FOCUS_PORTA;
const SHOTS = process.env.E2E_SCREENSHOTS;
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICO = process.env.SUPABASE_SERVICE_ROLE_KEY;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/5-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const sfx = Date.now();
const dono = { nome: 'Nina Nota', email: `nina${sfx}@teste.com`, senha: 'senhaForte123' };
const contador = { nome: 'Cadu Contador', email: `cadu${sfx}@teste.com`, senha: 'senhaForte456' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG }));
const reais = (v) => new RegExp('R\\$\\s' + v.replace(/\./g, '\\.'));
const exigir = (ok, msg) => { if (!ok) throw new Error(msg); };

function cnpjComLetras() {
  const letras = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const base = 'A' + Array.from({ length: 11 }, () => letras[Math.floor(Math.random() * 36)]).join('');
  const dv = (s, pesos) => { const r = pesos.reduce((a, w, i) => a + (s.charCodeAt(i) - 48) * w, 0) % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = dv(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return base + d1 + dv(base + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
}

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.getByText(t, { exact: true }).first().waitFor({ timeout: 10000 }).catch(async () => { throw new Error(`esperava "${t}"; na tela: ${await p.locator('[data-sonner-toast]').allInnerTexts()}`); });
const toastLike = (p, re) => p.locator('[data-sonner-toast]').filter({ hasText: re }).first().waitFor();
const situacao = (p, t) => p.getByTestId('situacao-nota').filter({ hasText: t }).waitFor();
async function semLaudo(p, onde) {
  exigir(!/\blaudo/.test((await p.locator('body').innerText()).toLowerCase()), `a palavra proibida apareceu em ${onde}`);
}

async function endereco(p) {
  for (const [c, v] of Object.entries({ cep: '01001-000', logradouro: 'Praça da Sé', numero: '10', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP', codigo_ibge: '3550308' })) {
    await p.fill('#' + c, v);
  }
}

async function osPronta(p) {
  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de Cummins 6BT 5.9' }).click();
  await p.waitForURL(/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click();
  await toast(p, 'Ficha padrão criada. Preencha os valores do manual do fabricante.');

  await abrir(p, '/estoque/pecas/nova');
  await p.fill('#peca-descricao', 'Jogo de bronzinas'); await p.fill('#peca-unidade', 'jg'); await p.fill('#peca-preco_venda', '450,00');
  await p.getByLabel('Cummins 6BT 5.9').check();
  await p.getByRole('button', { name: 'Cadastrar peça' }).click();
  await p.waitForURL(/\/estoque\/pecas\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const entrada = p.getByRole('form', { name: 'Entrada manual' });
  await entrada.getByLabel('Quantidade (jg)').fill('5'); await entrada.getByLabel('Custo unitário (R$)').fill('300');
  await entrada.getByRole('button', { name: 'Lançar entrada' }).click();
  await toast(p, 'Entrada lançada.');

  await abrir(p, '/clientes/novo');
  await p.fill('#nome', 'Pedro Pagador'); await p.fill('#cpf_cnpj', '529.982.247-25');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.waitForURL(/aba=motores/); await p.waitForLoadState('networkidle');
  const urlCliente = p.url().split('?')[0].replace(BASE, '');
  await p.selectOption('#motor-novo-modelo', { label: 'Cummins 6BT 5.9' });
  await p.getByRole('button', { name: 'Cadastrar motor' }).click();
  await toast(p, 'Motor cadastrado.');
  await abrir(p, urlCliente + '?aba=os');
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
  await p.getByText('Em análise', { exact: true }).first().waitFor(); await p.waitForLoadState('networkidle');

  await incluirItem(p, { descricao: 'Retífica do virabrequim', valor: '600' });
  const form = p.getByRole('form', { name: 'Incluir item no orçamento' });
  await form.getByLabel('Peça', { exact: true }).check();
  await form.getByLabel('Da retífica (cobrada)').check();
  await p.selectOption('#item-peca', await p.locator('#item-peca option', { hasText: 'Jogo de bronzinas' }).first().getAttribute('value'));
  await form.getByRole('button', { name: 'Incluir' }).click();
  await p.getByRole('button', { name: 'Remover Jogo de bronzinas' }).waitFor(); await p.waitForLoadState('networkidle');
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
  for (const [botao, s] of [['Enviar para aprovação', 'Aguardando aprovação'], ['Registrar aprovação', 'Aprovada'], ['Iniciar execução', 'Em execução'], ['Marcar como pronta', 'Pronta']]) {
    await p.getByRole('button', { name: botao }).click();
    await p.getByText(s, { exact: true }).first().waitFor(); await p.waitForLoadState('networkidle');
  }
  return { urlOs, urlCliente };
}

async function entrarContador(browser, p) {
  await abrir(p, '/configuracoes/usuarios');
  await p.fill('#convite-email', contador.email); await p.selectOption('#convite-role', 'contador');
  await p.getByRole('button', { name: 'Enviar convite' }).click();
  await p.getByText(`Convite enviado para ${contador.email}.`).waitFor();
  const r = await fetch(`${SUPABASE}/rest/v1/convites?select=token&aceito_em=is.null&email=eq.${encodeURIComponent(contador.email)}`, {
    headers: { apikey: SERVICO, Authorization: `Bearer ${SERVICO}` },
  });
  const token = (await r.json())[0].token;
  const c = await (await browser.newContext()).newPage();
  await abrir(c, '/convite/' + token);
  await c.click(`text=Criar conta com ${contador.email}`);
  await c.waitForURL('**/cadastro**');
  await c.fill('#nome', contador.nome); await c.fill('#email', contador.email); await c.fill('#senha', contador.senha);
  await c.click('button[type=submit]');
  await c.waitForURL('**/convite/**');
  await c.click('text=Aceitar convite');
  await c.waitForURL('**/painel');
  return c;
}

function xmlNota(chave, cnpj) {
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00">
<ide><natOp>Venda</natOp><mod>55</mod><serie>1</serie><nNF>445566</nNF><dhEmi>2026-12-05T10:00:00-03:00</dhEmi></ide>
<emit><CNPJ>60746948000112</CNPJ><xNome>Distribuidora Diesel Ltda</xNome><enderEmit><xMun>Campinas</xMun><UF>SP</UF></enderEmit></emit>
<dest><CNPJ>${cnpj}</CNPJ><xNome>Retifica</xNome></dest>
<det nItem="1"><prod><cProd>BR</cProd><cEAN>SEM GTIN</cEAN><xProd>BRONZINA</xProd><NCM>84833090</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1</qCom><vUnCom>90</vUnCom><vProd>90</vProd></prod>
<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST></ICMS00></ICMS></imposto></det>
<total><ICMSTot><vProd>90</vProd><vFrete>0</vFrete><vSeg>0</vSeg><vDesc>0</vDesc><vOutro>0</vOutro><vIPI>0</vIPI><vST>0</vST><vNF>90</vNF></ICMSTot></total>
</infNFe></NFe><protNFe versao="4.00"><infProt><chNFe>${chave}</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>`;
}

(async () => {
  const sim = PORTA ? await simuladorFocus(Number(PORTA)) : null;
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica Fiscal'); await p.fill('#telefone', '(11) 4000-8888');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');
  const cnpj = cnpjComLetras();
  await abrir(p, '/configuracoes/empresa');
  await p.fill('#cnpj', cnpj.replace(/(.{2})(.{3})(.{3})(.{4})(.{2})/, '$1.$2.$3/$4-$5').toLowerCase());
  await p.fill('#razao_social', 'Retífica Fiscal Ltda');
  await endereco(p);
  await p.getByRole('button', { name: 'Salvar' }).click();
  await toast(p, 'Dados da empresa salvos.');
  step('empresa cadastrada com CNPJ alfanumérico');

  const { urlOs, urlCliente } = await osPronta(p);
  await abrir(p, urlOs);
  await p.getByText('Só criar os rascunhos, para conferir antes').click();
  await p.getByRole('button', { name: 'Gerar notas da OS' }).click();
  await toast(p, '2 rascunhos criados. Confira e envie.');
  await abrir(p, urlOs);
  const notas = p.getByTestId('notas-os');
  const urlNfse = await notas.getByRole('link', { name: /NFS-e de serviço/ }).filter({ hasText: reais('600,00') }).getAttribute('href');
  const urlNfe = await notas.getByRole('link', { name: /NF-e de peças/ }).filter({ hasText: reais('450,00') }).getAttribute('href');
  await shot(p, '01-os-notas');
  await abrir(p, urlNfe);
  for (const t of ['NCM de "Jogo de bronzinas"', 'Conecte o serviço de emissão de notas', 'Inscrição estadual da empresa', 'Endereço completo do cliente, com CEP e código IBGE']) {
    await p.getByTestId('pendencias').getByText(t, { exact: true }).waitFor();
  }
  exigir(!(await p.getByRole('button', { name: /Emitir nota/ }).count()), 'dá para emitir com pendência');
  await semLaudo(p, 'nota fiscal');
  await shot(p, '02-pendencias');
  step('OS pronta separada em NFS-e (R$ 600,00) e NF-e (R$ 450,00), com a lista do que falta');

  const semToken = await fetch(`${BASE}/api/webhooks/fiscal`, { method: 'POST', headers: { Authorization: 'x'.repeat(40) }, body: '{}' });
  exigir(semToken.status === 401, 'webhook aceitou token errado: ' + semToken.status);

  // Contador: corrige, mas não conecta nem emite
  // Em produção o dono faz a parte do contador, para não mandar convite por e-mail.
  const emProducao = Boolean(process.env.E2E_SERVICE_ROLE_KEY);
  const c = emProducao ? p : await entrarContador(browser, p);
  if (!emProducao) c.on('pageerror', (e) => erros.push(e.message));
  await abrir(c, '/configuracoes/fiscal');
  exigir(emProducao || !(await c.locator('#fis-token').count()), 'contador vê a conexão');
  await c.fill('#cfg-ie', '110.042.490.114'); await c.fill('#cfg-cnae', '2950-6/00');
  await c.getByRole('button', { name: 'Salvar dados fiscais' }).click();
  await toast(c, 'Configuração fiscal salva.');
  const meses = c.getByRole('form', { name: 'Receita dos últimos 12 meses' }).locator('input');
  exigir((await meses.count()) === 12, 'a janela não tem 12 meses');
  for (let i = 0; i < 12; i++) await meses.nth(i).fill('100.000,00');
  await c.getByRole('button', { name: 'Salvar receita' }).click();
  await toast(c, 'Receita dos últimos 12 meses salva.');
  await c.getByTestId('aliquotas').getByText(/13,03% efetiva, 4ª faixa/).waitFor();
  await c.getByTestId('aliquotas').getByText(/8,825% efetiva, 4ª faixa/).waitFor();
  await shot(c, '03-contador-config');
  await abrir(c, '/fiscal/cadastros');
  await c.locator('summary', { hasText: 'Jogo de bronzinas' }).click();
  const fp = c.getByRole('form', { name: 'Dados fiscais de Jogo de bronzinas' });
  await fp.getByLabel('NCM').fill('123'); await fp.getByRole('button', { name: 'Salvar' }).click();
  await fp.getByText('NCM tem 8 dígitos').waitFor();
  await fp.getByLabel('NCM').fill('8483.30.90'); await fp.getByLabel('Origem').selectOption('0');
  await fp.getByRole('button', { name: 'Salvar' }).click();
  await toast(c, 'Dados fiscais da peça salvos.');
  await abrir(c, urlNfe);
  await c.locator('summary', { hasText: 'Corrigir tributação' }).click();
  const fi = c.getByRole('form', { name: 'Tributação de Jogo de bronzinas' });
  await fi.getByLabel('NCM').fill('84833090'); await fi.getByLabel('Origem').selectOption('0');
  await fi.getByLabel('CFOP').fill('5999');
  await fi.getByRole('button', { name: 'Salvar tributação' }).click();
  await toast(c, 'Tributação do item salva nesta nota.');
  exigir(!(await c.getByRole('button', { name: /Emitir|Enviar de novo/ }).count()), 'contador consegue emitir');
  await abrir(c, '/configuracoes/fiscal');
  await c.getByRole('button', { name: 'Marcar como conferido' }).click();
  await toast(c, 'Dados fiscais marcados como conferidos.');
  step(`${emProducao ? 'dono' : 'contador'} preencheu inscrição, receita (alíquotas 13,03% e 8,825%), NCM e conferiu`);

  await abrir(p, urlCliente);
  await endereco(p);
  await p.getByRole('button', { name: 'Salvar', exact: true }).click();
  await toast(p, 'Dados do cliente salvos.');

  if (sim) {
    await abrir(p, '/configuracoes/fiscal');
    await p.fill('#fis-token', 'um-token-que-nao-serve'); await p.getByRole('button', { name: 'Conectar', exact: true }).click();
    await p.locator('#fis-token-erro').filter({ hasText: 'recusou o token' }).waitFor();
    await p.fill('#fis-token', TOKEN_CONTA); await p.getByRole('button', { name: 'Conectar', exact: true }).click();
    await toast(p, 'Focus NFe conectada.');
    await p.getByRole('form', { name: 'Enviar certificado digital' }).waitFor();
    exigir(sim.estado.empresa.cnpj === cnpj && sim.estado.empresa.inscricao_estadual === '110042490114', 'cadastro no serviço');
    exigir(sim.estado.hooks.length === 5, 'avisos ligados: ' + sim.estado.hooks.length);
    const cert = p.getByRole('form', { name: 'Enviar certificado digital' });
    const enviar = async (senha) => {
      await cert.getByLabel(/Arquivo do e-CNPJ/).setInputFiles({ name: 'empresa.pfx', mimeType: 'application/x-pkcs12', buffer: Buffer.from('pfx-de-teste') });
      await cert.getByLabel('Senha do certificado').fill(senha); await cert.getByRole('button', { name: 'Enviar certificado' }).click();
    };
    await enviar('errada'); await toastLike(p, /Senha do certificado incorreta/);
    await enviar('senha-certa'); await toast(p, 'Certificado enviado.');
    await p.getByTestId('situacao-fiscal').getByText(/Certificado digital: vale até/).waitFor();
    exigir(!(await p.content()).includes(TOKEN_CONTA), 'o token voltou para a tela');
    await shot(p, '04-conectada');
    step('serviço conectado, senha errada recusada, certificado aceito');

    // NF-e: rejeição, correção, resposta perdida
    await abrir(p, urlNfe);
    await p.getByRole('button', { name: 'Emitir nota de teste' }).click();
    await toastLike(p, /A nota foi rejeitada/);
    await situacao(p, 'Rejeitada');
    await p.getByText('Rejeição: CFOP inválido para a operação').first().waitFor();
    await shot(p, '05-rejeitada');
    await p.locator('summary', { hasText: 'Corrigir tributação' }).click();
    const f2 = p.getByRole('form', { name: 'Tributação de Jogo de bronzinas' });
    await f2.getByLabel('CFOP').fill('5102'); await f2.getByRole('button', { name: 'Salvar tributação' }).click();
    await toast(p, 'Tributação do item salva nesta nota.');
    sim.estado.perderProximaResposta = true;
    await p.getByRole('button', { name: 'Enviar de novo' }).click();
    await toastLike(p, /Nota enviada/);
    await situacao(p, 'Processando');
    await p.getByRole('button', { name: 'Conferir situação' }).click();
    await situacao(p, 'Autorizada');
    exigir(sim.estado.enviosNfe === 2, 'NF-e enviada vezes demais: ' + sim.estado.enviosNfe);
    const refNfe = urlNfe.split('/').pop();
    const corpo = sim.nota('homologacao', refNfe).corpo;
    exigir(corpo.cnpj_emitente === cnpj && corpo.valor_total === 450 && corpo.items.length === 1 && corpo.items[0].icms_situacao_tributaria === '102', 'corpo da NF-e: ' + JSON.stringify(corpo));
    exigir(corpo.formas_pagamento[0].forma_pagamento === '91', 'forma de pagamento: ' + JSON.stringify(corpo.formas_pagamento));
    await shot(p, '06-autorizada');
    step('NF-e rejeitada, corrigida e autorizada; a resposta perdida não duplicou a nota');

    // NFS-e: assíncrona, com aviso
    await abrir(p, urlNfse);
    await p.getByRole('button', { name: 'Emitir nota de teste' }).click();
    await situacao(p, 'Processando');
    const refNfse = urlNfse.split('/').pop();
    const nfse = sim.nota('homologacao', refNfse);
    exigir(nfse.corpo.numero_dps === 1 && nfse.corpo.codigo_tributacao_nacional_iss === '140301' && nfse.corpo.percentual_total_tributos_simples_nacional === 13.03, 'corpo da NFS-e: ' + JSON.stringify(nfse.corpo));
    sim.autorizar(nfse);
    const hook = sim.estado.hooks.find((h) => h.event === 'nfsen');
    const aviso = await fetch(`${BASE}/api/webhooks/fiscal`, { method: 'POST', headers: { Authorization: hook.authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: refNfse, status: 'cancelado' }) });
    exigir(aviso.status === 200, 'aviso: ' + aviso.status);
    await abrir(p, urlNfse);
    await situacao(p, 'Autorizada');
    step('NFS-e autorizada pelo aviso; o conteúdo falso do aviso foi ignorado');

    const pdf = await p.request.get(`${BASE}${urlNfe}/arquivo?tipo=pdf`);
    const xml = await p.request.get(`${BASE}${urlNfe}/arquivo?tipo=xml`);
    exigir((await pdf.body()).toString().startsWith('%PDF') && (await xml.text()).includes('ção'), 'arquivos da nota');

    await abrir(p, urlNfe);
    await p.fill('#carta-texto', 'Corrige o número de série do motor nas observações.');
    await p.getByRole('button', { name: 'Enviar carta' }).click();
    await toast(p, 'Carta de correção registrada.');
    await abrir(p, urlNfse);
    await p.fill('#cancelar-motivo', 'curto'); await p.getByRole('button', { name: 'Cancelar nota' }).click();
    await p.getByText('Explique em pelo menos 15 caracteres').waitFor();
    await p.fill('#cancelar-motivo', 'Serviço lançado com valor errado'); await p.getByRole('button', { name: 'Cancelar nota' }).click();
    await situacao(p, 'Cancelada');
    step('carta de correção enviada e NFS-e cancelada com motivo');

    // Nota do fornecedor
    const chave = ('351212' + '60746948000112' + '55001' + sfx + '0'.repeat(44)).slice(0, 44);
    sim.estado.xmls[chave] = xmlNota(chave, cnpj);
    sim.estado.recebidas.push({ chave_nfe: chave, nome_emitente: 'Distribuidora Diesel', documento_emitente: '60746948000112', valor_total: '90.00', data_emissao: '2026-12-05T10:00:00-03:00', situacao: 'autorizada', manifestacao_destinatario: null, nfe_completa: false, versao: 5 });
    await abrir(p, '/fiscal/recebidas');
    await p.getByRole('button', { name: 'Buscar na SEFAZ agora' }).click();
    const rec = p.getByTestId('nota-recebida').filter({ hasText: 'Distribuidora Diesel' });
    await rec.waitFor();
    exigir(!(await rec.getByRole('button', { name: 'Lançar no estoque' }).count()), 'importa sem XML completo');
    await rec.getByText('Manifestar').click();
    await rec.getByRole('button', { name: 'Registrar na SEFAZ' }).click();
    await toastLike(p, /Ciência registrada/);
    await p.waitForLoadState('networkidle');
    await p.getByRole('button', { name: 'Buscar na SEFAZ agora' }).click();
    await rec.getByRole('button', { name: 'Lançar no estoque' }).click();
    await p.waitForURL(/\/estoque\/notas\/[0-9a-f-]{36}$/);
    await p.getByText('BRONZINA').first().waitFor();
    exigir(sim.estado.manifestos[0].tipo === 'ciencia', 'manifestação');
    step('nota do fornecedor veio da SEFAZ, teve ciência e foi para a conferência do estoque');

    // Pacote do mês, pelo contador
    const mes = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
    const zip = await c.request.get(`${BASE}/fiscal/xmls?mes=${mes}`);
    const arq = unzipSync(new Uint8Array(await zip.body()));
    const nomes = Object.keys(arq);
    const tem = (re) => nomes.some((n) => re.test(n));
    exigir(tem(/teste-sem-valor-fiscal\/autorizadas\/nfe-/) && tem(/canceladas\/nfse-.*cancelamento/) && tem(/cartas-de-correcao\//), 'zip: ' + nomes.join(', '));
    exigir(strFromU8(arq['resumo.csv']).includes('"450,00"'), 'resumo.csv');
    step('contador baixou o pacote do mês separado por situação');

    // Produção
    await abrir(p, '/configuracoes/fiscal');
    await p.getByRole('button', { name: 'Ligar produção' }).click(); await p.getByRole('button', { name: 'Confirmar' }).click();
    await toastLike(p, /Produção ligada/);
    await abrir(p, urlOs);
    await p.getByText('Só criar os rascunhos, para conferir antes').click();
  await p.getByRole('button', { name: 'Gerar notas da OS' }).click();
    await toast(p, '2 rascunhos criados. Confira e envie.');
    await abrir(p, '/fiscal?situacao=rascunho');
    await p.getByRole('link', { name: /NF-e de peças/ }).click();
    await p.waitForURL(/\/fiscal\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
    await p.getByRole('button', { name: 'Emitir nota', exact: true }).click(); await p.getByRole('button', { name: 'Confirmar' }).click();
    await situacao(p, 'Autorizada');
    exigir(sim.nota('producao', p.url().split('/').pop())?.corpo.items[0].codigo_ncm === '84833090', 'NF-e de produção com o NCM corrigido no cadastro');
    await abrir(p, '/fiscal');
    await semLaudo(p, 'lista de notas');
    await shot(p, '07-lista');
    await p.setViewportSize({ width: 390, height: 844 });
    await shot(p, '08-celular-lista');
    await abrir(p, '/configuracoes/fiscal'); await shot(p, '09-celular-config');
    step('produção ligada: a nota de teste não impediu a de verdade');
    sim.fechar();
  }

  exigir(!erros.length, 'erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos da Fase 5 passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
