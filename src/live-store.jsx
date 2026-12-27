import { useEffect, useRef, useState } from 'react';
import { authClient } from './auth';

export async function api(path, method = 'GET', body) {
  const response = await fetch(`/api/${path}`, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response
    .json()
    .catch(() => ({ error: 'Serviço temporariamente indisponível. Tente novamente.' }));
  if (!response.ok)
    throw Object.assign(new Error(result.error || 'Não foi possível salvar.'), {
      status: response.status,
      code: result.code,
    });
  return result;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const collections = [
  'requests',
  'works',
  'leads',
  'prospects',
  'workProspects',
  'tickets',
  'notifications',
  'documents',
];
function entities(state) {
  const map = new Map();
  for (const company of [state.company, ...(state.otherCompanies || [])])
    if (company.id) map.set(`company:${company.id}`, company);
  for (const [id, p] of Object.entries(state.partnerProfiles || {}))
    map.set(`partner:${id}`, { ...p, id });
  for (const kind of collections)
    for (const item of state[kind] || []) map.set(`${kind}:${item.id}`, item);
  return map;
}
function diff(before, next) {
  const a = entities(before),
    b = entities(next),
    ops = [];
  for (const [key, value] of b) {
    const [kind, id] = key.split(':'),
      old = a.get(key);
    if (!old) {
      if (kind !== 'documents') ops.push({ kind, id, action: 'create', value });
      continue;
    }
    const patch = Object.fromEntries(
      Object.entries(value).filter(
        ([field, v]) =>
          !['id', 'companyName', 'downloadUrl', 'previewUrl', 'history'].includes(field) &&
          !same(old[field], v),
      ),
    );
    if (Object.keys(patch).length)
      ops.push({
        kind,
        id,
        action: 'update',
        patch,
        ...(kind === 'requests' && patch.messages
          ? { appendMessages: patch.messages.slice(old.messages.length) }
          : {}),
      });
  }
  for (const [key] of a)
    if (!b.has(key)) {
      const [kind, id] = key.split(':');
      ops.push({ kind, id, action: 'delete' });
    }
  return ops;
}
function replay(state, batches) {
  let next = structuredClone(state);
  for (const batch of batches)
    for (const op of batch) {
      const apply = (old) => ({ ...old, ...op.value, ...op.patch });
      if (op.kind === 'company') {
        if (next.company.id === op.id) next.company = apply(next.company);
        else if (next.otherCompanies.some((c) => c.id === op.id))
          next.otherCompanies = next.otherCompanies.map((c) => (c.id === op.id ? apply(c) : c));
        else next.otherCompanies.push(apply({}));
      } else if (op.kind === 'partner')
        next.partnerProfiles[op.id] = apply(next.partnerProfiles[op.id]);
      else if (op.action === 'delete') next[op.kind] = next[op.kind].filter((x) => x.id !== op.id);
      else if (op.action === 'create') next[op.kind].unshift(op.value);
      else next[op.kind] = next[op.kind].map((x) => (x.id === op.id ? apply(x) : x));
    }
  return next;
}
export function LiveStoreProvider({ Context, children, switchMode }) {
  const [data, setData] = useState(null),
    [user, setUser] = useState(null),
    [role, setRole] = useState(null);
  const [capabilities, setCapabilities] = useState({});
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [saveStatus, setSaveStatus] = useState('saved'),
    [saveError, setSaveError] = useState(''),
    [toast, setToast] = useState(null);
  const generation = useRef(0);
  const state = useRef(null),
    confirmed = useRef(null),
    versions = useRef({}),
    queue = useRef([]),
    inFlight = useRef(null),
    timer = useRef(null),
    blocked = useRef(false),
    refreshing = useRef(false);
  const notify = (message, type = 'success') =>
    setToast({ message, type, id: crypto.randomUUID() });
  function applyView(result) {
    versions.current = result.versions;
    confirmed.current = result.state;
    state.current = replay(result.state, queue.current);
    setData(state.current);
    setUser(result.user);
    setRole(result.role);
    setCapabilities(result.capabilities || {});
  }
  async function refresh() {
    if (queue.current.length || inFlight.current || refreshing.current) return;
    refreshing.current = true;
    const epoch = generation.current;
    try {
      const result = await api('workspace');
      if (epoch === generation.current && !queue.current.length && !inFlight.current)
        applyView(result);
    } finally {
      refreshing.current = false;
    }
  }
  async function bootstrap() {
    setLoading(true);
    setLoadError('');
    try {
      const result = await authClient.getSession();
      if (result.error) throw new Error('Falha na sessão.');
      if (result.data?.user) await refresh();
    } catch (error) {
      setLoadError(error.message || 'Confira sua conexão e tente novamente.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    bootstrap();
    const interval = setInterval(() => {
      if (state.current && !document.hidden) refresh().catch(() => {});
    }, 15000);
    return () => {
      clearInterval(interval);
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    const guard = (e) => {
      if (queue.current.length || inFlight.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);
  async function flush() {
    clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    if (blocked.current) throw new Error('Atualize os dados para resolver a alteração recusada.');
    const task = (async () => {
      while (queue.current.length) {
        const batch = queue.current[0];
        setSaveStatus('saving');
        try {
          const result = await api('changes', 'POST', {
            operations: batch.map(({ appendMessages, ...op }) => ({
              ...op,
              ...(appendMessages
                ? {
                    patch: {
                      ...op.patch,
                      messages: [
                        ...(confirmed.current.requests.find((r) => r.id === op.id)?.messages || []),
                        ...appendMessages,
                      ],
                    },
                  }
                : {}),
              version: versions.current[`${op.kind}:${op.id}`] || 0,
            })),
          });
          queue.current.shift();
          applyView(result);
        } catch (error) {
          blocked.current = error.status >= 400 && error.status < 500 && error.status !== 429;
          setSaveStatus(blocked.current ? 'conflict' : 'error');
          setSaveError(error.message);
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
    if (blocked.current) {
      notify('Recarregue os dados antes de continuar.', 'error');
      return;
    }
    const next =
      typeof change === 'function' ? change(state.current) : { ...state.current, ...change };
    const ops = diff(state.current, next);
    state.current = next;
    setData(next);
    if (ops.length) {
      queue.current.push(ops);
      setSaveStatus('pending');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => flush().catch(() => {}), 150);
    }
  }
  async function login(email, password, name, attach = true) {
    generation.current++;
    let result;
    try {
      result = name
        ? await authClient.signUp.email({ email, password, name })
        : await authClient.signIn.email({ email, password });
    } catch {
      throw new Error('Não foi possível acessar a conta. Confira os dados e tente novamente.');
    }
    if (result.error)
      throw new Error(
        result.error.code?.includes('USER_ALREADY_EXISTS')
          ? 'Este e-mail já possui uma conta. Entre com sua senha.'
          : 'E-mail ou senha incorretos. Confira os dados de acesso.',
      );
    if (attach) await refresh();
    return true;
  }
  async function logout() {
    try {
      await flush();
      generation.current++;
      const r = await authClient.signOut();
      if (r.error) throw new Error('Falha ao sair.');
      setUser(null);
      setRole(null);
      setCapabilities({});
      setData(null);
      state.current = null;
      return true;
    } catch (error) {
      notify(error.message, 'error');
      return false;
    }
  }
  async function uploadDocument(file, request = '', category = 'Geral') {
    await flush();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const result = await api('documents', 'POST', { name: file.name, dataUrl, request, category });
    versions.current[`documents:${result.document.id}`] =
      result.versions[`documents:${result.document.id}`];
    return result.document;
  }
  const patchRequest = (id, patch) =>
    update((current) => ({
      ...current,
      requests: current.requests.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  return (
    <Context.Provider
      value={{
        data,
        user,
        role,
        capabilities,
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
        flush,
        refresh,
        uploadDocument,
        forwardWorkProspect: async (id, organizationId) => {
          await flush();
          const result = await api(`admin/work-prospects/${id}/forward`, 'POST', {
            organizationId,
          });
          generation.current++;
          applyView(result);
        },
        completeRegistration: async (registration) => {
          applyView(await api('registration', 'POST', registration));
        },
        acceptInvitation: async (token, registration) => {
          await flush();
          applyView(
            await api(`invitations/${token}/accept`, 'POST', registration ? { registration } : {}),
          );
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
