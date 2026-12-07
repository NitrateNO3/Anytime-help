// Staff whose number works in several areas hold one Staff account per area.
// The app is signed in to one of them at a time; these helpers list the areas
// and switch the session to another area's account.
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';

const API_URL = 'https://api.anytimehelp.co.in/api';

export type StaffArea = { account_id: string; area_id: string; area_name: string };

// Areas this staff can switch between (empty when they work in only one)
export async function fetchStaffAreas(): Promise<{ areas: StaffArea[]; currentAccountId: string }> {
  const token = await SecureStore.getItemAsync('userToken');
  if (!token) return { areas: [], currentAccountId: '' };
  const res = await axios.get(`${API_URL}/auth/staff-areas`, { headers: { 'x-auth-token': token }, timeout: 15000 });
  return { areas: res.data?.areas || [], currentAccountId: String(res.data?.current_account_id || '') };
}

// Sign in to another area's staff account. Saves the new session and moves
// push notifications along with it. Throws a friendly message on failure.
export async function switchStaffArea(accountId: string) {
  const token = await SecureStore.getItemAsync('userToken');
  if (!token) throw new Error('Please log in again.');
  let data: any;
  try {
    const res = await axios.post(`${API_URL}/auth/switch-area`, { account_id: accountId }, { headers: { 'x-auth-token': token }, timeout: 15000 });
    data = res.data;
  } catch (err: any) {
    throw new Error(err?.response?.data?.msg || 'Could not switch the area. Please try again.');
  }
  if (!data?.token || !data?.user) throw new Error('Could not switch the area. Please try again.');

  await SecureStore.setItemAsync('userToken', data.token);
  await SecureStore.setItemAsync('userData', JSON.stringify(data.user));

  // Make sure this phone keeps getting every area's notifications
  try {
    const { registerForPushNotificationsAsync, sendPushTokenToBackend } = await import('../services/pushNotifications');
    const pushToken = await registerForPushNotificationsAsync();
    if (pushToken) await sendPushTokenToBackend(pushToken);
  } catch (_) {
    // never block the switch on push setup
  }
  return data.user;
}
