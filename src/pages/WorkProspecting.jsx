import { useState } from 'react';
import { dateOffset } from '../data';
import { formatDate, money } from '../domain';
import { workProspectLead } from '../work-prospects';
import { useStore } from '../store';
import { Confirm, Empty, Icon, Modal, PageTitle, SearchInput } from '../components';

export default function WorkProspecting() {
  const { data, update, flush, forwardWorkProspect, notify } = useStore();
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState(null);
  const [forward, setForward] = useState(null);
  const [remove, setRemove] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const works = data.workProspects || [];
  const companies = [data.company, ...(data.otherCompanies || [])].filter((c) => c.id);
  const companyName = (company) => company.shortName || company.name;
  const forwarded = works.find((w) => w.id === forward);
  const recipients = companies.filter(
    (c) => c.active !== false && !forwarded?.referrals?.some((r) => r.organizationId === c.id),
  );
  const search = query.trim().toLocaleLowerCase('pt-BR');
  const filtered = works.filter((work) =>
    `${work.name} ${work.company} ${work.location}`.toLocaleLowerCase('pt-BR').includes(search),
  );

  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const work = {
      id: edit.id || crypto.randomUUID(),
      name: form.get('name').trim(),
      company: form.get('company').trim(),
      location: form.get('location').trim(),
      contact: form.get('contact').trim(),
      value: Number(form.get('value')),
      date: form.get('date'),
      sourceUrl: form.get('sourceUrl').trim(),
      notes: form.get('notes').trim(),
      referrals: edit.referrals || [],
    };
    if (work.name.length < 4 || !work.company) {
      setError('Informe o nome da obra e o contratante.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      update((current) => ({
        ...current,
        workProspects: edit.id
          ? (current.workProspects || []).map((item) => (item.id === work.id ? work : item))
          : [work, ...(current.workProspects || [])],
      }));
      await flush?.();
      setEdit(null);
      notify('Obra salva na prospecção.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function send(event) {
    event.preventDefault();
    const organizationId = new FormData(event.currentTarget).get('organizationId');
    const recipient = recipients.find((company) => company.id === organizationId);
    if (!recipient) return;
    setBusy(true);
    setError('');
    try {
      if (forwardWorkProspect) await forwardWorkProspect(forward, organizationId);
      else {
        const lead = workProspectLead(forwarded, crypto.randomUUID());
        const referral = { organizationId, leadId: lead.id, forwardedAt: dateOffset() };
        update((current) => {
          const source = current.workProspects.find((work) => work.id === forward);
          if (!source || source.referrals.some((item) => item.organizationId === organizationId))
            return current;
          return {
            ...current,
            workProspects: current.workProspects.map((work) =>
              work.id === forward ? { ...work, referrals: [...work.referrals, referral] } : work,
            ),
            leads: [{ ...lead, recipientId: organizationId }, ...current.leads],
          };
        });
      }
      setForward(null);
      notify(`Obra enviada para ${companyName(recipient)} na etapa Prospecção.`);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle
        title="Prospecção de obras"
        subtitle="Cadastre oportunidades de obras e encaminhe para as empresas clientes."
      >
        <button
          className="btn btn-primary"
          onClick={() => {
            setError('');
            setEdit({});
          }}
        >
          <Icon name="Plus" size={17} /> Cadastrar obra
        </button>
      </PageTitle>
      <section className="panel">
        <div className="list-filters">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Buscar obra, contratante ou local..."
          />
        </div>
        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Obra</th>
                  <th>Valor estimado</th>
                  <th>Próximo contato</th>
                  <th>Repassada para</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((work) => (
                  <tr key={work.id}>
                    <td>
                      <div className="table-description">
                        <Icon name="HardHat" size={20} />
                        <span>
                          <strong>{work.name}</strong>
                          <small>{[work.company, work.location].filter(Boolean).join(' · ')}</small>
                        </span>
                      </div>
                    </td>
                    <td>{work.value ? money(work.value) : 'A definir'}</td>
                    <td>{formatDate(work.date)}</td>
                    <td>
                      {work.referrals?.length ? (
                        work.referrals.map((referral) => {
                          const company = companies.find((c) => c.id === referral.organizationId);
                          return (
                            <div key={referral.organizationId}>
                              {company ? companyName(company) : 'Empresa'}{' '}
                              <small className="muted">· {formatDate(referral.forwardedAt)}</small>
                            </div>
                          );
                        })
                      ) : (
                        <span className="muted">Nenhuma empresa</span>
                      )}
                    </td>
                    <td>
                      <div className="prospect-actions">
                        <button
                          className="btn btn-secondary btn-small"
                          onClick={() => {
                            setError('');
                            setForward(work.id);
                          }}
                        >
                          <Icon name="Send" size={14} /> Repassar obra
                        </button>
                        <button
                          className="icon-btn"
                          aria-label={`Editar ${work.name}`}
                          onClick={() => {
                            setError('');
                            setEdit(work);
                          }}
                        >
                          <Icon name="Pencil" size={16} />
                        </button>
                        <button
                          className="icon-btn text-danger"
                          aria-label={`Excluir ${work.name}`}
                          onClick={() => setRemove(work)}
                        >
                          <Icon name="Trash2" size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={search ? 'Nenhuma obra encontrada' : 'Nenhuma obra cadastrada'}
            text={
              search
                ? 'Tente buscar por outro nome ou local.'
                : 'Cadastre uma obra para iniciar a prospecção.'
            }
          />
        )}
      </section>
      {edit && (
        <Modal
          wide
          title={edit.id ? 'Editar obra em prospecção' : 'Cadastrar obra em prospecção'}
          onClose={() => !busy && setEdit(null)}
        >
          <form onSubmit={save}>
            <div className="modal-body">
              <label>
                Nome da obra
                <input
                  name="name"
                  defaultValue={edit.name}
                  required
                  minLength={4}
                  maxLength={100}
                />
              </label>
              <div className="form-row">
                <label>
                  Contratante
                  <input name="company" defaultValue={edit.company} required maxLength={100} />
                </label>
                <label>
                  Local da obra
                  <input name="location" defaultValue={edit.location} maxLength={150} />
                </label>
              </div>
              <div className="form-row">
                <label>
                  Contato
                  <input name="contact" defaultValue={edit.contact} maxLength={80} />
                </label>
                <label>
                  Próximo contato
                  <input
                    type="date"
                    name="date"
                    defaultValue={edit.date || dateOffset(3)}
                    required
                  />
                </label>
              </div>
              <div className="form-row">
                <label>
                  Valor estimado (R$)
                  <input
                    type="number"
                    name="value"
                    min="0"
                    max="1000000000"
                    step="0.01"
                    defaultValue={edit.value}
                  />
                </label>
                <label>
                  Link da fonte
                  <input
                    type="url"
                    name="sourceUrl"
                    pattern="https?://.+"
                    defaultValue={edit.sourceUrl}
                    maxLength={2000}
                    placeholder="https://"
                  />
                </label>
              </div>
              <label>
                Observações para o cliente
                <textarea name="notes" defaultValue={edit.notes} rows="4" maxLength={5000} />
              </label>
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                disabled={busy}
                className="btn btn-secondary"
                onClick={() => setEdit(null)}
              >
                Cancelar
              </button>
              <button disabled={busy} className="btn btn-primary">
                {busy ? 'Salvando…' : 'Salvar obra'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {forwarded && (
        <Modal
          title="Repassar obra"
          subtitle={forwarded.name}
          onClose={() => !busy && setForward(null)}
        >
          <form onSubmit={send}>
            <div className="modal-body">
              <p>
                A empresa selecionada recebe a obra em Gestão comercial, na etapa{' '}
                <strong>Prospecção</strong>.
              </p>
              {recipients.length ? (
                <label>
                  Empresa cliente
                  <select name="organizationId" required defaultValue="">
                    <option value="" disabled>
                      Selecione a empresa
                    </option>
                    {recipients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {companyName(c)}
                        {c.cnpj ? ` · ${c.cnpj}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="muted">Nenhuma empresa ativa disponível para este repasse.</p>
              )}
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                disabled={busy}
                className="btn btn-secondary"
                onClick={() => setForward(null)}
              >
                Cancelar
              </button>
              <button disabled={busy || !recipients.length} className="btn btn-primary">
                {busy ? 'Repassando…' : 'Confirmar repasse'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {remove && (
        <Confirm
          title="Excluir obra da prospecção?"
          text={`“${remove.name}” será removida desta lista. Os repasses já feitos continuam no funil das empresas.`}
          danger
          label="Excluir obra"
          onClose={() => setRemove(null)}
          onConfirm={async () => {
            try {
              update((current) => ({
                ...current,
                workProspects: current.workProspects.filter((work) => work.id !== remove.id),
              }));
              await flush?.();
              notify('Obra excluída da prospecção.');
            } catch (failure) {
              notify(failure.message, 'error');
            }
          }}
        />
      )}
    </>
  );
}
