import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dateOffset } from '../data';
import { subscriptionPlan } from '../config';
import { formatDate, money, shortMoney } from '../domain';
import { useStore } from '../store';
import { api } from '../live-store';
import {
  Confirm,
  Empty,
  Icon,
  Metric,
  Modal,
  PageTitle,
  SearchInput,
  exportCSV,
} from '../components';

const stages = ['Prospecção', 'Demonstração', 'Negociação', 'Cliente conquistado'];
const sources = ['Prospecção ativa', 'Indicação', 'Site', 'Evento', 'Redes sociais', 'Outro'];

export default function Prospecting() {
  const { data, update, notify, capabilities, mode } = useStore();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [edit, setEdit] = useState(null);
  const [remove, setRemove] = useState(null);
  const [prices, setPrices] = useState(null);
  const monthlyPrice =
    mode === 'neon'
      ? prices?.PF && prices.PF === prices.PJ
        ? prices.PF / 100
        : null
      : subscriptionPlan.price;

  useEffect(() => {
    if (mode !== 'neon') return;
    let active = true;
    api('registration/monthly')
      .then(({ prices }) => {
        if (active) setPrices(prices);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode]);
  const prospects = data.prospects;
  const open = prospects.filter((prospect) => prospect.stage !== 'Cliente conquistado');
  const won = prospects.filter((prospect) => prospect.stage === 'Cliente conquistado');
  const filtered = prospects.filter(
    (prospect) =>
      `${prospect.company} ${prospect.contact} ${prospect.email} ${prospect.phone}`
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (!source || prospect.source === source),
  );

  function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const prospect = {
      ...edit,
      id: edit.id || crypto.randomUUID(),
      company: form.get('company').trim(),
      contact: form.get('contact').trim(),
      email: form.get('email').trim(),
      phone: form.get('phone').trim(),
      source: form.get('source'),
      stage: form.get('stage'),
      date: form.get('date'),
      notes: form.get('notes').trim(),
    };
    if (!prospect.company || !prospect.contact) {
      notify('Preencha a empresa e o contato.', 'error');
      return;
    }
    update((current) => ({
      ...current,
      prospects: edit.id
        ? current.prospects.map((item) => (item.id === edit.id ? prospect : item))
        : [prospect, ...current.prospects],
    }));
    setEdit(null);
    notify('Prospecto salvo no funil da plataforma.');
  }

  return (
    <div className="prospecting-page">
      <PageTitle
        title="Prospecção de clientes"
        subtitle="Organize os contatos e acompanhe a chegada de novas empresas à Vereda."
      >
        {capabilities?.clientProspecting && (
          <Link className="btn btn-secondary" to="/robo-prospeccao">
            <Icon name="Sparkles" size={18} />
            Buscar com IA e repassar
          </Link>
        )}
        <button
          className="btn btn-secondary"
          onClick={() =>
            exportCSV('vereda-prospeccao.csv', [
              [
                'Empresa',
                'Contato',
                'E-mail',
                'Telefone',
                'Origem',
                'Etapa',
                'Próximo retorno',
                'Mensalidade prevista',
                'Observações',
              ],
              ...filtered.map((prospect) => [
                prospect.company,
                prospect.contact,
                prospect.email,
                prospect.phone,
                prospect.source,
                prospect.stage,
                prospect.date,
                monthlyPrice ?? '',
                prospect.notes,
              ]),
            ])
          }
        >
          <Icon name="Download" size={18} />
          Exportar contatos
        </button>
        <button className="btn btn-primary" onClick={() => setEdit({})}>
          <Icon name="Plus" size={18} />
          Novo prospecto
        </button>
      </PageTitle>
      <div className="metrics-grid three">
        <Metric
          title="Empresas em prospecção"
          value={open.length}
          icon="Building2"
          detail="contatos ainda em negociação"
        />
        <Metric
          title="Receita mensal potencial"
          value={monthlyPrice ? shortMoney(open.length * monthlyPrice) : '—'}
          icon="Wallet"
          color="blue"
          detail={
            monthlyPrice
              ? `${open.length} × ${money(monthlyPrice)} · projeção`
              : 'Depende do tipo de cadastro'
          }
        />
        <Metric
          title="Clientes conquistados"
          value={won.length}
          icon="Trophy"
          color="orange"
          detail="oportunidades marcadas como conquistadas"
        />
      </div>
      <div className="prospecting-note">
        <Icon name="Target" size={23} />
        <p>
          Este funil é da operação comercial da Vereda. Os registros são separados do CRM de cada
          empresa cliente.{' '}
          {monthlyPrice ? (
            <>
              Mensalidade de <strong>{money(monthlyPrice)}</strong>.
            </>
          ) : (
            <>
              Consulte os valores por tipo de cadastro em{' '}
              <Link to="/mensalidades">Mensalidades</Link>.
            </>
          )}
        </p>
      </div>
      <div className="filter-toolbar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Buscar empresa, contato ou e-mail..."
        />
        <select
          aria-label="Filtrar origem do prospecto"
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          <option value="">Todas as origens</option>
          {sources.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      {!filtered.length && (
        <Empty
          title="Nenhum prospecto encontrado"
          text="Cadastre uma empresa interessada ou ajuste a busca."
        />
      )}
      <div className="kanban prospecting-kanban">
        {stages.map((stage, index) => {
          const items = filtered.filter((prospect) => prospect.stage === stage);
          return (
            <section className={`kanban-column stage-${index}`} key={stage} aria-label={stage}>
              <div className="kanban-heading">
                <h3>
                  {stage}
                  <span>{items.length}</span>
                </h3>
                {monthlyPrice && <small>{money(items.length * monthlyPrice)}/mês potencial</small>}
              </div>
              {items.map((prospect) => (
                <article className="lead-card prospect-card" key={prospect.id}>
                  <div className="prospect-card-header">
                    <span className="category-pill">{prospect.source}</span>
                    <button
                      className="icon-btn"
                      aria-label={`Editar prospecto ${prospect.company}`}
                      onClick={() => setEdit(prospect)}
                    >
                      <Icon name="Pencil" size={17} />
                    </button>
                  </div>
                  <h3>{prospect.company}</h3>
                  <p className="prospect-contact">
                    <Icon name="UserRound" size={16} />
                    {prospect.contact}
                  </p>
                  {prospect.email && (
                    <p className="prospect-contact">
                      <Icon name="MessagesSquare" size={16} />
                      <span>{prospect.email}</span>
                    </p>
                  )}
                  {prospect.phone && (
                    <p className="prospect-contact">
                      <Icon name="Headset" size={16} />
                      {prospect.phone}
                    </p>
                  )}
                  {prospect.notes && <p className="prospect-notes">{prospect.notes}</p>}
                  <div
                    className={`prospect-followup ${prospect.date < dateOffset() && prospect.stage !== 'Cliente conquistado' ? 'overdue' : ''}`}
                  >
                    <Icon name="CalendarDays" size={16} />
                    <span>Retorno: {formatDate(prospect.date)}</span>
                  </div>
                  <label className="prospect-stage-label">
                    Etapa
                    <select
                      aria-label={`Etapa do prospecto ${prospect.company}`}
                      value={prospect.stage}
                      onChange={(event) => {
                        const nextStage = event.target.value;
                        update((current) => ({
                          ...current,
                          prospects: current.prospects.map((item) =>
                            item.id === prospect.id ? { ...item, stage: nextStage } : item,
                          ),
                        }));
                        notify(`Prospecto movido para ${nextStage.toLowerCase()}.`);
                      }}
                    >
                      {stages.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  <div className="prospect-actions">
                    {prospect.companyId ? (
                      <Link className="btn btn-secondary" to="/empresas">
                        Empresa cadastrada
                      </Link>
                    ) : (
                      <Link
                        className="btn btn-secondary"
                        to={`/empresas?prospecto=${encodeURIComponent(prospect.id)}`}
                      >
                        Cadastrar como cliente
                      </Link>
                    )}
                    <button
                      className="icon-btn text-danger"
                      aria-label={`Excluir prospecto ${prospect.company}`}
                      onClick={() => setRemove(prospect)}
                    >
                      <Icon name="Trash2" size={17} />
                    </button>
                  </div>
                </article>
              ))}
              {!items.length && (
                <div className="kanban-empty">Os próximos contatos aparecerão aqui.</div>
              )}
              <button className="add-lead" onClick={() => setEdit({ stage })}>
                <Icon name="Plus" size={16} />
                Adicionar prospecto
              </button>
            </section>
          );
        })}
      </div>
      {edit && (
        <Modal
          wide
          title={edit.id ? 'Editar prospecto' : 'Novo prospecto'}
          subtitle="Registre o contato e o próximo passo da negociação."
          onClose={() => setEdit(null)}
        >
          <form onSubmit={save}>
            <div className="modal-body prospect-form">
              <label>
                Empresa interessada
                <input
                  name="company"
                  required
                  minLength={3}
                  maxLength={120}
                  defaultValue={edit.company}
                />
              </label>
              <label>
                Pessoa de contato
                <input
                  name="contact"
                  required
                  minLength={3}
                  maxLength={80}
                  defaultValue={edit.contact}
                />
              </label>
              <div className="form-row">
                <label>
                  E-mail do contato
                  <input name="email" type="email" maxLength={120} defaultValue={edit.email} />
                </label>
                <label>
                  Telefone do contato
                  <input name="phone" maxLength={24} defaultValue={edit.phone} />
                </label>
              </div>
              <div className="form-row">
                <label>
                  Origem
                  <select name="source" defaultValue={edit.source}>
                    {sources.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Etapa
                  <select name="stage" defaultValue={edit.stage}>
                    {stages.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Próximo retorno
                <input name="date" type="date" required defaultValue={edit.date || dateOffset(2)} />
              </label>
              <label>
                Observações
                <textarea
                  name="notes"
                  rows={4}
                  maxLength={3000}
                  defaultValue={edit.notes}
                  placeholder="Necessidades da empresa, objeções e próximos passos."
                />
              </label>
              <div className="prospect-price-note">
                {monthlyPrice ? (
                  <>
                    Mensalidade prevista de <strong>{money(monthlyPrice)}/mês</strong>.
                  </>
                ) : (
                  <>Valor da mensalidade conforme o tipo de cadastro.</>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setEdit(null)}>
                Cancelar
              </button>
              <button className="btn btn-primary">Salvar prospecto</button>
            </div>
          </form>
        </Modal>
      )}
      {remove && (
        <Confirm
          title="Excluir este prospecto?"
          text={`O contato de “${remove.company}” será removido do funil. Eventual empresa já cadastrada não será excluída.`}
          danger
          label="Excluir prospecto"
          onClose={() => setRemove(null)}
          onConfirm={() => {
            update((current) => ({
              ...current,
              prospects: current.prospects.filter((item) => item.id !== remove.id),
            }));
            notify('Prospecto excluído do funil.');
          }}
        />
      )}
    </div>
  );
}
