import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api } from '../live-store';
import { useStore } from '../store';
import { services } from '../data';
import { Brand, Empty, PageTitle, Modal } from '../components';
import RegistrationFields from './RegistrationFields';
import { registrationFromForm } from '../registration';

const roleLabel = { cliente: 'Empresa', prestador: 'Prestador', admin: 'Administrador' };

export default function Access() {
  const { data, notify } = useStore();
  const [directory, setDirectory] = useState(null),
    [error, setError] = useState(''),
    [open, setOpen] = useState(false),
    [role, setRole] = useState('cliente'),
    [link, setLink] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      setDirectory(await api('admin/access'));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function action(path, body) {
    try {
      await api(path, 'POST', body);
      await load();
    } catch (e) {
      notify(e.message, 'error');
    }
  }
  return (
    <>
      <PageTitle
        title="Acessos e convites"
        subtitle="Convide empresas, especialistas e administradores por um link de uso único."
      >
        <button
          className="btn btn-primary"
          onClick={() => {
            setOpen(true);
            setLink('');
          }}
        >
          Criar convite
        </button>
      </PageTitle>
      {error && (
        <p className="form-error" role="alert">
          {error}
          <button className="text-link" onClick={load}>
            Tentar novamente
          </button>
        </p>
      )}
      {directory && (
        <>
          <section className="panel">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Pessoa</th>
                    <th>Perfil</th>
                    <th>Empresa</th>
                    <th>Acesso</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        {u.name}
                        <small style={{ display: 'block' }}>{u.email}</small>
                      </td>
                      <td>{u.role}</td>
                      <td>
                        {[data.company, ...data.otherCompanies].find(
                          (c) => c.id === u.organizationId,
                        )?.shortName || 'Plataforma'}
                      </td>
                      <td>
                        <button
                          className="btn btn-secondary btn-small"
                          onClick={() =>
                            action(`admin/users/${u.id}/active`, { active: !u.active })
                          }
                        >
                          {u.active ? 'Desativar' : 'Reativar'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel" style={{ marginTop: 24, padding: 24 }}>
            <h2>Convites recentes</h2>
            {directory.invites.map((i) => (
              <div
                key={i.id}
                style={{
                  display: 'flex',
                  gap: 16,
                  justifyContent: 'space-between',
                  padding: '14px 0',
                  borderBottom: '1px solid #eee',
                }}
              >
                <span>
                  {i.email || 'Link aberto'} · {roleLabel[i.role]}
                  <small style={{ display: 'block' }}>
                    {i.acceptedAt
                      ? 'Aceito'
                      : i.revoked
                        ? 'Revogado'
                        : new Date(i.expiresAt) < new Date()
                          ? 'Expirado'
                          : `Válido até ${new Date(i.expiresAt).toLocaleDateString('pt-BR')}`}
                  </small>
                </span>
                {!i.acceptedAt && !i.revoked && (
                  <button
                    className="text-link"
                    onClick={() => action(`admin/invitations/${i.id}/revoke`, {})}
                  >
                    Revogar
                  </button>
                )}
              </div>
            ))}
            {!directory.invites.length && <Empty title="Nenhum convite criado" />}
          </section>
          <section className="panel" style={{ marginTop: 24, padding: 24 }}>
            <h2>Histórico da operação</h2>
            {directory.events.slice(0, 30).map((e) => (
              <p key={e.id}>
                <small>
                  {new Date(e.createdAt).toLocaleString('pt-BR')} ·{' '}
                  {directory.users.find((u) => u.id === e.actorId)?.name || 'Administrador'}
                </small>
                <br />
                {e.action} · {e.entityId}
              </p>
            ))}
          </section>
        </>
      )}
      {open && (
        <Modal title="Convidar uma pessoa" onClose={() => setOpen(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const f = Object.fromEntries(new FormData(e.currentTarget));
              for (const field of ['email', 'organizationId'])
                if (!f[field]?.trim()) delete f[field];
              if (role !== 'prestador') {
                delete f.service;
                delete f.title;
              }
              if (role !== 'cliente') delete f.organizationId;
              try {
                const r = await api('admin/invitations', 'POST', f);
                setLink(r.url);
                await load();
              } catch (e) {
                notify(e.message, 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="modal-body">
              {link ? (
                <>
                  <p>
                    Envie este link diretamente à pessoa convidada. Válido por 7 dias e para um
                    único uso.
                  </p>
                  <label>
                    Link do convite
                    <input readOnly value={link} onFocus={(e) => e.target.select()} />
                  </label>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(link);
                        notify('Link copiado.');
                      } catch {
                        notify('Selecione o link e copie.');
                      }
                    }}
                  >
                    Copiar link
                  </button>
                </>
              ) : (
                <>
                  <label>
                    Perfil
                    <select name="role" value={role} onChange={(e) => setRole(e.target.value)}>
                      <option value="cliente">Empresa</option>
                      <option value="prestador">Prestador</option>
                      <option value="admin">Administrador</option>
                    </select>
                  </label>
                  <label>
                    {role === 'admin' ? 'E-mail' : 'Restringir a um e-mail (opcional)'}
                    <input name="email" type="email" required={role === 'admin'} maxLength={320} />
                  </label>
                  {role === 'cliente' && (
                    <label>
                      Empresa
                      <select name="organizationId">
                        <option value="">Cadastrar nova empresa</option>
                        {[data.company, ...data.otherCompanies]
                          .filter((c) => c.id && c.active !== false)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.shortName || c.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {role === 'prestador' && (
                    <>
                      <label>
                        Área
                        <select name="service">
                          {services.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Especialidade
                        <input name="title" maxLength={120} />
                      </label>
                    </>
                  )}
                </>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
                Fechar
              </button>
              {!link && (
                <button disabled={busy} className="btn btn-primary">
                  {busy ? 'Criando…' : 'Gerar link'}
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
export function Invitation() {
  const { token } = useParams();
  return <InvitationForm key={token} token={token} />;
}

function InvitationForm({ token }) {
  const navigate = useNavigate();
  const { mode, switchMode, user, role, data, login, acceptInvitation, logout } = useStore();
  const [invite, setInvite] = useState(null),
    [error, setError] = useState(''),
    [signup, setSignup] = useState(true),
    [busy, setBusy] = useState(false),
    [signedInEmail, setSignedInEmail] = useState(''),
    [accountRejected, setAccountRejected] = useState(false);
  const connectedEmail = user?.email || signedInEmail;
  const needsRegistration = invite?.role === 'cliente' && !invite.organization_name;
  const wrongEmail =
    connectedEmail && invite?.email && connectedEmail.toLowerCase() !== invite.email.toLowerCase();
  const incompatibleProfile =
    user &&
    invite &&
    ((role !== 'cliente' && role !== invite.role) ||
      (role === 'cliente' &&
        needsRegistration &&
        (data?.company?.personType || data?.company?.cnpj)));
  const accountConflict = incompatibleProfile || accountRejected;
  const requiresNewInvite = accountConflict && invite?.email && !wrongEmail;

  useEffect(() => {
    if (mode !== 'neon') {
      switchMode('neon');
      return;
    }
    api(`invitations/${token}`)
      .then(setInvite)
      .catch((e) => setError(e.message));
  }, [token, mode]);

  async function switchAccount() {
    setBusy(true);
    setError('');
    try {
      if (await logout()) {
        setSignedInEmail('');
        setAccountRejected(false);
        setSignup(true);
      } else {
        setError('Não foi possível sair da conta atual. Tente novamente.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const f = new FormData(e.currentTarget);
      const registration = needsRegistration ? registrationFromForm(f) : undefined;
      if (!connectedEmail) {
        const email = (invite.email || f.get('email')).trim();
        const name = registration?.contact || registration?.name || f.get('name');
        await login(email, f.get('password'), signup ? name : undefined, false);
        setSignedInEmail(email);
      }
      await acceptInvitation(token, registration);
      navigate(needsRegistration ? '/mensalidade?cadastro=1' : '/', { replace: true });
    } catch (e) {
      if (e.code === 'INVITATION_ACCOUNT_CONFLICT') setAccountRejected(true);
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="live-login-page">
      <div className="live-login-card">
        <Brand />
        <h1>Seu acesso à Vereda</h1>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {invite && (
          <>
            <p>
              Perfil <strong>{roleLabel[invite.role]}</strong>
              {invite.organization_name ? ` · ${invite.organization_name}` : ''}.
            </p>
            {connectedEmail && (
              <div className="invitation-session">
                <p>
                  Conta conectada <strong>{connectedEmail}</strong>
                </p>
                {wrongEmail ? (
                  <p role="alert">
                    Este convite é para <strong>{invite.email}</strong>. Entre com esse e-mail para
                    continuar.
                  </p>
                ) : (
                  accountConflict && (
                    <p role="alert">
                      {requiresNewInvite
                        ? 'Este convite está vinculado ao e-mail da conta atual. Peça um novo convite para outro e-mail.'
                        : 'A conta conectada já tem um perfil ou empresa vinculada. Use outra conta para aceitar este convite.'}
                    </p>
                  )
                )}
                {!requiresNewInvite && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={switchAccount}
                  >
                    Sair e usar outra conta
                  </button>
                )}
              </div>
            )}
            {!(wrongEmail || accountConflict) && (
              <form onSubmit={submit}>
                {needsRegistration && <RegistrationFields />}
                {!connectedEmail && (
                  <>
                    {signup && !needsRegistration && (
                      <label>
                        Seu nome
                        <input
                          name="name"
                          minLength={2}
                          maxLength={100}
                          required
                          autoComplete="name"
                        />
                      </label>
                    )}
                    <label>
                      E-mail
                      <input
                        name="email"
                        type="email"
                        defaultValue={invite.email || ''}
                        readOnly={Boolean(invite.email)}
                        required
                        maxLength={320}
                        autoComplete="username"
                      />
                    </label>
                    <label>
                      {signup ? 'Crie sua senha' : 'Senha'}
                      <input
                        type="password"
                        name="password"
                        minLength={signup ? 8 : 1}
                        maxLength={128}
                        required
                        autoComplete={signup ? 'new-password' : 'current-password'}
                      />
                    </label>
                  </>
                )}
                <button disabled={busy} className="btn btn-primary btn-full">
                  {busy
                    ? 'Aguarde…'
                    : connectedEmail
                      ? 'Aceitar convite'
                      : signup
                        ? 'Criar conta e aceitar'
                        : 'Entrar e aceitar'}
                </button>
                {!connectedEmail && (
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy}
                    onClick={() => {
                      setSignup(!signup);
                      setError('');
                    }}
                  >
                    {signup ? 'Já tenho uma conta' : 'Quero criar uma conta'}
                  </button>
                )}
              </form>
            )}
          </>
        )}
        <Link to="/login" className="text-link">
          Voltar para o acesso
        </Link>
      </div>
    </div>
  );
}
