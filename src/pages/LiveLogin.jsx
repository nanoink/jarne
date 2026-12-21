import { useEffect, useState } from 'react';
import { useNavigate, Link, useSearchParams, useLocation, Navigate } from 'react-router-dom';
import { useStore } from '../store';
import { authClient } from '../auth';
import { Brand, Icon } from '../components';
import RegistrationFields from './RegistrationFields';
import { registrationFromForm } from '../registration';

export default function LiveLogin({ reset = false }) {
  const { role, login, switchMode, completeRegistration } = useStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [view, setView] = useState(reset ? 'reset' : 'login');
  const [passwordRecovery, setPasswordRecovery] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const invalidLink = view === 'reset' && (!params.get('token') || params.has('error'));
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/features', { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((features) => setPasswordRecovery(features?.passwordRecovery === true))
      .catch(() => {
        if (!controller.signal.aborted) setPasswordRecovery(false);
      });
    return () => controller.abort();
  }, []);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const values = new FormData(event.currentTarget);
    try {
      if (view === 'forgot') {
        const result = await authClient.requestPasswordReset({
          email: values.get('email'),
        });
        if (result.error)
          throw new Error('Não foi possível solicitar a recuperação. Tente novamente mais tarde.');
        setMessage(
          'Se houver uma conta com esse e-mail, você receberá um link para redefinir a senha.',
        );
      } else if (view === 'reset') {
        if (!params.get('token'))
          throw new Error('Abra o link de recuperação recebido por e-mail.');
        const result = await authClient.resetPassword({
          token: params.get('token'),
          newPassword: values.get('password'),
        });
        if (result.error)
          throw new Error('Link inválido ou expirado. Solicite uma nova recuperação.');
        navigate('/login', { replace: true, state: { passwordUpdated: true } });
      } else {
        if (view === 'signup') {
          const registration = registrationFromForm(values);
          await login(
            values.get('email'),
            values.get('password'),
            registration.contact || registration.name,
            false,
          );
          await completeRegistration(registration);
        } else await login(values.get('email'), values.get('password'));
        navigate(view === 'signup' ? '/mensalidade?cadastro=1' : '/', { replace: true });
      }
    } catch (failure) {
      setError(failure.message || 'Falha na conexão. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }
  const change = (next) => {
    setView(next);
    setError('');
    setMessage('');
  };
  const { state: locationState } = useLocation();
  if (reset && passwordRecovery === false) return <Navigate to="/login" replace />;
  if (!reset && view === 'login' && role && !busy) return <Navigate to="/" replace />;
  return (
    <div className="live-login-page">
      <div className="live-login-card">
        <Brand />
        <span className="eyebrow">SEU ESPAÇO NA VEREDA</span>
        <h1>
          {view === 'signup'
            ? 'Vamos começar.'
            : view === 'forgot'
              ? 'Recupere seu acesso.'
              : view === 'reset'
                ? 'Uma nova senha.'
                : 'Bom ter você por aqui.'}
        </h1>
        <p>
          {view === 'signup'
            ? 'Crie sua conta para organizar sua empresa e suas solicitações.'
            : 'Acesse sua conta para continuar.'}
        </p>
        {locationState?.passwordUpdated && view === 'login' && (
          <p role="status">Senha atualizada. Entre com a nova senha.</p>
        )}
        {invalidLink ? (
          <p role="alert" className="form-error">
            Link inválido ou expirado. Volte ao login e solicite um novo link.
          </p>
        ) : (
          <form onSubmit={submit} key={view}>
            {view === 'signup' && <RegistrationFields />}
            {view !== 'reset' && (
              <label>
                E-mail
                <input name="email" type="email" required maxLength={320} autoComplete="username" />
              </label>
            )}
            {view !== 'forgot' && (
              <label>
                Senha
                <input
                  name="password"
                  type="password"
                  required
                  minLength={view === 'login' ? 1 : 8}
                  maxLength={128}
                  autoComplete={view === 'login' ? 'current-password' : 'new-password'}
                />
              </label>
            )}
            {view === 'signup' && (
              <small>
                Use pelo menos 8 caracteres. Sua conta será criada com perfil de empresa.
              </small>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {message && <p role="status">{message}</p>}
            <button
              disabled={busy || (reset && !passwordRecovery)}
              className="btn btn-primary btn-full"
            >
              {busy
                ? 'Aguarde…'
                : view === 'signup'
                  ? 'Criar conta'
                  : view === 'forgot'
                    ? 'Enviar instruções'
                    : view === 'reset'
                      ? 'Salvar nova senha'
                      : 'Entrar na plataforma'}
              <Icon name="ArrowRight" size={18} />
            </button>
          </form>
        )}
        <div className="live-login-links">
          {reset ? (
            <Link className="text-link" to="/login" replace>
              Voltar para entrar
            </Link>
          ) : (
            <>
              <button
                type="button"
                className="text-link"
                disabled={busy}
                onClick={() => change(view === 'login' ? 'signup' : 'login')}
              >
                {view === 'login' ? 'Criar uma conta' : 'Voltar para entrar'}
              </button>
              {passwordRecovery && view === 'login' && (
                <button type="button" className="text-link" onClick={() => change('forgot')}>
                  Esqueci minha senha
                </button>
              )}
            </>
          )}
        </div>
        <div className="demo-login-note">
          <Icon name="FlaskConical" size={20} />
          <div>
            <strong>Quer conhecer a plataforma?</strong>
            <p>Explore os perfis e exemplos prontos.</p>
            <Link to="/login" onClick={() => switchMode('demo')} className="text-link">
              Explorar demonstração
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
