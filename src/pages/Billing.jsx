import { useState } from 'react';
import { Link } from 'react-router-dom';
import { dateOffset } from '../data';
import { subscriptionPlan } from '../config';
import { useStore } from '../store';
import {
  formatDate,
  money,
  nextId,
  nextMonth,
  settleInvoice,
  splitServicePayment,
} from '../domain';
import {
  Confirm,
  Empty,
  Icon,
  InvoiceDownload,
  Metric,
  Modal,
  PageTitle,
  SearchInput,
  SectionTitle,
  Status,
  downloadPDF,
  exportCSV,
} from '../components';

export function Checkout({ invoice, plan, onClose }) {
  const { update, notify } = useStore();
  const [method, setMethod] = useState('Pix');
  const [confirmed, setConfirmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const value = plan?.price ?? invoice.value;
  function pay() {
    if (confirmed) return;
    if (plan)
      update((current) => ({
        ...current,
        subscription: {
          ...current.subscription,
          plan: plan.id,
          active: true,
          method,
          nextBilling: nextMonth(dateOffset()),
        },
        invoices: [
          {
            id: nextId(current.invoices, 'FAT', 2008),
            company: 'c1',
            title: `${plan.name} · adesão demonstrativa`,
            value: plan.price,
            status: 'Pago',
            due: dateOffset(),
            paidAt: dateOffset(),
            created: dateOffset(),
            method,
            kind: 'subscription',
          },
          ...current.invoices.map((i) =>
            i.kind === 'subscription' && i.status === 'Pendente'
              ? { ...i, status: 'Cancelado' }
              : i,
          ),
        ],
      }));
    else update((current) => settleInvoice(current, invoice.id, method, dateOffset()));
    setConfirmed(true);
    notify(
      plan ? 'Seu plano foi atualizado na demonstração.' : 'Pagamento demonstrativo confirmado.',
    );
  }
  return (
    <Modal
      title={confirmed ? 'Pronto para seguir em frente.' : 'Um passo para começar'}
      subtitle={
        confirmed ? 'Pagamento simulado com sucesso.' : 'Escolha como deseja simular seu pagamento.'
      }
      onClose={onClose}
    >
      {confirmed ? (
        <div className="modal-body payment-success">
          <span>
            <Icon name="Check" size={37} />
          </span>
          <h2>Deu tudo certo!</h2>
          <p>
            {plan
              ? 'Sua assinatura está ativa para sua empresa.'
              : 'Sua fatura foi marcada como paga. Você já pode acompanhar a próxima etapa.'}
          </p>
          <strong>{money(value)}</strong>
          <small>Via {method} · Nenhum valor foi cobrado.</small>
          <button className="btn btn-primary btn-full" onClick={onClose}>
            Continuar na plataforma
            <Icon name="ArrowRight" size={17} />
          </button>
        </div>
      ) : (
        <>
          <div className="modal-body">
            <div className="checkout-summary">
              <div>
                <small>{plan ? 'ASSINATURA MENSAL' : invoice.id}</small>
                <strong>{plan ? plan.name : invoice.title}</strong>
              </div>
              <b>{money(value)}</b>
            </div>
            {!plan && invoice.kind === 'service' && (
              <div className="checkout-split" aria-label="Distribuição do pagamento">
                <div>
                  <span>Especialista · 90%</span>
                  <strong>{money(splitServicePayment(value).specialist)}</strong>
                </div>
                <div>
                  <span>Plataforma · 10%</span>
                  <strong>{money(splitServicePayment(value).platform)}</strong>
                </div>
                <p>
                  A comissão está incluída no valor aprovado; não há acréscimo ao total. Repasse
                  simulado.
                </p>
              </div>
            )}
            <div className="payment-tabs" role="group" aria-label="Forma de pagamento">
              {[
                { name: 'Pix', icon: 'QrCode' },
                { name: 'Cartão de crédito', icon: 'CreditCard' },
                { name: 'Boleto', icon: 'Barcode' },
              ].map((m) => (
                <button
                  className={method === m.name ? 'active' : ''}
                  key={m.name}
                  onClick={() => setMethod(m.name)}
                >
                  <Icon name={m.icon} size={22} />
                  {m.name === 'Cartão de crédito' ? 'Cartão' : m.name}
                </button>
              ))}
            </div>
            {method === 'Pix' && (
              <div className="pix-demo">
                <div className="qr-placeholder">
                  <Icon name="QrCode" size={92} />
                  <span>DEMONSTRAÇÃO</span>
                </div>
                <div>
                  <h3>Pix demonstrativo</h3>
                  <p>
                    Este símbolo não contém uma cobrança real. Confirme abaixo para testar o fluxo.
                  </p>
                  <button
                    className="btn btn-secondary btn-small"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          'VEREDA-DEMONSTRACAO-SEM-VALOR-FINANCEIRO',
                        );
                        setCopied(true);
                      } catch {
                        notify('Código: VEREDA-DEMONSTRACAO-SEM-VALOR-FINANCEIRO', 'error');
                      }
                    }}
                  >
                    <Icon name="Copy" size={15} />
                    {copied ? 'Código copiado' : 'Copiar código de teste'}
                  </button>
                </div>
              </div>
            )}
            {method === 'Cartão de crédito' && (
              <div className="card-demo">
                <div className="fake-card">
                  <Icon name="CreditCard" size={29} />
                  <strong>•••• &nbsp; •••• &nbsp; •••• &nbsp; 4242</strong>
                  <div>
                    <span>VEREDA DEMO</span>
                    <span>12/30</span>
                  </div>
                </div>
                <p className="muted">
                  Cartão fictício pré-configurado. Não informe dados bancários reais.
                </p>
                {!plan && (
                  <label>
                    Parcelamento ilustrativo
                    <select>
                      <option>1x de {money(value)} sem juros</option>
                      <option>2x de {money(value / 2)} sem juros</option>
                      <option>3x de {money(value / 3)} sem juros</option>
                    </select>
                  </label>
                )}
              </div>
            )}
            {method === 'Boleto' && (
              <div className="boleto-demo">
                <Icon name="Barcode" size={64} />
                <h3>Boleto de demonstração</h3>
                <p>Você pode baixar um documento de exemplo. Ele não é pagável.</p>
                <button
                  className="btn btn-secondary"
                  onClick={() =>
                    downloadPDF(
                      'Boleto-demonstrativo',
                      `BOLETO DEMONSTRATIVO — NÃO PAGÁVEL\nVereda Plataforma Ambiental\nValor ilustrativo: ${money(value)}\nServiço: ${plan ? plan.name : invoice.title}\n\nSEM CÓDIGO BANCÁRIO. NÃO EFETUAR PAGAMENTO.\nEste documento existe apenas para demonstrar a interface.`,
                    )
                  }
                >
                  <Icon name="Download" size={16} />
                  Baixar exemplo de boleto
                </button>
              </div>
            )}
            <label className="checkbox-label">
              <input type="checkbox" checked readOnly />
              Entendo que este é um pagamento de demonstração.
            </label>
            {plan && (
              <p className="payment-terms">
                Assinatura única de {money(value)}/mês. A ativação é imediata nesta demonstração e
                substitui uma mensalidade pendente. Cancelamento disponível em Minha assinatura.
              </p>
            )}
            <div className="info-note">
              <Icon name="FlaskConical" size={18} />
              <p>Nenhuma transação, cobrança ou transferência real será realizada.</p>
            </div>
          </div>
          <div className="modal-footer">
            <button className="btn btn-secondary" onClick={onClose}>
              Voltar
            </button>
            <button className="btn btn-primary" onClick={pay}>
              Confirmar pagamento simulado
              <Icon name="ArrowRight" size={16} />
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

export function Finance() {
  const { data, role, visibleRequests } = useStore();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('Todas');
  const [checkout, setCheckout] = useState(null);
  const invoices = data.invoices.filter(
    (i) =>
      role === 'admin' ||
      (role === 'prestador' ? visibleRequests.some((r) => r.id === i.request) : i.company === 'c1'),
  );
  const paid = invoices.filter((i) => i.status === 'Pago');
  const pending = invoices.filter((i) => i.status === 'Pendente');
  const totalPaid = paid.reduce((a, i) => a + i.value, 0);
  const specialistTotal = paid.reduce(
    (total, invoice) => total + splitServicePayment(invoice.value).specialist,
    0,
  );
  const platformTotal = paid
    .filter((invoice) => invoice.kind === 'service')
    .reduce((total, invoice) => total + splitServicePayment(invoice.value).platform, 0);
  const filtered = invoices.filter(
    (i) =>
      `${i.title} ${i.id}`.toLowerCase().includes(query.toLowerCase()) &&
      (tab === 'Todas' || i.status === tab),
  );
  const provider = role === 'prestador';
  return (
    <>
      <PageTitle
        title={provider ? 'Minha remuneração' : 'Financeiro'}
        subtitle={
          provider
            ? 'Transparência para acompanhar o resultado dos seus projetos.'
            : 'Mais clareza para cuidar dos próximos passos do seu negócio.'
        }
      >
        <button
          className="btn btn-secondary"
          onClick={() =>
            exportCSV('vereda-financeiro.csv', [
              [
                'Fatura',
                'Descrição',
                'Valor bruto',
                'Especialista (90%)',
                'Plataforma (10%)',
                'Status',
                'Vencimento',
                'Meio',
              ],
              ...filtered.map((i) => [
                i.id,
                i.title,
                i.value,
                i.kind === 'service' ? splitServicePayment(i.value).specialist : '',
                i.kind === 'service' ? splitServicePayment(i.value).platform : '',
                i.status,
                i.due,
                i.method,
              ]),
            ])
          }
        >
          <Icon name="Download" size={17} />
          Exportar extrato
        </button>
      </PageTitle>
      <div className="metrics-grid three">
        <Metric
          title={provider ? 'Você recebe (90%)' : 'Total pago'}
          value={money(provider ? specialistTotal : totalPaid)}
          icon="CircleCheck"
          detail={
            provider
              ? 'valor líquido após a comissão de 10%'
              : `${paid.length} pagamentos confirmados`
          }
        />
        <Metric
          title={provider ? 'Repasse à plataforma (10%)' : 'Em aberto'}
          value={money(provider ? platformTotal : pending.reduce((a, i) => a + i.value, 0))}
          icon={provider ? 'Percent' : 'Clock3'}
          color="orange"
          detail={
            provider
              ? '10% dos serviços pagos · simulação'
              : `${pending.length} fatura(s) para acompanhar`
          }
        />
        <Metric
          title={provider ? 'Projetos concluídos' : 'Próximo vencimento'}
          value={
            provider
              ? visibleRequests.filter((r) => r.status === 'Concluído').length
              : pending.length
                ? formatDate([...pending].sort((a, b) => a.due.localeCompare(b.due))[0].due)
                : 'Tudo em dia'
          }
          icon="CalendarDays"
          color="blue"
          detail={provider ? 'entregas aprovadas pela empresa' : 'organize-se com tranquilidade'}
        />
      </div>
      {provider && (
        <div className="info-note finance-note">
          <Icon name="Info" />
          <p>
            A divisão dos honorários é de 90% para o especialista e 10% para a plataforma. Não se
            aplica ao valor de empréstimos, prêmios de seguros ou à mensalidade. Nenhum repasse real
            é realizado nesta versão.
          </p>
        </div>
      )}
      <section className="panel">
        <div className="list-tabs">
          {['Todas', 'Pago', 'Pendente', 'Cancelado'].map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {{ Pago: 'Pagas', Pendente: 'Pendentes', Cancelado: 'Canceladas' }[t] || t}
            </button>
          ))}
        </div>
        <div className="list-filters">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Buscar fatura ou descrição..."
          />
          <span className="muted">{filtered.length} registros</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Descrição</th>
                <th>Vencimento</th>
                <th>{provider ? 'Você recebe (90%)' : 'Valor'}</th>
                {role !== 'cliente' && <th>Plataforma (10%)</th>}
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.id}>
                  <td>
                    <div className="table-description">
                      <span className="file-icon">
                        <Icon name={i.kind === 'subscription' ? 'Sparkles' : 'Receipt'} size={19} />
                      </span>
                      <span>
                        <strong>{i.title}</strong>
                        <small>
                          {i.id} {i.method ? `· ${i.method}` : ''}
                        </small>
                      </span>
                    </div>
                  </td>
                  <td className="nowrap">{formatDate(i.due)}</td>
                  <td className="money-cell">
                    {money(provider ? splitServicePayment(i.value).specialist : i.value)}
                  </td>
                  {role !== 'cliente' && (
                    <td className="money-cell">
                      {i.kind === 'service' ? money(splitServicePayment(i.value).platform) : '—'}
                    </td>
                  )}
                  <td>
                    <Status>{i.status}</Status>
                  </td>
                  <td>
                    <div className="table-actions">
                      {i.status === 'Pendente' && role === 'cliente' && (
                        <button
                          className="btn btn-primary btn-small"
                          onClick={() => setCheckout(i)}
                        >
                          Pagar
                        </button>
                      )}
                      <InvoiceDownload
                        invoice={i}
                        showSplit={role !== 'cliente' && i.kind === 'service'}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && (
            <Empty
              title="Nenhuma fatura encontrada"
              text="As cobranças e os pagamentos aparecerão aqui."
            />
          )}
        </div>
      </section>
      <div className="billing-help">
        <Icon name="ShieldCheck" size={22} />
        <div>
          <strong>Você está no controle.</strong>
          <p>
            Faturas e comprovantes desta versão são demonstrativos, sem valor fiscal.{' '}
            <Link to="/suporte">Precisa de ajuda?</Link>
          </p>
        </div>
      </div>
      {checkout && <Checkout invoice={checkout} onClose={() => setCheckout(null)} />}
    </>
  );
}

