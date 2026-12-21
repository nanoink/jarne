import { Icon } from '../components';
import { money } from '../domain';

export default function CardCheckout({ amount, busy, error, onPay }) {
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const year = fields.get('expiryYear').trim();
    const payment = {
      amount,
      creditCard: {
        holderName: fields.get('holderName').trim(),
        number: fields.get('cardNumber').replace(/\D/g, ''),
        expiryMonth: fields.get('expiryMonth').trim().padStart(2, '0'),
        expiryYear: year.length === 2 ? `20${year}` : year,
        ccv: fields.get('ccv').trim(),
      },
      holder: {
        cpfCnpj: fields
          .get('cpfCnpj')
          .replace(/[^\dA-Za-z]/g, '')
          .toUpperCase(),
        postalCode: fields.get('postalCode').replace(/\D/g, ''),
        addressNumber: fields.get('addressNumber').trim(),
      },
    };
    form.reset();
    onPay(payment);
  }

  return (
    <form className="panel form-panel monthly-card-form" method="post" onSubmit={submit}>
      <h2>Pagamento com cartão</h2>
      <p className="muted">
        O Asaas processará a cobrança de {money(amount / 100)} e as próximas mensalidades.
      </p>
      <fieldset disabled={busy}>
        <legend>Dados do cartão</legend>
        <div className="form-row">
          <label>
            Número do cartão
            <input
              name="cardNumber"
              inputMode="numeric"
              autoComplete="cc-number"
              minLength={13}
              maxLength={23}
              required
            />
          </label>
          <label>
            Nome impresso no cartão
            <input
              name="holderName"
              autoComplete="cc-name"
              minLength={2}
              maxLength={100}
              required
            />
          </label>
        </div>
        <div className="monthly-card-expiry">
          <label>
            Mês de validade
            <input
              name="expiryMonth"
              inputMode="numeric"
              autoComplete="cc-exp-month"
              placeholder="MM"
              pattern="0?[1-9]|1[0-2]"
              maxLength={2}
              required
            />
          </label>
          <label>
            Ano de validade
            <input
              name="expiryYear"
              inputMode="numeric"
              autoComplete="cc-exp-year"
              placeholder="AAAA"
              pattern="[0-9]{2}|[0-9]{4}"
              maxLength={4}
              required
            />
          </label>
          <label>
            Código de segurança
            <input
              name="ccv"
              type="password"
              inputMode="numeric"
              autoComplete="cc-csc"
              pattern="[0-9]{3,4}"
              maxLength={4}
              required
            />
          </label>
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Dados do titular</legend>
        <label>
          CPF ou CNPJ do titular
          <input name="cpfCnpj" minLength={11} maxLength={18} required />
        </label>
        <div className="form-row">
          <label>
            CEP de cobrança
            <input
              name="postalCode"
              inputMode="numeric"
              autoComplete="billing postal-code"
              minLength={8}
              maxLength={9}
              required
            />
          </label>
          <label>
            Número do endereço
            <input name="addressNumber" maxLength={20} required />
          </label>
        </div>
      </fieldset>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-footer">
        <button className="btn btn-primary" disabled={busy}>
          <Icon name="CreditCard" size={17} />
          {busy ? 'Processando pagamento…' : `Assinar por ${money(amount / 100)} ao mês`}
        </button>
      </div>
    </form>
  );
}
