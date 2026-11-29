import { useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import { authClient } from '../auth';
import { Brand, Icon } from '../components';

export default function LiveLogin() {
  const { login, switchMode } = useStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [view, setView] = useState(
    window.location.pathname === '/auth/reset-password' ? 'reset' : 'login',
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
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
          redirectTo: `${window.location.origin}/auth/reset-password`,
        });
        if (result.error)
          throw new Error('Não foi possível solicitar a recuperação. Tente novamente mais tarde.');
        setMessage(
          'Solicitação recebida. Se a conta existir e o envio estiver disponível, você receberá as instruções por e-mail.',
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
        setView('login');
        setMessage('Senha atualizada. Entre com sua nova senha.');
      } else {
        await login(
          values.get('email'),
          values.get('password'),
          view === 'signup' ? values.get('name') : undefined,
        );
        navigate('/', { replace: true });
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
        <form onSubmit={submit} key={view}>
          {view === 'signup' && (
            <label>
              Seu nome
              <input name="name" required minLength={2} maxLength={100} autoComplete="name" />
            </label>
          )}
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
            <small>Use pelo menos 8 caracteres. Sua conta será criada com perfil de empresa.</small>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {message && <p role="status">{message}</p>}
          <button disabled={busy} className="btn btn-primary btn-full">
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
        <div className="live-login-links">
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => change(view === 'login' ? 'signup' : 'login')}
          >
            {view === 'login' ? 'Criar uma conta' : 'Voltar para entrar'}
          </button>
          {false && view === 'login' && (
            <button type="button" className="text-link" onClick={() => change('forgot')}>
              Esqueci minha senha
            </button>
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
