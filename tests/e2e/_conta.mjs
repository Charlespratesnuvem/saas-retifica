// Cria a conta do teste e chega ao onboarding.
// Local/CI: pelo formulário de cadastro (o Supabase local confirma o e-mail sozinho).
// Produção (E2E_SERVICE_ROLE_KEY definido): a conta é criada já confirmada pela
// API de administração do Supabase, sem enviar e-mail, e o teste entra pelo login.
export async function criarConta(p, base, dono) {
  const chave = process.env.E2E_SERVICE_ROLE_KEY;
  const supabase = process.env.E2E_SUPABASE_URL;
  if (!chave) {
    await p.goto(base + '/cadastro'); await p.waitForLoadState('networkidle');
    await p.fill('#nome', dono.nome); await p.fill('#email', dono.email); await p.fill('#senha', dono.senha);
    await p.click('button[type=submit]');
  } else {
    const r = await fetch(`${supabase}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: dono.email, password: dono.senha, email_confirm: true, user_metadata: { nome: dono.nome } }),
    });
    if (!r.ok) throw new Error(`criar conta: ${r.status} ${await r.text()}`);
    await p.goto(base + '/login?next=/onboarding'); await p.waitForLoadState('networkidle');
    await p.fill('#email', dono.email); await p.fill('#senha', dono.senha);
    await p.click('button[type=submit]');
  }
  await p.waitForURL('**/onboarding'); await p.waitForLoadState('networkidle');
}

// Inclui um item no orçamento da OS aberta na página (Fase 2 exige itens para enviar à aprovação).
export async function incluirItem(p, { descricao, valor, quantidade = '1', peca = null }) {
  const form = p.getByRole('form', { name: 'Incluir item no orçamento' });
  if (peca) {
    await form.getByLabel('Peça', { exact: true }).check();
    await form.getByLabel(peca === 'cliente' ? 'Do cliente (sem cobrança)' : 'Da retífica (cobrada)').check();
  }
  await form.getByLabel('Descrição').fill(descricao);
  await form.getByLabel('Qtd.').fill(quantidade);
  if (valor !== undefined) await form.getByLabel('Valor unit. (R$)').fill(valor);
  await form.getByRole('button', { name: 'Incluir' }).click();
  await p.getByRole('button', { name: `Remover ${descricao}` }).waitFor();
  await p.waitForLoadState('networkidle');
}
