import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

async function login(page, role = 'Empresa') {
  await page.goto('/login');
  await page.getByRole('button', { name: role, exact: true }).click();
  await page.getByRole('button', { name: 'Entrar na plataforma' }).click();
  await expect(page.getByRole('heading', { name: /^Olá,/ })).toBeVisible();
}
async function switchRole(page, role) {
  await page.getByRole('button', { name: 'Sair e trocar de perfil' }).click();
  await page.getByRole('button', { name: role, exact: true }).click();
  await page.getByRole('button', { name: 'Entrar na plataforma' }).click();
}

test('Login rejeita senha inválida e as rotas privadas exigem acesso', async ({ page }) => {
  await page.goto('/financeiro');
  await expect(page).toHaveURL(/login/);
  await page.getByLabel('Senha', { exact: true }).fill('senha-errada');
  await page.getByRole('button', { name: 'Entrar na plataforma' }).click();
  await expect(page.getByRole('alert')).toContainText('incorretos');
});

test('Percurso completo: solicitação, proposta, pagamento, execução e avaliação', async ({
  page,
}) => {
  await login(page);
  await page.goto('/solicitacoes/nova?servico=engenharia');
  await page.getByLabel('Título da solicitação').fill('Orçamento de recuperação — teste completo');
  await page
    .getByLabel('Descreva o que você precisa')
    .fill(
      'Precisamos de uma composição de custos completa para recuperar 30 mil metros quadrados de taludes.',
    );
  await page.getByRole('button', { name: 'Enviar solicitação', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Orçamento de recuperação — teste completo' }),
  ).toBeVisible();
  const requestUrl = page.url();
  await switchRole(page, 'Administrador');
  await page.goto(requestUrl);
  await page.getByRole('button', { name: 'Enviar proposta', exact: true }).click();
  await page
    .getByLabel('Escopo e entregáveis')
    .fill(
      'Planilha de custos, memória de cálculo e cronograma para o projeto de recuperação ambiental.',
    );
  await page.getByLabel('Valor bruto (R$)').fill('1000');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Enviar proposta', exact: true })
    .click();
  await expect(page.locator('.page-title .status')).toHaveText('Proposta recebida');
  await expect(page.locator('.proposal-summary')).toContainText('1.000,00');
  await switchRole(page, 'Empresa');
  await page.goto(requestUrl);
  await page.getByRole('button', { name: 'Analisar proposta' }).click();
  await page.getByRole('checkbox', { name: /Li o escopo/ }).check();
  await page.getByRole('button', { name: 'Aprovar e continuar' }).click();
  await page.getByRole('button', { name: 'Simular pagamento', exact: true }).click();
  await expect(page.locator('.checkout-split')).toContainText('900,00');
  await expect(page.locator('.checkout-split')).toContainText('100,00');
  await page.getByRole('button', { name: 'Confirmar pagamento simulado' }).click();
  await expect(page.getByRole('heading', { name: 'Deu tudo certo!' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuar na plataforma' }).click();
  await expect(page.locator('.page-title .status')).toHaveText('Contratado');
  await switchRole(page, 'Prestador');
  await page.goto(requestUrl);
  await page.getByRole('button', { name: 'Iniciar execução' }).click();
  await page.getByRole('button', { name: 'Registrar entrega', exact: true }).click();
  await page
    .getByLabel('Resumo da entrega')
    .fill(
      'Planilha de custos e cronograma entregues conforme o escopo aprovado. Projeto pronto para revisão.',
    );
  await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await expect(page.locator('.page-title .status')).toHaveText('Aguardando aprovação');
  await switchRole(page, 'Empresa');
  await page.goto(requestUrl);
  await page.getByRole('button', { name: 'Aprovar entrega', exact: true }).click();
  await page.getByRole('button', { name: '4 estrelas', exact: true }).click();
  await page.getByRole('button', { name: 'Aprovar e concluir' }).click();
  await expect(page.locator('.page-title .status')).toHaveText('Concluído');
  await page.reload();
  await expect(page.locator('.page-title .status')).toHaveText('Concluído');
  await expect(page.locator('.rating-display')).toContainText('★★★★');
});

test('A assinatura única pode ser cancelada e reativada por R$ 999,90', async ({ page }) => {
  await login(page);
  await page.goto('/planos');
  await expect(page.locator('.single-plan-card')).toHaveCount(1);
  await expect(page.locator('.single-plan-price')).toContainText('999,90');
  await page.getByRole('button', { name: 'Cancelar minha assinatura' }).click();
  await page.getByRole('button', { name: 'Cancelar assinatura', exact: true }).click();
  await page.getByRole('button', { name: 'Ativar assinatura', exact: true }).click();
  await page.getByRole('button', { name: 'Cartão', exact: true }).click();
  await expect(page.getByText('Cartão fictício pré-configurado.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar pagamento simulado' }).click();
  await page.getByRole('button', { name: 'Continuar na plataforma' }).click();
  await expect(page.locator('.single-plan-heading .status')).toHaveText('Ativo');
  await page.goto('/financeiro');
  await expect(page.getByRole('row', { name: /Plano único.*adesão/ })).toContainText('Pago');
  await expect(page.getByRole('row', { name: /Plano único.*mensalidade/ })).toContainText(
    'Cancelado',
  );
  await page.goto('/planos');
  await page.getByRole('button', { name: 'Cancelar minha assinatura' }).click();
  await page.getByRole('button', { name: 'Cancelar assinatura', exact: true }).click();
  await expect(page.locator('.single-plan-heading .status')).toHaveText('Cancelado');
});

test('Upload, download e exclusão de documentos funcionam na sessão', async ({ page }) => {
  await login(page);
  await page.goto('/documentos');
  await page.getByRole('button', { name: 'Adicionar documento', exact: true }).click();
  await page.getByLabel('Arquivo', { exact: true }).setInputFiles({
    name: 'quantitativos-teste.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Quantitativos de exemplo: 30000 metros quadrados.'),
  });
  await page.getByRole('button', { name: 'Salvar documento' }).click();
  await expect(page.getByRole('button', { name: /quantitativos-teste.txt/ }).first()).toBeVisible();
  await page.reload();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar quantitativos-teste.txt', exact: true }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('quantitativos-teste.txt');
  await page.getByRole('button', { name: 'Excluir quantitativos-teste.txt', exact: true }).click();
  await page.getByRole('button', { name: 'Excluir documento', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Baixar quantitativos-teste.txt', exact: true }),
  ).toHaveCount(0);
});

test('CRM, diário de obra e atualização cadastral persistem após recarregar', async ({ page }) => {
  await login(page);
  await page.goto('/comercial');
  await page.getByRole('button', { name: 'Nova oportunidade', exact: true }).click();
  await page.getByLabel('Nome da oportunidade').fill('Recuperação ambiental teste');
  await page.getByLabel('Empresa', { exact: true }).fill('Mineração Teste');
  await page.getByLabel('Contato', { exact: true }).fill('Pessoa Exemplo');
  await page.getByLabel('Valor estimado (R$)').fill('50000');
  await page.getByRole('button', { name: 'Salvar oportunidade' }).click();
  await page.getByLabel('Etapa de Recuperação ambiental teste').selectOption('Fechado');
  await expect(page.locator('.stage-3')).toContainText('Recuperação ambiental teste');
  await page.goto('/obras');
  await page.getByRole('button', { name: 'Acompanhar', exact: true }).first().click();
  await page
    .getByLabel('Adicionar registro')
    .fill('Equipe executou 1500 m². Registro de medição feito no trecho cinco.');
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.locator('.work-logs')).toContainText('1500 m²');
  await page.getByRole('button', { name: 'Fechar janela' }).click();
  await page.goto('/empresa');
  await page.getByLabel('Nome de exibição').fill('Raízes Teste');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await page.reload();
  await expect(page.getByLabel('Nome de exibição')).toHaveValue('Raízes Teste');
});

test('Cliente e prestador não veem solicitações de outras carteiras', async ({ page }) => {
  await login(page);
  await page.goto('/solicitacoes/VR-1049');
  await expect(page.getByRole('heading', { name: 'Solicitação não encontrada' })).toBeVisible();
  await switchRole(page, 'Prestador');
  await page.goto('/solicitacoes/VR-1047');
  await expect(page.getByRole('heading', { name: 'Solicitação não encontrada' })).toBeVisible();
  await page.goto('/empresas');
  await expect(page).toHaveURL('http://127.0.0.1:5173/');
});

test('Navegação mobile, pesquisa, modal e restauração da demonstração', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  await page.getByRole('link', { name: 'Catálogo de serviços' }).click();
  await expect(
    page.getByRole('heading', { name: 'O apoio certo. No momento certo.' }),
  ).toBeVisible();
  await page.getByLabel('Qual apoio você precisa?').fill('jurídico');
  await expect(
    page
      .locator('.service-card')
      .filter({ has: page.getByRole('heading', { name: 'Apoio jurídico', exact: true }) }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Conhecer', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Restaurar demo' }).click();
  await page.getByRole('button', { name: 'Restaurar dados', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('restaurada');
});

test('Todas as telas carregam sem erros de execução nos três perfis', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  for (const path of [
    '/servicos',
    '/solicitacoes',
    '/obras',
    '/comercial',
    '/especialistas',
    '/documentos',
    '/financeiro',
    '/planos',
    '/empresa',
    '/suporte',
  ]) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
  }
  await switchRole(page, 'Administrador');
  for (const path of ['/', '/empresas', '/relatorios', '/prospeccao', '/financeiro', '/suporte']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
  }
  await switchRole(page, 'Prestador');
  for (const path of ['/', '/solicitacoes', '/documentos', '/financeiro', '/suporte']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('PDFs são arquivos válidos e o boleto conclui a simulação da mensalidade', async ({
  page,
}) => {
  await login(page);
  await page.goto('/documentos');
  const documentEvent = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Baixar Memorial descritivo — BR-381.pdf', exact: true })
    .click();
  const document = await documentEvent;
  const bytes = await fs.readFile(await document.path());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  await page.goto('/financeiro');
  await page.getByRole('button', { name: 'Pagar', exact: true }).click();
  await page.getByRole('button', { name: 'Boleto', exact: true }).click();
  const boletoEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar exemplo de boleto' }).click();
  expect((await boletoEvent).suggestedFilename()).toBe('Boleto-demonstrativo.pdf');
  await page.getByRole('button', { name: 'Confirmar pagamento simulado' }).click();
  await page.getByRole('button', { name: 'Continuar na plataforma' }).click();
  await expect(page.getByRole('row', { name: /Plano único/ })).toContainText('Pago');
});

test('Mensagens persistem e o cancelamento encerra a fatura pendente', async ({ page }) => {
  await login(page);
  await page.goto('/solicitacoes/VR-1047');
  await page
    .getByLabel('Sua mensagem', { exact: true })
    .fill('Gostaria de incluir uma revisão das condições de reajuste no contrato.');
  await page.getByRole('button', { name: 'Enviar mensagem', exact: true }).click();
  await page.reload();
  await expect(page.locator('.messages')).toContainText('condições de reajuste');
  await page.getByRole('button', { name: 'Analisar proposta' }).click();
  await page.getByRole('checkbox', { name: /Li o escopo/ }).check();
  await page.getByRole('button', { name: 'Aprovar e continuar' }).click();
  await page.getByRole('button', { name: 'Cancelar solicitação', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancelar solicitação', exact: true })
    .click();
  await expect(page.locator('.page-title .status')).toHaveText('Cancelado');
  await page.goto('/financeiro');
  await expect(page.getByRole('row', { name: /Revisão de contrato/ })).toContainText('Cancelado');
});

test('Administrador cadastra empresas, responde suporte e a busca global funciona', async ({
  page,
}) => {
  await login(page, 'Administrador');
  await page.goto('/empresas');
  await page.getByRole('button', { name: 'Cadastrar empresa', exact: true }).click();
  await page.getByLabel('Razão social').fill('Ambiental Nova Ltda');
  await page.getByLabel('Nome de exibição').fill('Ambiental Nova');
  await page.getByLabel('CNPJ demonstrativo').fill('11222333000181');
  await page.getByLabel('Responsável', { exact: true }).fill('Gestor de Exemplo');
  await page.getByLabel('E-mail', { exact: true }).fill('gestor@example.com');
  await page.getByLabel('Telefone', { exact: true }).fill('31999999999');
  await page.getByLabel('Cidade', { exact: true }).fill('Belo Horizonte');
  await page.getByRole('button', { name: 'Salvar empresa' }).click();
  await expect(page.getByRole('row', { name: /Ambiental Nova/ })).toBeVisible();
  await page.goto('/suporte');
  await page.getByRole('button', { name: /Como adicionar documentos/ }).click();
  await page
    .getByLabel('Responder atendimento')
    .fill(
      'Resposta de demonstração: envie o arquivo pela solicitação e confira o anexo na área de documentos.',
    );
  await page.getByRole('button', { name: 'Salvar resposta' }).click();
  await expect(page.locator('.support-answer')).toContainText('Resposta de demonstração');
  await page.getByRole('button', { name: 'Fechar janela' }).click();
  await page.keyboard.press('/');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Buscar serviços ou solicitações...').fill('hidrossemeadura');
  await expect(
    page.getByRole('dialog').getByRole('link', { name: /Orçamento de hidrossemeadura/ }),
  ).toBeVisible();
});

test('Catálogo sem preços antecipados e painéis sem as seções removidas', async ({ page }) => {
  await login(page);
  await expect(page.locator('.plan-summary')).toHaveCount(0);
  await page.goto('/servicos');
  await expect(page.locator('.catalog-grid')).not.toContainText('R$');
  await expect(
    page.locator('.catalog-grid').getByText('Gratuito para clientes', { exact: true }),
  ).toHaveCount(2);
  await expect(
    page.locator('.catalog-grid').getByText('Sob proposta', { exact: true }),
  ).toHaveCount(5);
  await page
    .locator('.service-card')
    .filter({ has: page.getByRole('heading', { name: 'Apoio jurídico', exact: true }) })
    .getByRole('button', { name: 'Conhecer', exact: true })
    .click();
  await expect(page.getByRole('dialog')).not.toContainText('R$');
  await expect(page.getByRole('dialog')).toContainText('negociados diretamente');
  await page.getByRole('button', { name: 'Fechar janela' }).click();
  await switchRole(page, 'Prestador');
  await expect(page.locator('.services-section')).toHaveCount(0);
  await switchRole(page, 'Administrador');
  await expect(page.locator('.services-section')).toHaveCount(0);
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Especialistas', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Minha assinatura', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Catálogo de serviços', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Prospecção de clientes', exact: true }),
  ).toBeVisible();
  for (const path of ['/planos', '/especialistas', '/servicos']) {
    await page.goto(path);
    await expect(page).toHaveURL('http://127.0.0.1:5173/');
  }
});

test('O prestador acompanha 90% líquido e o repasse de 10% em cada serviço', async ({ page }) => {
  await login(page, 'Prestador');
  await page.goto('/financeiro');
  const service = page.getByRole('row', { name: /Orçamento para recuperação de taludes/ });
  await expect(service).toContainText('2.160,00');
  await expect(service).toContainText('240,00');
  await expect(page.locator('.metric').filter({ hasText: 'Você recebe (90%)' })).toContainText(
    '3.780,00',
  );
  await expect(
    page.locator('.metric').filter({ hasText: 'Repasse à plataforma (10%)' }),
  ).toContainText('420,00');
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar extrato' }).click();
  const csv = await fs.readFile(await (await downloadEvent).path(), 'utf8');
  expect(csv).toContain('Especialista (90%)');
  expect(csv).toContain('Plataforma (10%)');
  expect(csv).toContain('2160');
});

test('Gestão comercial e de obras são aprovadas sem checkout ou fatura', async ({ page }) => {
  await login(page);
  for (const service of ['comercial', 'obras']) {
    const title = `Atendimento gratuito de ${service}`;
    await page.goto(`/solicitacoes/nova?servico=${service}`);
    await page.getByLabel('Título da solicitação').fill(title);
    await page
      .getByLabel('Descreva o que você precisa')
      .fill('Organizar os processos da empresa com escopo, prazo e acompanhamento detalhado.');
    await page.getByRole('button', { name: 'Enviar solicitação', exact: true }).click();
    const url = page.url();
    await switchRole(page, 'Administrador');
    await page.goto(url);
    await page.getByRole('button', { name: 'Enviar proposta', exact: true }).click();
    await expect(page.getByLabel('Valor bruto (R$)')).toHaveValue('0');
    await expect(page.getByLabel('Valor bruto (R$)')).not.toBeEditable();
    await page
      .getByLabel('Escopo e entregáveis')
      .fill('Acompanhamento gratuito dos processos da empresa, com escopo e prazo acordados.');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Enviar proposta', exact: true })
      .click();
    await switchRole(page, 'Empresa');
    await page.goto(url);
    await page.getByRole('button', { name: 'Analisar proposta' }).click();
    await page.getByRole('checkbox', { name: /Li o escopo/ }).check();
    await page.getByRole('button', { name: 'Aprovar e continuar' }).click();
    await expect(page.locator('.page-title .status')).toHaveText('Contratado');
    await expect(page.getByRole('button', { name: 'Simular pagamento', exact: true })).toHaveCount(
      0,
    );
    await page.goto('/financeiro');
    await expect(page.getByRole('row', { name: title })).toHaveCount(0);
  }
});

test('Prospecção administrativa persiste e converte o contato em empresa sem alterar o CRM do cliente', async ({
  page,
}) => {
  await login(page, 'Administrador');
  await page.goto('/prospeccao');
  await page.getByRole('button', { name: 'Novo prospecto', exact: true }).click();
  await page.getByLabel('Empresa interessada').fill('Nova Semente Ambiental');
  await page.getByLabel('Pessoa de contato').fill('Maria de Exemplo');
  await page.getByLabel('E-mail do contato').fill('maria@example.com');
  await page.getByLabel('Telefone do contato').fill('31999998888');
  await page
    .getByLabel('Observações', { exact: true })
    .fill('Interessada na assinatura única e no controle de obras.');
  await page.getByRole('button', { name: 'Salvar prospecto' }).click();
  await page.getByLabel('Etapa do prospecto Nova Semente Ambiental').selectOption('Negociação');
  await page.reload();
  const card = page
    .locator('.prospect-card')
    .filter({ has: page.getByRole('heading', { name: 'Nova Semente Ambiental', exact: true }) });
  await expect(card).toContainText('maria@example.com');
  await expect(page.locator('.stage-2')).toContainText('Nova Semente Ambiental');
  await card.getByRole('link', { name: 'Cadastrar como cliente' }).click();
  await expect(page.getByLabel('Razão social')).toHaveValue('Nova Semente Ambiental');
  await page.getByLabel('CNPJ demonstrativo').fill('11222333000181');
  await page.getByLabel('Cidade', { exact: true }).fill('Belo Horizonte');
  await page.getByRole('button', { name: 'Salvar empresa' }).click();
  await expect(page.getByRole('row', { name: /Nova Semente Ambiental/ })).toBeVisible();
  await page.goto('/prospeccao');
  await expect(page.locator('.stage-3')).toContainText('Nova Semente Ambiental');
  await expect(card.getByRole('link', { name: 'Empresa cadastrada' })).toBeVisible();
  await switchRole(page, 'Empresa');
  await page.goto('/comercial');
  await expect(page.locator('.kanban')).not.toContainText('Nova Semente Ambiental');
  await page.goto('/prospeccao');
  await expect(page).toHaveURL('http://127.0.0.1:5173/');
});

test('Obra repassada pelo administrador aparece na Prospecção da empresa na demo', async ({
  page,
}) => {
  await login(page, 'Administrador');
  await page.getByRole('link', { name: 'Prospecção de obras', exact: true }).click();
  await page.getByRole('button', { name: 'Cadastrar obra', exact: true }).click();
  await page.getByLabel('Nome da obra', { exact: true }).fill('Canal de drenagem da indústria');
  await page.getByLabel('Contratante', { exact: true }).fill('Indústria de Exemplo');
  await page.getByRole('button', { name: 'Salvar obra', exact: true }).click();
  await page.getByRole('button', { name: 'Repassar obra', exact: true }).click();
  await page.getByRole('combobox', { name: 'Empresa cliente', exact: true }).selectOption('c1');
  await page.getByRole('button', { name: 'Confirmar repasse', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('na etapa Prospecção');
  await switchRole(page, 'Empresa');
  await page.goto('/comercial');
  await expect(
    page.locator('.stage-0 .lead-card').filter({ hasText: 'Canal de drenagem da indústria' }),
  ).toBeVisible();
  await page.goto('/prospeccao-obras');
  await expect(page).toHaveURL('http://127.0.0.1:5173/');
});

test('Uma sessão anterior é atualizada sem perder o cadastro ou as solicitações', async ({
  page,
}) => {
  await login(page);
  await page.goto('/empresa');
  await page.getByLabel('Nome de exibição').fill('Empresa preservada na atualização');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await page.evaluate(() => {
    const cache = JSON.parse(sessionStorage.getItem('vereda.demo.data.v1'));
    cache.version = 1;
    cache.subscription.plan = 'profissional';
    cache.invoices.find((invoice) => invoice.kind === 'subscription').value = 797;
    delete cache.prospects;
    sessionStorage.setItem('vereda.demo.data.v1', JSON.stringify(cache));
  });
  await page.reload();
  await expect(page.getByLabel('Nome de exibição')).toHaveValue(
    'Empresa preservada na atualização',
  );
  await page.goto('/financeiro');
  await expect(page.getByRole('row', { name: /Plano único/ })).toContainText('999,90');
  await page.goto('/solicitacoes/VR-1048');
  await expect(
    page.getByRole('heading', { name: 'Orçamento para recuperação de taludes', exact: true }),
  ).toBeVisible();
  await switchRole(page, 'Administrador');
  await page.goto('/prospeccao');
  await expect(page.getByRole('button', { name: 'Novo prospecto', exact: true })).toBeVisible();
});
