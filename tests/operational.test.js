import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRequestChange } from '../server/operational-model.js';
import { decodeUpload } from '../server/storage.js';
const actor = { role: 'cliente', name: 'Cliente' };
const original = {
  company: 'c1',
  status: 'Proposta recebida',
  specialist: 'p1',
  value: 100,
  proposal: { value: 100, due: '2026-12-01', description: 'Escopo da proposta' },
  history: [],
  messages: [],
};
test('Aceite operacional segue diretamente para contratado, sem criar cobrança', () => {
  const next = validateRequestChange(actor, original, { ...original, status: 'Contratado' }, [
    'status',
  ]);
  assert.equal(next.status, 'Contratado');
  assert.equal(next.history.length, 1);
  assert.equal(next.value, 100);
});
test('Cliente não altera atribuição, proposta ou autoria de mensagens anteriores', () => {
  assert.throws(() =>
    validateRequestChange(actor, original, { ...original, specialist: 'p2' }, ['specialist']),
  );
  const before = { ...original, messages: [{ id: 'old', text: 'Original' }] };
  assert.throws(() =>
    validateRequestChange(
      actor,
      before,
      { ...before, messages: [{ id: 'old', text: 'Editado' }] },
      ['messages'],
    ),
  );
  const result = validateRequestChange(
    actor,
    original,
    {
      ...original,
      messages: [{ id: 'fake', text: 'Mensagem', role: 'admin', author: 'Administrador' }],
    },
    ['messages'],
  );
  assert.equal(result.messages[0].role, 'cliente');
  assert.equal(result.messages[0].author, 'Cliente');
});
test('Upload valida conteúdo, tamanho e extensão antes de enviar ao R2', () => {
  assert.equal(
    decodeUpload({ name: 'arquivo.txt', dataUrl: 'data:text/plain;base64,b2s=' }).bytes,
    2,
  );
  assert.throws(() =>
    decodeUpload({ name: 'falso.pdf', dataUrl: 'data:application/pdf;base64,b2s=' }),
  );
  assert.throws(() => decodeUpload({ name: 'pagina.html', dataUrl: 'data:text/html;base64,b2s=' }));
});
