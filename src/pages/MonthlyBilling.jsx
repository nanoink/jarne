import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon, PageTitle } from '../components';
import { formatDate, money } from '../domain';
import { api } from '../live-store';
import { useStore } from '../store';
import CardCheckout from './CardCheckout';

const personLabel = { PF: 'Pessoa física', PJ: 'Pessoa jurídica' };
const checkoutLabel = {
  creating: 'Processando checkout',
  pending: 'Aguardando pagamento',
  active: 'Assinatura ativa',
  cancelled: 'Cancelada',
  expired: 'Checkout expirado',
  failed: 'Checkout indisponível',
};
const paymentLabel = {
  PENDING: 'Pendente',
  CONFIRMED: 'Confirmado',
  RECEIVED: 'Recebido',
  OVERDUE: 'Vencido',
  REFUSED: 'Recusado',
  REFUNDED: 'Estornado',
  DELETED: 'Excluído',
  CHARGEBACK_REQUESTED: 'Em contestação',
};

export default function MonthlyBilling({ admin = false }) {
  const { notify, refresh } = useStore();
  const [params] = useSearchParams();
  const [billing, setBilling] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setError('');
    try {
      setBilling(await api('billing/monthly'));
    } catch (failure) {
      setError(failure.message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(
      Object.keys(personLabel).map((type) => [
        type,
        form.get(type) ? Math.round(Number(form.get(type)) * 100) : null,
      ]),
    );
    setError('');
    setBusy(true);
    try {
      await api('admin/billing/monthly', 'PUT', values);
      await load();
      notify('Valores das mensalidades salvos.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function openCheckout(amount) {
    setBusy(true);
    setError('');
    try {
      const result = await api('billing/monthly/checkout', 'POST', { amount });
      window.location.assign(result.url);
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  async function subscribe(payment) {
    setBusy(true);
    setError('');
    try {
      const result = await api('billing/monthly/subscribe', 'POST', payment);
      setBilling((current) => ({
        ...current,
        checkout: {
          flow: 'transparent',
          status: result.status,
          amount_cents: payment.amount,
        },
      }));
      await load();
    } catch (failure) {
      setError(failure.message);
      const updated = await api('billing/monthly').catch(() => null);
      if (updated) setBilling(updated);
    } finally {
      refresh?.().catch(() => {});
      setBusy(false);
    }
  }

  const checkout = billing?.checkout;
  const pending = checkout?.status === 'pending';
  const canContinueHosted =
    pending && checkout.checkout_id && new Date(checkout.expires_at) > new Date();
  const blocked = checkout?.status === 'active' || checkout?.status === 'creating' || pending;
  const amount = pending || checkout?.status === 'active' ? checkout.amount_cents : billing?.amount;
  const canPay = billing?.checkoutEnabled && billing.canSubscribe && amount && !blocked;
  return (
    <>
      <PageTitle
        title={admin ? 'Mensalidades' : 'Minha mensalidade'}
        subtitle={
          admin
            ? 'Defina o preço mensal da plataforma para cada tipo de cadastro.'
            : 'Consulte o valor, assine e acompanhe os pagamentos.'
        }
      />
      {error && !canPay && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!billing && (
        <section className="panel form-panel">
          <p>{error ? 'Não foi possível consultar a mensalidade.' : 'Consultando mensalidade…'}</p>
          {error && (
            <button className="btn btn-secondary" onClick={load}>
              Tentar novamente
            </button>
          )}
        </section>
      )}
      {billing &&
        (admin ? (
          <form className="panel form-panel" onSubmit={save} key={JSON.stringify(billing.prices)}>
            <div className="form-row">
              {Object.entries(personLabel).map(([type, label]) => (
                <label key={type}>
                  {label} · mensalidade (R$)
                  <input
                    name={type}
                    type="number"
                    min="5"
                    max="1000000"
                    step="0.01"
                    required={billing.prices[type] !== null}
                    defaultValue={
                      billing.prices[type] === null ? '' : (billing.prices[type] / 100).toFixed(2)
                    }
                    placeholder="Valor a definir"
                  />
                </label>
              ))}
            </div>
            <p className="muted">
              Os valores salvos entram nas novas contratações. Assinaturas já contratadas mantêm o
              valor aceito.
            </p>
            <p>
              {billing.checkoutEnabled
                ? `Asaas conectado${billing.environment === 'sandbox' ? ' · ambiente de testes' : ''}.`
                : 'O checkout ficará disponível quando a conta Asaas for conectada.'}
            </p>
            <div className="form-footer">
              <button disabled={busy} className="btn btn-primary">
                {busy ? 'Salvando…' : 'Salvar valores'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <section className="panel form-panel">
              {params.get('cadastro') === '1' && !checkout && (
                <p role="status">
                  {canPay
                    ? 'Cadastro concluído. Complete o pagamento abaixo.'
                    : 'Cadastro concluído.'}
                </p>
              )}
              <h2>Mensalidade Vereda</h2>
              <p>{personLabel[billing.personType]}</p>
              <h3>{amount ? `${money(amount / 100)} por mês` : 'Valor a definir'}</h3>
              <p role="status">
                {pending && checkout.flow === 'transparent'
                  ? 'Aguardando confirmação do pagamento pelo Asaas.'
                  : checkout
                    ? checkoutLabel[checkout.status]
                    : 'Sem assinatura contratada'}
              </p>
              {params.get('retorno') === 'concluido' && checkout?.status !== 'active' && (
                <p role="status">Aguardando a confirmação do pagamento pelo Asaas.</p>
              )}
              {!billing.checkoutEnabled && (
                <p role="status">Pagamento online ainda indisponível.</p>
              )}
              {billing.checkoutEnabled && !billing.canSubscribe && !blocked && (
                <p>O titular da empresa pode contratar a mensalidade.</p>
              )}
              {billing.checkoutEnabled && billing.environment === 'sandbox' && (
                <p role="status">Ambiente de testes do Asaas.</p>
              )}
              <div className="form-footer">
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    load();
                    refresh?.().catch(() => {});
                  }}
                  disabled={busy}
                >
                  <Icon name="RefreshCw" size={16} /> Atualizar situação
                </button>
                {billing.checkoutEnabled && amount && canContinueHosted && (
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => openCheckout(amount)}
                  >
                    {busy ? 'Abrindo checkout…' : 'Continuar pagamento'}
                  </button>
                )}
              </div>
            </section>
            {canPay && <CardCheckout amount={amount} busy={busy} error={error} onPay={subscribe} />}
            {billing.payments.length > 0 && (
              <section className="panel">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Vencimento</th>
                        <th>Valor</th>
                        <th>Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {billing.payments.map((payment) => (
                        <tr key={payment.id}>
                          <td>{formatDate(payment.due_date)}</td>
                          <td>{money(payment.amount_cents / 100)}</td>
                          <td>{paymentLabel[payment.status] || payment.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        ))}
    </>
  );
}