export function Plans() {
  const { data, update, notify } = useStore();
  const [checkout, setCheckout] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  return (
    <div className="subscription-page">
      <PageTitle
        eyebrow="UMA ASSINATURA, TODA A ESTRUTURA"
        title="Minha assinatura"
        subtitle="Um único plano para organizar a sua operação e conectar sua empresa a especialistas."
      />
      <div className="subscription-layout">
        <section className="panel single-plan-card">
          <span className="subscription-icon">
            <Icon name="Sprout" size={30} />
          </span>
          <div className="single-plan-heading">
            <h2>Plano único</h2>
            <Status>{data.subscription.active ? 'Ativo' : 'Cancelado'}</Status>
          </div>
          <p>{subscriptionPlan.subtitle}</p>
          <div className="single-plan-price">
            {money(subscriptionPlan.price)}
            <span>/mês</span>
          </div>
          <ul className="check-list">
            {subscriptionPlan.features.map((feature) => (
              <li key={feature}>
                <Icon name="Check" size={18} />
                {feature}
              </li>
            ))}
          </ul>
          {data.subscription.active ? (
            <Link className="btn btn-primary btn-full" to="/financeiro">
              Consultar minhas faturas
            </Link>
          ) : (
            <button className="btn btn-primary btn-full" onClick={() => setCheckout(true)}>
              Ativar assinatura
            </button>
          )}
          {data.subscription.active && (
            <div className="subscription-renewal">
              <span>Próxima mensalidade</span>
              <strong>
                {formatDate(data.subscription.nextBilling)} · {money(subscriptionPlan.price)}
              </strong>
            </div>
          )}
        </section>
        <div className="subscription-explanation">
          <section className="panel">
            <SectionTitle title="O que está incluído" />
            <div className="subscription-explanation-body">
              <div className="subscription-benefit">
                <ServiceBenefit
                  icon="ChartNoAxesCombined"
                  title="Gestão comercial gratuita"
                  text="Organize oportunidades, contatos e negociações da sua empresa sem cobrança adicional."
                />
                <ServiceBenefit
                  icon="HardHat"
                  title="Gestão de obras gratuita"
                  text="Acompanhe o orçamento, os custos, o avanço físico e o diário dos seus projetos."
                />
              </div>
            </div>
          </section>
          <section className="panel">
            <SectionTitle title="Atendimento com especialistas" />
            <div className="subscription-explanation-body">
              <p>
                Jurídico, engenharia orçamentista, crédito e capital de giro, seguros e marketing
                digital têm honorários negociados diretamente com o profissional após a solicitação.
              </p>
              <p>
                Não há tabela de preços nem descontos automáticos. Você recebe o escopo, o valor e o
                prazo para aprovar antes de contratar.
              </p>
              <Link className="text-link" to="/servicos">
                Explorar serviços
              </Link>
            </div>
          </section>
        </div>
      </div>
      <section className="panel plan-faq">
        <h2>Como funciona a sua assinatura</h2>
        {[
          {
            q: 'Existe mais de um plano?',
            a: 'Não. A assinatura é única, no valor de R$ 999,90 por mês. Não há faixas, franquias de consulta ou descontos automáticos.',
          },
          {
            q: 'Gestão comercial e de obras têm cobrança adicional?',
            a: 'Não. As ferramentas e os atendimentos dessas duas áreas são gratuitos para os clientes. Quando houver uma solicitação, você aprova o escopo sem passar pelo checkout.',
          },
          {
            q: 'Como pago um especialista?',
            a: 'Depois de negociar com o profissional, aprove a proposta e use o checkout do serviço. Nesta demonstração, Pix, cartão e boleto são simulados. A distribuição prevista dos honorários é de 90% ao profissional e 10% à plataforma, já incluídos no total aprovado.',
          },
          {
            q: 'Posso cancelar a assinatura?',
            a: 'Nesta demonstração, o cancelamento é imediato e cancela a mensalidade pendente. Para reativar, simule o pagamento da assinatura única. Não há cobrança ou integração financeira real.',
          },
        ].map((faq) => (
          <details key={faq.q}>
            <summary>
              {faq.q}
              <Icon name="Plus" size={18} />
            </summary>
            <p>{faq.a}</p>
          </details>
        ))}
      </section>
      {data.subscription.active && (
        <button
          className="text-link text-danger subscription-cancel"
          onClick={() => setCancelOpen(true)}
        >
          Cancelar minha assinatura
        </button>
      )}
      {checkout && <Checkout plan={subscriptionPlan} onClose={() => setCheckout(false)} />}
      {cancelOpen && (
        <Confirm
          title="Cancelar sua assinatura?"
          text="A assinatura será desativada imediatamente na demonstração e a mensalidade pendente será cancelada. Não haverá cobrança real."
          danger
          label="Cancelar assinatura"
          onClose={() => setCancelOpen(false)}
          onConfirm={() => {
            update((current) => ({
              ...current,
              subscription: { ...current.subscription, active: false },
              invoices: current.invoices.map((invoice) =>
                invoice.kind === 'subscription' && invoice.status === 'Pendente'
                  ? { ...invoice, status: 'Cancelado' }
                  : invoice,
              ),
            }));
            notify('Assinatura cancelada na demonstração.');
          }}
        />
      )}
    </div>
  );
}

function ServiceBenefit({ icon, title, text }) {
  return (
    <div>
      <span className="service-icon tone-green">
        <Icon name={icon} size={24} />
      </span>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </div>
  );
}
