import { useEffect, useState } from 'react';
import { money } from '../domain';
import { api } from '../live-store';
import { states } from '../registration';

export default function RegistrationFields() {
  const [personType, setPersonType] = useState('PJ');
  const [pricing, setPricing] = useState(undefined);
  const individual = personType === 'PF';
  const amount = pricing?.prices?.[personType];
  useEffect(() => {
    let current = true;
    api('registration/monthly')
      .then((result) => {
        if (current) setPricing(result);
      })
      .catch(() => {
        if (current) setPricing(null);
      });
    return () => {
      current = false;
    };
  }, []);

  return (
    <>
      <div className="tabs" role="group" aria-label="Tipo de pessoa">
        <button
          type="button"
          className={!individual ? 'active' : ''}
          aria-pressed={!individual}
          onClick={() => setPersonType('PJ')}
        >
          Pessoa jurídica
        </button>
        <button
          type="button"
          className={individual ? 'active' : ''}
          aria-pressed={individual}
          onClick={() => setPersonType('PF')}
        >
          Pessoa física
        </button>
      </div>
      <div className="registration-price" role="status">
        {amount ? (
          <strong>Mensalidade de {money(amount / 100)}</strong>
        ) : (
          <strong>
            {pricing === undefined ? 'Consultando mensalidade…' : 'Mensalidade a consultar'}
          </strong>
        )}
        <p>
          {pricing?.checkoutEnabled && amount
            ? 'Após o cadastro, você poderá pagar com cartão na Vereda.'
            : 'Consulte o pagamento em Minha mensalidade após o cadastro.'}
        </p>
      </div>
      <input type="hidden" name="personType" value={personType} />
      <div key={personType} className="registration-fields">
        <label>
          {individual ? 'Nome completo' : 'Razão social'}
          <input
            name="name"
            required
            minLength={3}
            maxLength={120}
            autoComplete={individual ? 'name' : 'organization'}
          />
        </label>
        {!individual && (
          <div className="form-row">
            <label>
              Nome fantasia
              <input name="shortName" maxLength={80} />
            </label>
            <label>
              Responsável
              <input name="contact" required minLength={2} maxLength={120} autoComplete="name" />
            </label>
          </div>
        )}
        <div className="form-row">
          <label>
            {individual ? 'CPF' : 'CNPJ'}
            <input
              name="taxId"
              required
              maxLength={18}
              inputMode={individual ? 'numeric' : 'text'}
            />
          </label>
          <label>
            Telefone
            <input name="phone" type="tel" required maxLength={24} autoComplete="tel" />
          </label>
        </div>
        <div className="form-row">
          <label>
            Cidade
            <input name="city" required maxLength={80} autoComplete="address-level2" />
          </label>
          <label>
            UF
            <select name="state" required defaultValue="">
              <option value="">Selecione</option>
              {states.map((state) => (
                <option key={state}>{state}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </>
  );
}
