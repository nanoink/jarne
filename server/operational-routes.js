import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { withWorkspace } from './db.js';
import { documents, records, invitations, audit, organizations, memberships } from './schema.js';
import { registrationPayload } from './registration.js';
import {
  getActor,
  getOperationalView,
  applyOperations,
  forwardWorkProspect,
  createInvitation,
  accessDirectory,
} from './operational-store.js';
import { makeId, hashToken, validate } from './operational-model.js';
import { requireCondition } from './errors.js';
import { decodeUpload, putObject, getObject, deleteObject } from './storage.js';

export function operationalRoutes(app) {
  app.get('/api/workspace', async (c) =>
    c.json(
      await withWorkspace(c.get('authUser').id, (tx) => getOperationalView(tx, c.get('authUser'))),
    ),
  );
  app.post('/api/changes', async (c) => {
    const user = c.get('authUser');
    const result = await withWorkspace(user.id, (tx) => applyOperations(tx, user, c.req.validData));
    for (const item of result.removals)
      try {
        await deleteObject(item.key);
      } catch {
        console.error('Document deletion pending:', item.id);
      }
    return c.json(result.view);
  });
  app.post('/api/admin/work-prospects/:id/forward', async (c) => {
    const user = c.get('authUser');
    const view = await withWorkspace(user.id, async (tx) => {
      await forwardWorkProspect(tx, user, c.req.param('id'), c.req.validData);
      return getOperationalView(tx, user);
    });
    return c.json(view);
  });
  app.post('/api/documents', async (c) => {
    const user = c.get('authUser'),
      input = c.req.validData,
      file = decodeUpload(input),
      id = makeId('DOC');
    let key,
      uploaded = false;
    try {
      const result = await withWorkspace(user.id, async (tx) => {
        const actor = await getActor(tx, user);
        let organizationId = actor.organizationId,
          requestId = null;
        if (input.request) {
          const [request] = await tx
            .select()
            .from(records)
            .where(and(eq(records.id, String(input.request)), eq(records.kind, 'requests')));
          requireCondition(request, 'Solicitação não encontrada.', 404);
          requireCondition(
            !['Concluído', 'Cancelado'].includes(request.payload.status),
            'Atendimento encerrado.',
            422,
          );
          organizationId = request.organizationId;
          requestId = request.id;
        } else
          requireCondition(
            actor.role === 'cliente',
            'Selecione uma solicitação para enviar o arquivo.',
            422,
          );
        requireCondition(Boolean(organizationId), 'Empresa inválida.', 422);
        key = `organizations/${organizationId}/${id}`;
        await putObject(key, file);
        uploaded = true;
        await tx.insert(documents).values({
          id,
          organizationId,
          requestId,
          uploadedBy: user.id,
          objectKey: key,
          name: file.name,
          mime: file.mime,
          bytes: file.bytes,
          category: String(input.category || 'Geral').slice(0, 100),
        });
        await tx.insert(audit).values({
          id: makeId('AUD'),
          actorId: user.id,
          action: 'document.upload',
          entityId: id,
          organizationId,
          details: { bytes: file.bytes },
        });
        return getOperationalView(tx, user);
      });
      return c.json({ ...result, document: result.state.documents.find((d) => d.id === id) }, 201);
    } catch (error) {
      if (uploaded)
        try {
          await deleteObject(key);
        } catch {
          console.error('Orphan upload:', id);
        }
      throw error;
    }
  });
  app.get('/api/documents/:id/content', async (c) => {
    const user = c.get('authUser');
    const row = await withWorkspace(user.id, async (tx) => {
      await getActor(tx, user);
      const [doc] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, c.req.param('id')), eq(documents.deleted, false)));
      requireCondition(doc, 'Documento não encontrado.', 404);
      return doc;
    });
    const object = await getObject(row.objectKey);
    return new Response(object.Body.transformToWebStream(), {
      headers: {
        'Content-Type': row.mime,
        'Content-Length': String(row.bytes),
        'Content-Disposition': `${row.mime.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  });
  app.get('/api/invitations/:token', async (c) => {
    const token = c.req.param('token');
    requireCondition(/^[a-f0-9]{64}$/.test(token), 'Convite inválido.', 404);
    const result = await withWorkspace(
      '',
      async (tx) =>
        (await tx.execute(sql`select * from jarne_invite_preview(${hashToken(token)})`)).rows[0],
    );
    requireCondition(result, 'Este convite expirou ou já foi utilizado.', 404);
    return c.json(result);
  });
  app.post('/api/invitations/:token/accept', async (c) => {
    const user = c.get('authUser'),
      token = c.req.param('token');
    requireCondition(/^[a-f0-9]{64}$/.test(token), 'Convite inválido.', 404);
    const result = await withWorkspace(user.id, async (tx) => {
      const preview = (
        await tx.execute(sql`select * from jarne_invite_preview(${hashToken(token)})`)
      ).rows[0];
      requireCondition(preview, 'Convite expirado ou já utilizado.', 422);
      requireCondition(
        !preview.email || preview.email.toLowerCase() === user.email.toLowerCase(),
        'Entre com o e-mail indicado no convite.',
        403,
      );
      const registration =
        preview.role === 'cliente' && !preview.organization_name
          ? registrationPayload(c.req.validData.registration, user.email)
          : null;
      await tx.execute(
        sql`select jarne_accept_registration_invite(${hashToken(token)},${user.email},${user.name || user.email},${registration ? JSON.stringify(registration) : null}::jsonb)`,
      );
      return getOperationalView(tx, user);
    });
    return c.json(result);
  });
  app.post('/api/registration', async (c) => {
    const user = c.get('authUser');
    const registration = registrationPayload(c.req.validData, user.email);
    const view = await withWorkspace(user.id, async (tx) => {
      const actor = await getActor(tx, user);
      const [member] = await tx
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.userId, actor.userId),
            eq(memberships.organizationId, actor.organizationId || ''),
          ),
        );
      requireCondition(
        actor.role === 'cliente' && member?.memberRole === 'owner',
        'Cadastro reservado ao titular da conta.',
      );
      const [company] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, actor.organizationId))
        .for('update');
      requireCondition(company, 'Empresa não encontrada.', 404);
      if (!company.payload.personType && !company.payload.cnpj) {
        await tx
          .update(organizations)
          .set({
            payload: { ...company.payload, ...registration, id: company.id },
            version: company.version + 1,
          })
          .where(eq(organizations.id, company.id));
      }
      return getOperationalView(tx, user);
    });
    return c.json(view);
  });
  app.get('/api/admin/access', async (c) =>
    c.json(
      await withWorkspace(c.get('authUser').id, (tx) => accessDirectory(tx, c.get('authUser'))),
    ),
  );
  app.post('/api/admin/invitations', async (c) => {
    const user = c.get('authUser'),
      result = await withWorkspace(user.id, (tx) => createInvitation(tx, user, c.req.validData));
    return c.json(
      {
        id: result.id,
        url: `${process.env.APP_ORIGIN}/convite/${result.token}`,
        expiresAt: result.expiresAt,
      },
      201,
    );
  });
  app.post('/api/admin/invitations/:id/revoke', async (c) => {
    const user = c.get('authUser');
    await withWorkspace(user.id, async (tx) => {
      const actor = await getActor(tx, user);
      requireCondition(actor.role === 'admin', 'Acesso restrito.');
      await tx
        .update(invitations)
        .set({ revoked: true })
        .where(and(eq(invitations.id, c.req.param('id')), eq(invitations.revoked, false)));
    });
    return c.json({ ok: true });
  });
  app.post('/api/admin/users/:id/active', async (c) => {
    const user = c.get('authUser'),
      { active } = validate(z.object({ active: z.boolean() }).strict(), c.req.validData);
    await withWorkspace(user.id, async (tx) => {
      const actor = await getActor(tx, user);
      requireCondition(
        actor.role === 'admin' && user.id !== c.req.param('id'),
        'Ação não permitida.',
      );
      await tx.execute(sql`select jarne_set_active(${c.req.param('id')},${active})`);
    });
    return c.json({ ok: true });
  });
}
