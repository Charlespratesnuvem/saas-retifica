// Teste ponta a ponta do faturamento automático: cliente, motor e OS numa tela,
// endereço pelo CEP e empresa pelo CNPJ, Faturar OS com boletos e notas, nota
// que sai sozinha no pagamento, pendência que se resolve sozinha e custo da OS.
// CEP e CNPJ são simulados no navegador. A parte de cobrança e notas usa os
// simuladores do Asaas e da Focus (mesmas variáveis das Fases 4 e 5).
import { chromium } from 'playwright';
import { criarConta, incluirItem } from './_conta.mjs';
import { simuladorAsaas } from './_asaas.mjs';
import { simuladorFocus, TOKEN_CONTA } from './_focus.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const SHOTS = process.env.E2E_SCREENSHOTS;
const COM_SERVICOS = process.env.E2E_ASAAS_PORTA && process.env.E2E_FOCUS_PORTA;
const shot = async (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/5b-${n}.png`, fullPage: true });
const step = (m) => console.log('•', m);
const exigir = (ok, msg) => { if (!ok) throw new Error(msg); };
const dono = { nome: 'Flora Fatura', email: `flora${Date.now()}@teste.com`, senha: 'senhaForte123' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const reais = (v) => new RegExp('R\\$\\s' + v.replace(/\./g, '\\.'));
const CNPJ_OFICINA = '11.222.333/0001-81';

/** O CNPJ da empresa é único no sistema: um novo por rodada. */
function cnpjNovo() {
  const base = String(Date.now()).slice(-8) + '0001';
  const dv = (s, pesos) => { const r = pesos.reduce((a, w, i) => a + Number(s[i]) * w, 0) % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = dv(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return base + d1 + dv(base + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
}

async function abrir(p, caminho) { await p.goto(BASE + caminho); await p.waitForLoadState('networkidle'); }
const toast = (p, t) => p.locator('[data-sonner-toast]').filter({ hasText: t }).first().waitFor({ timeout: 15000 }).catch(async () => { throw new Error(`esperava "${t}"; na tela: ${await p.locator('[data-sonner-toast]').allInnerTexts()}`); });
async function esperar(teste, msg) {
  for (let i = 0; i < 60; i++) { if (await teste()) return; await new Promise((r) => setTimeout(r, 500)); }
  throw new Error(msg);
}

async function simularConsultas(p) {
  const estado = { viacepFora: false, semIbge: false, ceps: 0 };
  await p.route('https://viacep.com.br/**', (r) => {
    if (estado.viacepFora) return r.abort();
    estado.ceps++;
    const partes = new URL(r.request().url()).pathname.split('/').filter(Boolean);
    const e = { cep: '01310-100', logradouro: 'Avenida Paulista', complemento: 'de 612 a 1510', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP', ibge: '3550308' };
    if (partes.length > 3) return r.fulfill({ json: [e] });
    return r.fulfill({ json: partes[1] === '99999999' ? { erro: 'true' } : e });
  });
  await p.route('https://brasilapi.com.br/**', (r) => r.request().url().includes('/cep/')
    ? r.fulfill({ json: { cep: '01310100', state: 'SP', city: 'São Paulo', neighborhood: 'Bela Vista', street: 'Avenida Paulista', ...(estado.semIbge ? {} : { ibge: { city: '3550308', state: '35' } }) } })
    : r.fulfill({ json: { razao_social: 'OFICINA DO ZE LTDA', nome_fantasia: 'OFICINA DO ZE', descricao_situacao_cadastral: 'ATIVA', descricao_tipo_de_logradouro: 'RUA', logradouro: 'DAS FLORES', numero: '55', complemento: '', bairro: 'CENTRO', municipio: 'SAO PAULO', codigo_municipio_ibge: 3550308, uf: 'SP', cep: '01001000', ddd_telefone_1: '1133334444', email: null } }));
  return estado;
}

/** Da OS aberta até pronta, com serviço de R$ 600 e uma peça da retífica de R$ 450. */
async function levarAtePronta(p, urlOs) {
  await p.getByRole('button', { name: 'Marcar pendentes como recebidos' }).click();
  await p.getByText('(completa)').waitFor();
  await p.setInputFiles('input[type=file]', Array.from({ length: 4 }, (_, i) => ({ name: `f${i}.png`, mimeType: 'image/png', buffer: PNG })));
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
  await p.getByRole('link', { name: 'Fazer análise' }).click();
  await p.waitForURL(/\/analise$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Iniciar análise' }).click(); await toast(p, 'Análise iniciada.');
  await p.getByLabel('Altura posição 1 leitura').fill('112,5');
  await p.getByRole('button', { name: 'Salvar medições' }).click(); await toast(p, 'Medições salvas.');
  await p.fill('#diagnostico', 'Motor recuperável.');
  await p.getByRole('button', { name: 'Salvar diagnóstico' }).click(); await toast(p, 'Diagnóstico salvo.');
  await p.getByRole('button', { name: 'Concluir análise' }).click(); await toast(p, 'Análise concluída.');
  await abrir(p, urlOs);
  for (const [botao, s] of [['Enviar para aprovação', 'Aguardando aprovação'], ['Registrar aprovação', 'Aprovada'], ['Iniciar execução', 'Em execução'], ['Marcar como pronta', 'Pronta']]) {
    await p.getByRole('button', { name: botao }).click();
    await p.getByText(s, { exact: true }).first().waitFor(); await p.waitForLoadState('networkidle');
  }
}

(async () => {
  const asaas = COM_SERVICOS ? await simuladorAsaas(Number(process.env.E2E_ASAAS_PORTA)) : null;
  const focus = COM_SERVICOS ? await simuladorFocus(Number(process.env.E2E_FOCUS_PORTA)) : null;
  const browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));
  const consultas = await simularConsultas(p);

  await criarConta(p, BASE, dono);
  await p.fill('#nome_fantasia', 'Retífica Automática'); await p.fill('#telefone', '(11) 4000-9999');
  await p.click('button[type=submit]');
  await p.waitForURL('**/painel');

  // Empresa: CEP não apaga correção e o serviço reserva responde
  await abrir(p, '/configuracoes/empresa');
  await p.fill('#razao_social', 'Retífica Automática Ltda');
  await p.fill('#cnpj', cnpjNovo()); await p.press('#cnpj', 'Tab');
  await p.getByText('Dados preenchidos pela Receita.', { exact: false }).waitFor();
  exigir(await p.inputValue('#razao_social') === 'Retífica Automática Ltda', 'CNPJ sobrescreveu a razão social');
  exigir(await p.inputValue('#logradouro') === 'RUA DAS FLORES' && consultas.ceps === 0, 'endereço do CNPJ');
  await p.fill('#cep', '01310-100'); await p.press('#cep', 'Tab');
  await p.getByText('Endereço preenchido. Falta o número.').waitFor();
  await p.fill('#logradouro', 'Av. Paulista, corrigida'); await p.focus('#cep'); await p.press('#cep', 'Tab');
  await p.waitForTimeout(500);
  exigir(await p.inputValue('#logradouro') === 'Av. Paulista, corrigida', 'o CEP apagou a correção');
  await p.fill('#cep', '99999-999'); await p.press('#cep', 'Tab');
  await p.getByText('CEP não encontrado.', { exact: false }).waitFor();
  consultas.viacepFora = true;
  await p.fill('#cep', '01310-200'); await p.press('#cep', 'Tab');
  await p.getByText('Endereço preenchido. Falta o número.').waitFor();
  exigir(await p.inputValue('#codigo_ibge') === '3550308', 'IBGE pelo serviço reserva');
  consultas.semIbge = true;
  await p.fill('#cep', '01310-300'); await p.press('#cep', 'Tab');
  await p.getByText('Informe o número e o código IBGE', { exact: false }).waitFor();
  exigir(await p.inputValue('#codigo_ibge') === '', 'ficou o IBGE do CEP anterior');
  consultas.viacepFora = false;
  await p.fill('#numero', '1000');
  await p.getByRole('button', { name: 'Não sei o CEP' }).click();
  await p.getByRole('button', { name: /01310-100/ }).click();
  exigir(await p.inputValue('#codigo_ibge') === '3550308', 'IBGE pela busca de rua');
  await p.getByRole('button', { name: 'Salvar' }).click(); await toast(p, 'Dados da empresa salvos.');
  step('empresa pelo CNPJ e endereço pelo CEP, sem apagar o que foi digitado');

  await abrir(p, '/configuracoes/motores');
  await p.getByRole('link', { name: 'Ficha técnica de Cummins 6BT 5.9' }).click();
  await p.waitForURL(/motores\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Criar ficha padrão' }).click(); await toast(p, 'Ficha padrão criada.');
  await abrir(p, '/estoque/pecas/nova');
  await p.fill('#peca-descricao', 'Jogo de bronzinas'); await p.fill('#peca-unidade', 'jg'); await p.fill('#peca-preco_venda', '450,00');
  await p.getByLabel('Cummins 6BT 5.9').check();
  await p.getByRole('button', { name: 'Cadastrar peça' }).click();
  await p.waitForURL(/\/estoque\/pecas\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const entrada = p.getByRole('form', { name: 'Entrada manual' });
  await entrada.getByLabel('Quantidade (jg)').fill('5'); await entrada.getByLabel('Custo unitário (R$)').fill('300');
  await entrada.getByRole('button', { name: 'Lançar entrada' }).click(); await toast(p, 'Entrada lançada.');

  // Cliente + motor + OS numa tela, a partir do CNPJ digitado na busca
  await abrir(p, '/os/nova');
  await p.fill('#busca-cliente', CNPJ_OFICINA);
  await p.getByRole('button', { name: 'Cadastrar novo cliente' }).click();
  await p.getByText('Dados preenchidos pela Receita.', { exact: false }).waitFor();
  exigir(await p.inputValue('#nome') === 'OFICINA DO ZE' && await p.inputValue('#cidade') === 'SAO PAULO', 'cliente pelo CNPJ');
  await p.fill('#email', 'ze@teste.com');
  await shot(p, '01-nova-os-cliente');
  await p.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await p.getByTestId('cliente-escolhido').filter({ hasText: 'OFICINA DO ZE' }).waitFor();
  await p.selectOption('#motor-novo-modelo', { label: 'Cummins 6BT 5.9' });
  await p.getByRole('button', { name: 'Cadastrar motor' }).click(); await toast(p, 'Motor cadastrado.');
  await p.getByRole('button', { name: 'Cadastrar outro motor' }).waitFor();
  exigir(await p.inputValue('#motor_id'), 'o motor novo não ficou escolhido');
  await p.fill('#relato_cliente', 'Baixa pressão de óleo');
  await shot(p, '02-nova-os-pronta');
  await p.getByRole('button', { name: 'Abrir OS' }).click();
  await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
  const os1 = p.url().replace(BASE, '');
  step('cliente, motor e OS cadastrados numa tela só');
  await levarAtePronta(p, os1);

  // Custo e resultado: 1.050 - 300 (peça) - 100 (terceiro)
  await abrir(p, os1);
  await p.getByText('Lançar custo desta OS').click();
  const custo = p.getByRole('form', { name: 'Lançar custo da OS' });
  await custo.getByLabel('Descrição').fill('Solda do bloco'); await custo.getByLabel('Valor (R$)').fill('100');
  await custo.getByRole('button', { name: 'Lançar custo' }).click(); await toast(p, 'Custo lançado nas contas a pagar.');
  await p.getByTestId('lucro-os').filter({ hasText: reais('650,00') }).waitFor();
  await abrir(p, '/financeiro?tipo=pagar');
  await p.getByRole('link', { name: 'Solda do bloco' }).click();
  await p.waitForURL(/\/financeiro\/[0-9a-f-]{36}$/);
  await p.getByRole('link', { name: 'OS 00001' }).waitFor();
  step('custo lançado na OS foi para contas a pagar; resultado de R$ 650,00');

  if (COM_SERVICOS) {
    await abrir(p, '/configuracoes/cobranca');
    await p.fill('#cob-chave', '$aact_hmlg_chave_de_teste_e2e');
    await p.getByRole('button', { name: 'Conectar', exact: true }).click(); await toast(p, 'Conta conectada.');
    await abrir(p, '/configuracoes/fiscal');
    await p.fill('#cfg-ie', '110.042.490.114'); await p.fill('#cfg-cnae', '2950-6/00');
    await p.getByRole('button', { name: 'Salvar dados fiscais' }).click(); await toast(p, 'Configuração fiscal salva.');
    const meses = p.getByRole('form', { name: 'Receita dos últimos 12 meses' }).locator('input');
    for (let i = 0; i < 12; i++) await meses.nth(i).fill('100.000,00');
    await p.getByRole('button', { name: 'Salvar receita' }).click(); await toast(p, 'Receita dos últimos 12 meses salva.');
    await p.getByRole('button', { name: 'Marcar como conferido' }).click(); await toast(p, 'Dados fiscais marcados como conferidos.');
    await p.fill('#fis-token', TOKEN_CONTA); await p.getByRole('button', { name: 'Conectar', exact: true }).click(); await toast(p, 'Focus NFe conectada.');
    const cert = p.getByRole('form', { name: 'Enviar certificado digital' });
    await cert.getByLabel(/Arquivo do e-CNPJ/).setInputFiles({ name: 'empresa.pfx', mimeType: 'application/x-pkcs12', buffer: Buffer.from('pfx-de-teste') });
    await cert.getByLabel('Senha do certificado').fill('senha-certa'); await cert.getByRole('button', { name: 'Enviar certificado' }).click(); await toast(p, 'Certificado enviado.');
    await p.getByText('Emissão automática: desligada', { exact: false }).waitFor();
    await p.getByRole('button', { name: 'Ligar emissão automática' }).click(); await toast(p, 'Emissão automática ligada.');
    await p.getByText('Emissão automática: ligada', { exact: false }).waitFor();
    await shot(p, '03-config-automatica');

    // Faturar antes de receber: 2 boletos e NFS-e; a NF-e espera o NCM
    await abrir(p, os1);
    const faturar = p.getByRole('form', { name: 'Faturar OS' });
    exigir(await faturar.getByLabel('Cobrança').inputValue() === 'boleto', 'boleto não é o padrão');
    await faturar.getByLabel('Parcelas').fill('2');
    await shot(p, '04-faturar');
    await faturar.getByRole('button', { name: 'Faturar OS' }).click();
    await toast(p, '2 cobranças criadas.');
    const pags = asaas.estado.pagamentos;
    exigir(pags.length === 2 && pags.every((x) => x.billingType === 'BOLETO' && x.value === 525), 'boletos: ' + JSON.stringify(pags));
    const notas = () => [...focus.estado.notas.values()];
    exigir(notas().length === 1 && notas()[0].rota === 'nfsen', 'notas enviadas: ' + notas().map((n) => n.rota));
    await p.getByTestId('faturamento-aviso').getByText(/NCM de "Jogo de bronzinas"/).waitFor();
    await shot(p, '05-faturada-com-pendencia');
    await abrir(p, '/painel');
    await p.getByTestId('conferencias').getByText(/nota parada/).waitFor();
    await shot(p, '06-painel');
    step('Faturar OS criou 2 boletos de R$ 525,00 e a NFS-e; a NF-e ficou para conferir por falta do NCM');

    await abrir(p, '/fiscal/cadastros');
    await p.locator('summary', { hasText: 'Jogo de bronzinas' }).click();
    const fp = p.getByRole('form', { name: 'Dados fiscais de Jogo de bronzinas' });
    await fp.getByLabel('NCM').fill('8483.30.90'); await fp.getByLabel('Origem').selectOption('0');
    await fp.getByRole('button', { name: 'Salvar' }).click(); await toast(p, 'Dados fiscais da peça salvos.');
    await abrir(p, os1);
    await p.getByRole('form', { name: 'Faturar OS' }).getByRole('button', { name: 'Faturar OS' }).click();
    await toast(p, 'OS faturada.');
    exigir(pags.length === 2, 'faturar de novo duplicou boletos: ' + pags.length);
    exigir(notas().length === 2 && notas().filter((n) => n.rota === 'nfe').length === 1, 'NF-e depois da correção');
    const forma = (n) => n.corpo.formas_pagamento[0].forma_pagamento;
    exigir(forma(notas().find((n) => n.rota === 'nfe')) === '91', 'NF-e faturada antes de receber deve sair como pagamento posterior');
    step('NCM corrigido: a NF-e saiu, sem repetir boleto nem NFS-e');

    // Segunda OS: o cliente paga no balcão e ninguém toca nas notas
    await abrir(p, '/os/nova');
    await p.fill('#busca-cliente', 'oficina do ze');
    await p.getByRole('list', { name: 'Clientes encontrados' }).getByRole('button', { name: /OFICINA DO ZE/ }).click();
    await esperar(() => p.inputValue('#motor_id'), 'o único motor não ficou escolhido');
    await p.getByRole('button', { name: 'Abrir OS' }).click();
    await p.waitForURL(/\/os\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
    const os2 = p.url().replace(BASE, '');
    await levarAtePronta(p, os2);
    exigir(notas().length === 2, 'emitiu antes do pagamento');
    await p.getByTestId('financeiro-os').getByRole('link', { name: reais('1.050,00') }).click();
    await p.waitForURL(/\/financeiro\/[0-9a-f-]{36}$/); await p.waitForLoadState('networkidle');
    await p.getByRole('form', { name: 'Registrar pagamento' }).getByRole('button', { name: 'Confirmar pagamento' }).click();
    await toast(p, 'Pagamento registrado.');
    await esperar(() => notas().length === 4, 'o pagamento não emitiu as notas: ' + notas().length);
    exigir(forma(notas().filter((n) => n.rota === 'nfe')[1]) === '17', 'NF-e paga sem a forma do pagamento');
    await abrir(p, os2);
    exigir(await p.getByTestId('notas-os').getByRole('link', { name: /NF-e de peças|NFS-e de serviço/ }).count() === 2, 'notas na OS paga');
    exigir(await p.getByRole('form', { name: 'Faturar OS' }).count() === 0, 'OS paga e com notas ainda oferece faturar');
    await shot(p, '07-paga-com-notas');
    step('cliente pagou: NFS-e e NF-e saíram sozinhas');

    // Pagamento do boleto pelo aviso do Asaas não repete nota
    const wh = asaas.estado.webhooks[0];
    for (const [i, pag] of pags.entries()) {
      Object.assign(pag, { status: 'RECEIVED', clientPaymentDate: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) });
      const r = await fetch(`${BASE}/api/webhooks/asaas`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'asaas-access-token': wh.authToken }, body: JSON.stringify({ id: `evt_b${i}`, event: 'PAYMENT_RECEIVED', payment: pag }) });
      exigir(r.status === 200, 'aviso do Asaas: ' + r.status);
    }
    await p.waitForTimeout(7000); // passa pela rotina periódica
    exigir(notas().length === 4, 'nota repetida depois do pagamento: ' + notas().length);
    await abrir(p, os1);
    await p.getByTestId('lucro-os').filter({ hasText: reais('646,02') }).waitFor();
    await p.setViewportSize({ width: 390, height: 844 }); await shot(p, '08-celular-os');
    step('boletos pagos deram baixa, a taxa entrou no resultado e nenhuma nota se repetiu');
    asaas.fechar(); focus.fechar();
  }

  exigir(!erros.length, 'erros de página: ' + erros.join(' | '));
  console.log('OK: todos os passos do faturamento automático passaram');
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
