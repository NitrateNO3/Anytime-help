// HTTP client for the Representative app. Every call goes to /api/rep on the
// same backend as the main AnytimeHelp app.
import axios, { AxiosError } from 'axios';
import { getToken, clearSession } from './session';

export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.anytimehelp.co.in/api';

export const api = axios.create({ baseURL: `${API_URL}/rep`, timeout: 30000 });

// Called when the server says the session is no longer valid (for example the
// Super Admin turned off this official's app access). Set by the root layout.
let onSignedOut: ((msg?: string) => void) | null = null;
export const setSignedOutHandler = (fn: (msg?: string) => void) => { onSignedOut = fn; };

api.interceptors.request.use(async (config) => {
  const token = await getToken();
  if (token) config.headers.set('x-auth-token', token);
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (err: AxiosError<any>) => {
    const isAuthCall = String(err.config?.url || '').startsWith('/auth/');
    if (err.response?.status === 401 && !isAuthCall) {
      await clearSession();
      onSignedOut?.(err.response.data?.msg);
    }
    return Promise.reject(err);
  }
);

// A message that is safe to show the user. Server messages are written for
// users; anything else (network, timeouts, crashes) gets a plain sentence.
export const friendlyError = (err: any, fallback = 'Something went wrong. Please try again.') => {
  const msg = err?.response?.data?.msg;
  if (typeof msg === 'string' && msg.trim()) return msg;
  if (err?.code === 'ECONNABORTED' || err?.message === 'Network Error' || !err?.response) {
    return 'Could not connect. Please check your internet and try again.';
  }
  return fallback;
};
