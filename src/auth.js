import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

export const neonConfigured = import.meta.env.VITE_DATA_MODE === 'neon';
// Same-origin cookies through the official Neon server toolkit. No DB secret
// and no session token is stored in localStorage/sessionStorage.
export const authClient = neonConfigured
  ? createAuthClient(`${window.location.origin}/api/auth`, { adapter: BetterAuthReactAdapter() })
  : null;
