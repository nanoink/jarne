import { isIncludedService, subscriptionPlan } from './config.js';

export function migrateDemoData(cached) {
  if (cached.version === 2 && Array.isArray(cached.prospects)) return cached;
  return {
    ...cached,
    version: 2,
    subscription: { ...cached.subscription, plan: subscriptionPlan.id },
    otherCompanies: (cached.otherCompanies || []).map((company) => ({
      ...company,
      plan: subscriptionPlan.id,
    })),
    prospects: cached.prospects || [],
    requests: cached.requests.map((request) => {
      const { originalValue, ...proposal } = request.proposal || {};
      if (!isIncludedService(request.service))
        return { ...request, ...(request.proposal ? { proposal } : {}) };
      return {
        ...request,
        value: 0,
        ...(request.proposal ? { proposal: { ...proposal, value: 0 } } : {}),
        status: request.status === 'Aguardando pagamento' ? 'Contratado' : request.status,
      };
    }),
    invoices: cached.invoices.map((invoice) => {
      if (invoice.kind === 'subscription' && invoice.status === 'Pendente')
        return { ...invoice, title: 'Plano único · mensalidade', value: subscriptionPlan.price };
      const request = cached.requests.find((item) => item.id === invoice.request);
      return invoice.status === 'Pendente' && request && isIncludedService(request.service)
        ? { ...invoice, status: 'Cancelado' }
        : invoice;
    }),
  };
}
