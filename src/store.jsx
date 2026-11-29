import { createContext, useContext, useState } from 'react';
import { accounts, createSeed, dateOffset } from './data';
import { migrateDemoData } from './migrations';
import { neonConfigured } from './auth';
import { LiveStoreProvider } from './live-store';

const Context = createContext(null);
const DATA_KEY = 'vereda.demo.data.v1';
const AUTH_KEY = 'vereda.demo.auth.v1';
function loadData() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(DATA_KEY));
    if (
      [1, 2].includes(cached?.version) &&
      ['requests', 'invoices', 'documents', 'works', 'leads', 'tickets', 'notifications'].every(
        (key) => Array.isArray(cached[key]),
      ) &&
      cached.company &&
      cached.subscription
    )
      return migrateDemoData(cached);
  } catch {
    /* Uma sessão indisponível começa com os dados de demonstração. */
  }
  return createSeed();
}
function loadAuth() {
  try {
    const role = sessionStorage.getItem(AUTH_KEY);
    return accounts[role] ? role : null;
  } catch {
    return null;
  }
}
export function StoreProvider({ children }) {
  const [mode, setMode] = useState(() => {
    if (!neonConfigured) return 'demo';
    try {
      return sessionStorage.getItem('vereda.mode') === 'demo' ? 'demo' : 'neon';
    } catch {
      return 'neon';
    }
  });
  const switchMode = (next) => {
    try {
      sessionStorage.setItem('vereda.mode', next);
    } catch {
      /* In-memory selection still works. */
    }
    setMode(next);
  };
  return mode === 'neon' ? (
    <LiveStoreProvider Context={Context} switchMode={switchMode}>
      {children}
    </LiveStoreProvider>
  ) : (
    <DemoStoreProvider switchMode={switchMode}>{children}</DemoStoreProvider>
  );
}
function DemoStoreProvider({ children, switchMode }) {
  const [data, setData] = useState(loadData);
  const [role, setRole] = useState(loadAuth);
  const [toast, setToast] = useState(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const notify = (message, type = 'success') => {
    setToast({ message, type, id: crypto.randomUUID() });
  };
  function update(change) {
    setData((current) => {
      const next = typeof change === 'function' ? change(current) : { ...current, ...change };
      try {
        sessionStorage.setItem(DATA_KEY, JSON.stringify(next));
        setStorageWarning(false);
      } catch {
        setStorageWarning(true);
      }
      return next;
    });
  }
  const login = (email, password) => {
    const match = Object.entries(accounts).find(
      ([, account]) =>
        account.email === email.trim().toLowerCase() && account.password === password,
    );
    if (!match) return false;
    setRole(match[0]);
    try {
      sessionStorage.setItem(AUTH_KEY, match[0]);
    } catch {
      setStorageWarning(true);
    }
    return true;
  };
  const logout = () => {
    setRole(null);
    try {
      sessionStorage.removeItem(AUTH_KEY);
    } catch {
      /* A navegação continua em memória. */
    }
  };
  const reset = () => {
    update(createSeed());
    notify('Demonstração restaurada. Tudo pronto para recomeçar.');
  };
  const user = accounts[role];
  const visibleRequests = data.requests.filter(
    (item) =>
      role === 'admin' ||
      (role === 'prestador' ? item.specialist === user.specialist : item.company === user?.company),
  );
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
        update,
        role,
        user,
        login,
        logout,
        reset,
        visibleRequests,
        patchRequest,
        notify,
        toast,
        setToast,
        storageWarning,
        mode: 'demo',
        neonConfigured,
        switchMode,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const useStore = () => useContext(Context);
