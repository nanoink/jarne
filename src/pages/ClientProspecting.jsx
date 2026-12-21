import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, Icon, Modal, PageTitle } from '../components';
import { api } from '../live-store';
import { states } from '../registration';

const route = 'admin/client-prospecting';
const formatSearchDate = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const label = (filters) =>
  [
    filters.segmento || filters.cnae.join(', '),
    filters.cep || `${filters.cidade} · ${filters.uf}`,
  ].join(' — ');
const toggle = (list, value) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
const normalized = (value) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR');

export default function ClientProspecting() {
  const [term, setTerm] = useState('segmento');
  const [location, setLocation] = useState('municipio');
  const [history, setHistory] = useState(null);
  const [search, setSearch] = useState(null);
  const [selected, setSelected] = useState([]);
  const [recipients, setRecipients] = useState(null);
  const [recipientQuery, setRecipientQuery] = useState('');
  const [deliveries, setDeliveries] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [sendError, setSendError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const companies = history?.companies || [];
  const query = normalized(recipientQuery.trim());
  const visibleCompanies = companies.filter((company) =>
    normalized(`${company.name} ${company.city || ''}`).includes(query),
  );
  const companyName = (id) => companies.find((item) => item.id === id)?.name || 'Empresa';
  const allSelected = Boolean(search?.leads.length && selected.length === search.leads.length);
  const contactCount = `${selected.length} ${selected.length === 1 ? 'contato' : 'contatos'}`;

  useEffect(() => {
    let mounted = true;
    api(route)
      .then((result) => {
        if (mounted) setHistory(result);
      })
      .catch((failure) => {
        if (mounted) setError(failure.message);
      });
    return () => {
      mounted = false;
    };
  }, [loadAttempt]);

  function showSearch(result) {
    setSearch(result);
    setSelected(result.leads.map((item) => item.key));
    setDeliveries([]);
  }

  async function runSearch(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const segment =
      term === 'segmento'
        ? { segmento: form.get('segmento') }
        : {
            cnae: form
              .get('cnae')
              .trim()
              .split(/[\s,;]+/)
              .filter(Boolean),
          };
    const place =
      location === 'cep'
        ? { cep: form.get('cep') }
        : { cidade: form.get('cidade'), uf: form.get('uf') };
    setBusy('search');
    setError('');
    try {
      const result = await api(`${route}/search`, 'POST', {
        ...segment,
        ...place,
        limite: Number(form.get('limite')),
      });
      const { leads, ...metadata } = result;
      setHistory((current) => ({
        ...current,
        searches: [metadata, ...current.searches],
      }));
      showSearch({ ...metadata, leads });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy('');
    }
  }

  async function openSearch(id) {
    if (!id) return;
    setBusy('history');
    setError('');
    try {
      showSearch(await api(`${route}/${id}`));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy('');
    }
  }

  async function loadOlderSearches() {
    setBusy('history-page');
    setError('');
    try {
      const result = await api(`${route}?before=${encodeURIComponent(history.nextCursor)}`);
      setHistory((current) => {
        const existing = new Set(current.searches.map((item) => item.id));
        return {
          ...current,
          ...result,
          searches: [
            ...current.searches,
            ...result.searches.filter((item) => !existing.has(item.id)),
          ],
        };
      });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy('');
    }
  }

  async function send(event) {
    event.preventDefault();
    if (!recipients.length || !selected.length) return;
    setBusy('send');
    setSendError('');
    try {
      const result = await api(`${route}/${search.id}/distribute`, 'POST', {
        leadKeys: selected,
        organizationIds: recipients,
      });
      setDeliveries(result.deliveries);
      setRecipients(null);
    } catch (failure) {
      setSendError(failure.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <PageTitle
        title="Robô de prospecção"
        subtitle="Encontre potenciais clientes e encaminhe os contatos às empresas da plataforma."
      />
      <section className="panel client-prospecting-panel">
        <form className="client-prospecting-form" onSubmit={runSearch}>
          <div className="form-row">
            <label>
              Tipo de busca
              <select
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                disabled={Boolean(busy)}
              >
                <option value="segmento">Segmento</option>
                <option value="cnae">CNAE</option>
              </select>
            </label>
            {term === 'segmento' ? (
              <label key="segmento">
                Segmento
                <input
                  name="segmento"
                  placeholder="Ex. Terraplenagem"
                  minLength={2}
                  maxLength={120}
                  required
                  disabled={Boolean(busy)}
                />
              </label>
            ) : (
              <label key="cnae">
                Códigos CNAE
                <input
                  name="cnae"
                  placeholder="Ex. 4313400, 7112000"
                  maxLength={160}
                  required
                  disabled={Boolean(busy)}
                />
                <small className="muted">Separe os códigos por vírgula. Até 12 por busca.</small>
              </label>
            )}
          </div>
          <div className="form-row">
            <label>
              Localização por
              <select
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                disabled={Boolean(busy)}
              >
                <option value="municipio">Município</option>
                <option value="cep">CEP</option>
              </select>
            </label>
            {location === 'cep' ? (
              <label key="cep">
                CEP
                <input
                  name="cep"
                  placeholder="00000-000"
                  inputMode="numeric"
                  pattern="[0-9]{5}-?[0-9]{3}"
                  maxLength={9}
                  required
                  disabled={Boolean(busy)}
                />
              </label>
            ) : (
              <div className="form-row">
                <label>
                  Município
                  <input
                    name="cidade"
                    placeholder="Ex. Campinas"
                    minLength={2}
                    maxLength={100}
                    required
                    disabled={Boolean(busy)}
                  />
                </label>
                <label>
                  UF
                  <select name="uf" defaultValue="" required disabled={Boolean(busy)}>
                    <option value="" disabled>
                      Selecione
                    </option>
                    {states.map((uf) => (
                      <option key={uf}>{uf}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>
          <div className="form-row client-prospecting-controls">
            <label>
              Limite de resultados
              <input
                name="limite"
                type="number"
                min={1}
                max={150}
                defaultValue={30}
                required
                disabled={Boolean(busy)}
              />
            </label>
            <button className="btn btn-primary" disabled={Boolean(busy) || !history?.configured}>
              <Icon name="Search" size={17} />
              {busy === 'search' ? 'Buscando empresas…' : 'Buscar empresas'}
            </button>
          </div>
        </form>
        {history && !history.configured && (
          <p className="form-error" role="status">
            O serviço de prospecção ainda precisa ser configurado.
          </p>
        )}
        {error && (
          <div className="form-error" role="alert">
            {error}
            {!history && (
              <button
                className="text-link"
                type="button"
                onClick={() => {
                  setError('');
                  setLoadAttempt((attempt) => attempt + 1);
                }}
              >
                Tentar novamente
              </button>
            )}
          </div>
        )}
        {history?.searches.length > 0 && (
          <label className="client-prospecting-history">
            Histórico de buscas
            <select
              value={search?.id || ''}
              onChange={(event) => openSearch(event.target.value)}
              disabled={Boolean(busy)}
            >
              <option value="" disabled>
                Selecione uma busca
              </option>
              {history.searches.map((item) => (
                <option key={item.id} value={item.id}>
                  {formatSearchDate.format(new Date(item.createdAt))} · {label(item.filters)} (
                  {item.count})
                </option>
              ))}
            </select>
          </label>
        )}
        {history?.nextCursor && (
          <div>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={loadOlderSearches}
            >
              {busy === 'history-page' ? 'Carregando histórico…' : 'Carregar buscas anteriores'}
            </button>
          </div>
        )}
        {busy === 'history' && (
          <p role="status" className="muted">
            Carregando resultados…
          </p>
        )}
      </section>
      {search && (
        <section className="panel client-prospecting-panel" aria-label="Resultados da prospecção">
          <div className="panel-heading client-prospecting-results">
            <div>
              <h2>
                {search.count} {search.count === 1 ? 'empresa encontrada' : 'empresas encontradas'}
              </h2>
              <p className="muted">
                {label(search.filters)}
                {search.total > search.count ? ` · ${search.total} identificadas pelo serviço` : ''}
              </p>
            </div>
            {search.count > 0 && (
              <button
                className="btn btn-primary"
                type="button"
                disabled={Boolean(busy) || !selected.length || !companies.length}
                onClick={() => {
                  setSendError('');
                  setRecipientQuery('');
                  setRecipients([]);
                }}
              >
                <Icon name="Send" size={17} /> Repassar{' '}
                {selected.length ? contactCount : 'contatos'}
              </button>
            )}
          </div>
          {deliveries.length > 0 && (
            <div role="status" className="client-prospecting-receipt">
              <strong>Resumo do repasse</strong>
              <ul>
                {deliveries.map((item) => (
                  <li key={item.organizationId}>
                    {companyName(item.organizationId)} · {item.sent}{' '}
                    {item.sent === 1 ? 'enviado' : 'enviados'}
                    {item.alreadySent > 0 &&
                      ` · ${item.alreadySent} já ${item.alreadySent === 1 ? 'repassado' : 'repassados'}`}
                  </li>
                ))}
              </ul>
              <p>
                Os contatos ficam em Gestão comercial → Prospecção para as empresas destinatárias.
              </p>
            </div>
          )}
          {search.count > 0 && !companies.length && (
            <p className="muted">
              Cadastre uma empresa ativa para repassar contatos.{' '}
              <Link className="text-link" to="/empresas">
                Abrir empresas
              </Link>
            </p>
          )}
          {search.count > 0 && (
            <div className="client-prospecting-selection">
              <span className="muted" aria-live="polite">
                {contactCount} {selected.length === 1 ? 'selecionado' : 'selecionados'}
              </span>
              <button
                className="text-link"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => setSelected(allSelected ? [] : search.leads.map((item) => item.key))}
              >
                {allSelected ? 'Limpar seleção' : 'Selecionar todos'}
              </button>
            </div>
          )}
          {search.count ? (
            <div className="table-wrap">
              <table className="client-prospecting-table">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os contatos"
                        checked={allSelected}
                        disabled={Boolean(busy)}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked ? search.leads.map((item) => item.key) : [],
                          )
                        }
                      />
                    </th>
                    <th>Empresa</th>
                    <th>Município</th>
                    <th>Atividade</th>
                    <th>Contato</th>
                  </tr>
                </thead>
                <tbody>
                  {search.leads.map(({ key, contact }) => (
                    <tr key={key}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${contact.name}`}
                          checked={selected.includes(key)}
                          disabled={Boolean(busy)}
                          onChange={() => setSelected((current) => toggle(current, key))}
                        />
                      </td>
                      <td>
                        <strong>{contact.name}</strong>
                        <small>{contact.cnpj}</small>
                      </td>
                      <td>{[contact.city, contact.state].filter(Boolean).join(' · ') || '—'}</td>
                      <td>{contact.activity || contact.cnae || '—'}</td>
                      <td>
                        {contact.phone || contact.alternatePhone || '—'}
                        <small>{contact.email}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Nenhuma empresa encontrada"
              text="Experimente outro segmento, CNAE ou município."
            />
          )}
        </section>
      )}
      {recipients && (
        <Modal
          title="Repassar contatos"
          subtitle={`${contactCount} para a etapa Prospecção da Gestão comercial.`}
          onClose={() => {
            if (busy !== 'send') setRecipients(null);
          }}
        >
          <form onSubmit={send}>
            <div className="modal-body">
              <label>
                Buscar empresa destinatária
                <input
                  type="search"
                  placeholder="Nome ou cidade"
                  value={recipientQuery}
                  disabled={busy === 'send'}
                  onChange={(event) => setRecipientQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault();
                  }}
                />
              </label>
              <strong>
                {recipients.length}{' '}
                {recipients.length === 1 ? 'empresa selecionada' : 'empresas selecionadas'}
              </strong>
              {recipients.length === 20 && (
                <p className="muted">Limite de 20 empresas por repasse.</p>
              )}
              <div className="client-prospecting-companies">
                {visibleCompanies.map((company) => (
                  <label key={company.id} className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={recipients.includes(company.id)}
                      disabled={
                        busy === 'send' ||
                        (recipients.length >= 20 && !recipients.includes(company.id))
                      }
                      onChange={() => setRecipients((current) => toggle(current, company.id))}
                    />
                    {company.name}
                    {company.city && ` · ${company.city}`}
                  </label>
                ))}
                {!visibleCompanies.length && <p className="muted">Nenhuma empresa encontrada.</p>}
              </div>
              {sendError && (
                <p className="form-error" role="alert">
                  {sendError}
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                type="button"
                disabled={busy === 'send'}
                onClick={() => setRecipients(null)}
              >
                Cancelar
              </button>
              <button className="btn btn-primary" disabled={!recipients.length || busy === 'send'}>
                {busy === 'send' ? 'Repassando…' : 'Confirmar repasse'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
