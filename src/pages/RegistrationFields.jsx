import { useState } from 'react';
import { states } from '../registration';

export default function RegistrationFields() {
  const [personType, setPersonType] = useState('PJ');
  const individual = personType === 'PF';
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
