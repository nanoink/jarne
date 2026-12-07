export const states =
  'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

export function validTaxId(value, type) {
  const id = value.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const cpf = type === 'PF';
  if (!(cpf ? /^\d{11}$/ : /^[A-Z0-9]{12}\d{2}$/).test(id) || /^(.)\1+$/.test(id)) return false;
  const length = cpf ? 9 : 12;
  const digits = [...id].map((c) => c.charCodeAt(0) - 48);
  for (let n = length; n < length + 2; n++) {
    const sum = digits.slice(0, n).reduce((total, digit, i) => {
      const weight = cpf ? n + 1 - i : ((n - 1 - i) % 8) + 2;
      return total + digit * weight;
    }, 0);
    const remainder = sum % 11;
    if (digits[n] !== (remainder < 2 ? 0 : 11 - remainder)) return false;
  }
  return true;
}

export function registrationFromForm(form) {
  const values = Object.fromEntries(form);
  const fields = ['personType', 'name', 'shortName', 'contact', 'taxId', 'phone', 'city', 'state'];
  const registration = Object.fromEntries(
    fields.filter((field) => field in values).map((field) => [field, values[field].trim()]),
  );
  if (!validTaxId(registration.taxId || '', registration.personType)) {
    throw new Error(
      registration.personType === 'PF' ? 'Informe um CPF válido.' : 'Informe um CNPJ válido.',
    );
  }
  return registration;
}
