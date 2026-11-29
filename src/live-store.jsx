import { useEffect, useRef, useState } from 'react';
import { authClient } from './auth';
import { dateOffset } from './data';

async function workspaceRequest(method = 'GET', body) {
  const response = await fetch('/api/workspace', {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(result.error || 'Não foi possível salvar.'), {
      status: response.status,
    });
  return result;
}

export function LiveStoreProvider({ Context, children, switchMode }) {
  const [data, setData] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveStatus, setSaveStatus] = useState('saved');
  const [saveError, setSaveError] = useState('');
  const [toast, setToast] = useState(null);
  const state = useRef(null),
    revision = useRef(0),
    pending = useRef(null);
  const inFlight = useRef(null),
    timer = useRef(null),
    conflict = useRef(false);
  const notify = (message, type = 'success') =>
    setToast({ message, type, id: crypto.randomUUID() });

  async function attachAccount() {
    const result = await workspaceRequest();
    state.current = result.state;
    revision.current = result.revision;
    pending.current = null;
    conflict.current = false;
    setSaveStatus('saved');
    setSaveError('');
    setData(result.state);
    setUser({
      ...result.user,
      label: 'Empresa',
      company: 'c1',
      initials: (result.user.name || result.user.email).slice(0, 2).toUpperCase(),
    });
  }
  async function bootstrap() {
    setLoading(true);
    setLoadError('');
    try {
      const result = await authClient.getSession();
      if (result.error) throw new Error('Não foi possível consultar sua sessão. Tente novamente.');
      if (result.data?.user) await attachAccount();
    } catch {
      setLoadError('Confira sua conexão e tente novamente.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    bootstrap();
    return () => clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    const preventLoss = (event) => {
      if (pending.current || inFlight.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', preventLoss);
    return () => window.removeEventListener('beforeunload', preventLoss);
  }, []);

  async function flush() {
    clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    if (conflict.current) throw new Error('Recarregue para resolver o conflito entre abas.');
    if (!pending.current) return;
    // Every caller, including logout, awaits the complete drain. Updates made
    // during an in-flight request must also finish before the session is ended.
    const task = (async () => {
      while (pending.current) {
        const snapshot = pending.current;
        pending.current = null;
        setSaveStatus('saving');
        try {
          const result = await workspaceRequest('PUT', {
            state: snapshot,
            revision: revision.current,
          });
          revision.current = result.revision;
        } catch (error) {
          pending.current ||= snapshot;
          conflict.current = error.status === 409;
          setSaveError(error.message);
          setSaveStatus(conflict.current ? 'conflict' : 'error');
          throw error;
        }
      }
      setSaveStatus('saved');
      setSaveError('');
    })();
    inFlight.current = task;
    try {
      await task;
    } finally {
      inFlight.current = null;
    }
  }
  function update(change) {
    const next =
      typeof change === 'function' ? change(state.current) : { ...state.current, ...change };
    state.current = next;
    pending.current = next;
    setData(next);
    setSaveStatus(conflict.current ? 'conflict' : 'pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      flush().catch(() => {});
    }, 250);
  }
  async function login(email, password, name) {
    let result;
    try {
      result = name
        ? await authClient.signUp.email({ email, password, name })
        : await authClient.signIn.email({ email, password });
    } catch (error) {
      if (/invalid (email|password)|incorrect password/i.test(error.message))
        throw new Error('E-mail ou senha incorretos.');
      if (/already exists/i.test(error.message))
        throw new Error('Este e-mail já possui uma conta. Entre com sua senha.');
      throw new Error('Não foi possível acessar a conta. Confira os dados e tente novamente.');
    }
    if (result.error) {
      if (['INVALID_EMAIL_OR_PASSWORD', 'INVALID_PASSWORD'].includes(result.error.code))
        throw new Error('E-mail ou senha incorretos.');
      if (result.error.code?.includes('USER_ALREADY_EXISTS'))
        throw new Error('Este e-mail já possui uma conta. Entre com sua senha.');
      throw new Error(
        result.error.code === 'EMAIL_NOT_VERIFIED'
          ? 'Verifique seu e-mail antes de entrar.'
          : 'Não foi possível acessar a conta. Confira os dados e tente novamente.',
      );
    }
    await attachAccount();
    return true;
  }
  async function logout() {
    try {
      await flush();
      const result = await authClient.signOut();
      if (result.error) throw new Error('Não foi possível encerrar a sessão.');
      setUser(null);
      setData(null);
      state.current = null;
      return true;
    } catch (error) {
      notify(error.message, 'error');
      return false;
    }
  }
  const patchRequest = (id, patch, event) =>
    update((current) => ({
      ...current,
      requests: current.requests.map((item) =>
        item.id === id
          ? {
              ...item,
              ...patch,
              history: event
                ? [...item.history, { id: crypto.randomUUID(), text: event, date: dateOffset() }]
                : item.history,
            }
          : item,
      ),
    }));
  return (
    <Context.Provider
      value={{
        data,
        user,
        role: user ? 'cliente' : null,
        loading,
        loadError,
        bootstrap,
        mode: 'neon',
        neonConfigured: true,
        switchMode,
        login,
        logout,
        update,
        notify,
        toast,
        setToast,
        storageWarning: false,
        visibleRequests: data?.requests || [],
        patchRequest,
        saveStatus,
        saveError,
        retrySave: () => flush().catch(() => {}),
      }}
    >
      {children}
    </Context.Provider>
  );
}
