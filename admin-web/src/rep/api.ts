// Session and HTTP client for the Representative dashboard (/representative).
//
// Representatives are not admins: they have their own token ({ rep: ... }, see
// backend/middleware/repAuth.js), kept under its own keys. This client is a
// separate axios instance on purpose, so the admin token, area header and
// admin "401 = sign out" rules in App.tsx never touch it, and the reverse.
import axios, { type AxiosError } from 'axios';
import { API_URL } from '../lib/area';
import type { RepProfile } from './types';

const TOKEN_KEY = 'repToken';
const PROFILE_KEY = 'repProfile';

export const REP_LOGIN = '/login?as=representative';

export const getRepToken = () => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};

export const getSavedRep = (): RepProfile | null => {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const saveRep = (profile: RepProfile) => {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch { /* storage full or blocked */ }
};

export const saveRepSession = (token: string, profile: RepProfile) => {
  localStorage.setItem(TOKEN_KEY, token);
  saveRep(profile);
};

export const clearRepSession = () => {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(PROFILE_KEY);
  } catch { /* ignore */ }
};

// Office staff with 'office' access can only view complaints
export const canAct = (p?: RepProfile | null) => p?.role === 'owner' || p?.role === 'assistant';
export const isOwner = (p?: RepProfile | null) => p?.role === 'owner';

export const repApi = axios.create({ baseURL: `${API_URL}/rep`, timeout: 30000 });

// Set by RepLayout: goes back to the login page
let onSignedOut: ((msg?: string) => void) | null = null;
export const setSignedOutHandler = (fn: ((msg?: string) => void) | null) => { onSignedOut = fn; };

repApi.interceptors.request.use((config) => {
  const token = getRepToken();
  if (token) config.headers.set('x-auth-token', token);
  return config;
});

repApi.interceptors.response.use(
  (res) => res,
  (err: AxiosError<{ msg?: string }>) => {
    const isAuthCall = String(err.config?.url || '').startsWith('/auth/');
    if (err.response?.status === 401 && !isAuthCall) {
      // A late answer to an old login must not sign out a newer one
      const sent = err.config?.headers?.get('x-auth-token') || null;
      if (sent === getRepToken()) {
        clearRepSession();
        onSignedOut?.(err.response.data?.msg);
      }
    }
    return Promise.reject(err);
  },
);

export const isSignedOut = (err: unknown) => axios.isAxiosError(err) && err.response?.status === 401;

// A message that is safe to show. Server messages (4xx) are written for people;
// anything else (network, timeouts, crashes) gets a plain sentence.
export const friendlyError = (err: unknown, fallback = 'Something went wrong. Please try again.') => {
  if (!axios.isAxiosError(err)) return fallback;
  const msg = err.response?.data?.msg;
  if (typeof msg === 'string' && msg.trim()) return msg;
  if (!err.response) return 'Could not connect. Please check your internet and try again.';
  return fallback;
};
