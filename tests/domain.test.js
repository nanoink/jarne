import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approveServiceProposal,
  splitServicePayment,
  canTransition,
  nextId,
  nextMonth,
  settleInvoice,
  stageProgress,
} from '../src/domain.js';
import { createSeed, plans, services } from '../src/data.js';
import { subscriptionPlan, isIncludedService } from '../src/config.js';
import { migrateDemoData } from '../src/migrations.js';

test('O catálogo não antecipa honorários e a assinatura é única de R$ 999,90', () => {
  assert.equal(services.length, 7);
  assert.deepEqual(
    plans.map((plan) => plan.price),
    [999.9],
  );
  assert.equal(services.filter((service) => service.billing === 'quoted').length, 5);
  assert.equal(services.filter((service) => service.billing === 'included').length, 2);
  assert.ok(services.every((service) => !Object.hasOwn(service, 'price')));
  assert.ok(isIncludedService('comercial') && isIncludedService('obras'));
});
test('A divisão 90/10 fecha o valor total com arredondamento em centavos', () => {
  assert.deepEqual(splitServicePayment(1000), { specialist: 900, platform: 100 });
  assert.deepEqual(splitServicePayment(199.99), { specialist: 179.99, platform: 20 });
  assert.deepEqual(splitServicePayment(0.05), { specialist: 0.04, platform: 0.01 });
  assert.deepEqual(splitServicePayment(0), { specialist: 0, platform: 0 });
});
test('Não permite saltar diretamente de solicitação para execução', () => {
  assert.equal(canTransition('Em análise', 'Em andamento'), false);
  assert.equal(canTransition('Em análise', 'Proposta recebida'), true);
  assert.equal(canTransition('Aguardando aprovação', 'Em andamento'), true);
  assert.equal(canTransition('Concluído', 'Em andamento'), false);
});
test('Os identificadores continuam a sequência mesmo após reordenar registros', () => {
  assert.equal(nextId([{ id: 'VR-1053' }, { id: 'VR-1050' }], 'VR', 1049), 'VR-1054');
  assert.equal(nextId([], 'FAT', 2008), 'FAT-2009');
});
test('O pagamento atualiza fatura e solicitação atomicamente, sem mutar os dados', () => {
  const state = createSeed();
  const request = state.requests[0];
  request.status = 'Aguardando pagamento';
  state.invoices[1].status = 'Pendente';
  const next = settleInvoice(state, state.invoices[1].id, 'Pix', '2026-11-14');
  assert.equal(state.invoices[1].status, 'Pendente');
  assert.equal(next.invoices[1].status, 'Pago');
  assert.equal(next.invoices[1].paidAt, '2026-11-14');
  assert.equal(next.requests[0].status, 'Contratado');
  assert.equal(next.requests[0].history.length, state.requests[0].history.length + 1);
});
test('Pagar uma fatura já paga ou cancelada não duplica o pagamento', () => {
  const state = createSeed();
  assert.equal(settleInvoice(state, 'FAT-2007', 'Pix', '2026-11-14'), state);
  state.invoices[0].status = 'Cancelado';
  assert.equal(settleInvoice(state, 'FAT-2008', 'Pix', '2026-11-14'), state);
  assert.equal(settleInvoice(state, 'inexistente', 'Pix', '2026-11-14'), state);
});
test('O progresso cobre todas as etapas, incluindo cancelamento', () => {
  assert.equal(stageProgress('Concluído'), 100);
  assert.equal(stageProgress('Cancelado'), 0);
  assert.ok(stageProgress('Em andamento') > stageProgress('Contratado'));
});
test('A mensalidade respeita meses curtos e conserva o ciclo no pagamento antecipado', () => {
  assert.equal(nextMonth('2026-01-31'), '2026-02-28');
  assert.equal(nextMonth('2028-01-31'), '2028-02-29');
  assert.equal(nextMonth('2026-12-15'), '2027-01-15');
  const state = createSeed();
  state.invoices[0].due = '2026-01-31';
  const next = settleInvoice(state, 'FAT-2008', 'Boleto', '2026-01-20');
  assert.equal(next.subscription.nextBilling, '2026-02-28');
});

test('A aprovação dos serviços negociados mantém o preço integral e é idempotente', () => {
  const seed = createSeed();
  const request = seed.requests.find((item) => item.id === 'VR-1047');
  const state = approveServiceProposal(seed, request.id, '2026-11-25');
  assert.equal(state.invoices.length, seed.invoices.length + 1);
  assert.equal(state.invoices[0].value, 650);
  assert.equal(
    state.requests.find((item) => item.id === request.id).status,
    'Aguardando pagamento',
  );
  assert.equal(approveServiceProposal(state, request.id, '2026-11-25'), state);
});

test('Gestão comercial e obras não geram fatura nem etapa de pagamento', () => {
  for (const service of ['comercial', 'obras']) {
    const seed = createSeed();
    const request = {
      ...seed.requests[1],
      service,
      proposal: { value: 0, description: 'Atendimento gratuito', due: '2026-11-30' },
    };
    seed.requests = [request];
    const state = approveServiceProposal(seed, request.id, '2026-11-25');
    assert.equal(state.requests[0].status, 'Contratado');
    assert.equal(state.requests[0].value, 0);
    assert.equal(state.invoices, seed.invoices);
  }
});

test('A migração preserva os registros existentes e atualiza somente as regras comerciais', () => {
  const seed = createSeed();
  seed.version = 1;
  seed.subscription.plan = 'profissional';
  seed.otherCompanies[0].plan = 'essencial';
  seed.invoices[0].value = 797;
  seed.leads[0].name = 'Oportunidade preservada';
  seed.requests.push({
    ...seed.requests[1],
    id: 'VR-1090',
    service: 'obras',
    status: 'Aguardando pagamento',
    value: 1200,
  });
  seed.invoices.push({
    id: 'FAT-2090',
    request: 'VR-1090',
    kind: 'service',
    value: 1200,
    status: 'Pendente',
  });
  delete seed.prospects;
  const migrated = migrateDemoData(seed);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.subscription.plan, subscriptionPlan.id);
  assert.equal(migrated.otherCompanies[0].plan, subscriptionPlan.id);
  assert.equal(migrated.invoices[0].value, 999.9);
  assert.equal(migrated.leads[0].name, 'Oportunidade preservada');
  assert.deepEqual(migrated.documents, seed.documents);
  assert.equal(migrated.requests.find((item) => item.id === 'VR-1090').status, 'Contratado');
  assert.equal(migrated.invoices.find((item) => item.id === 'FAT-2090').status, 'Cancelado');
  assert.equal(migrateDemoData(migrated), migrated);
  assert.equal(seed.invoices[0].value, 797);
});
