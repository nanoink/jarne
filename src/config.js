export const subscriptionPlan = {
  id: 'unico',
  name: 'Plano único',
  price: 999.9,
  subtitle: 'A estrutura que sua empresa precisa, em uma única assinatura.',
  features: [
    'Gestão comercial gratuita para clientes',
    'Gestão de obras gratuita para clientes',
    'Organização de documentos e solicitações',
    'Acesso à rede de especialistas do setor ambiental',
    'Acompanhamento de propostas, prazos e entregas',
    'Atendimento e suporte pela plataforma',
  ],
};

export const PLATFORM_FEE_RATE = 0.1;
export const INCLUDED_SERVICE_IDS = ['comercial', 'obras'];
export const isIncludedService = (serviceId) => INCLUDED_SERVICE_IDS.includes(serviceId);
