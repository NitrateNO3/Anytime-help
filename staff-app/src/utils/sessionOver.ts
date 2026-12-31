import * as SecureStore from 'expo-secure-store';

// People stay logged in until they log out themselves. A 401 alone is not enough to
// sign someone out: it can come from a route this login may not use, a request sent
// without a token, or a server hiccup. Only these answers mean the login is dead.
const DEAD_CODES = ['USER_GONE', 'BAD_TOKEN'];
const DEAD_MSG = 'User no longer exists, authorization denied'; // servers without codes

export async function isSessionOver(error: any): Promise<boolean> {
  if (error?.response?.status !== 401) return false;
  const { code, msg } = error.response.data || {};
  if (!DEAD_CODES.includes(code) && msg !== DEAD_MSG) return false;
  // A late answer to an older login must not end the current one
  try {
    const headers = error.config?.headers;
    const sent = typeof headers?.get === 'function' ? headers.get('x-auth-token') : headers?.['x-auth-token'];
    return !!sent && sent === (await SecureStore.getItemAsync('userToken'));
  } catch {
    return false;
  }
}
