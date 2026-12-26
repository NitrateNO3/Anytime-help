import { Platform } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { getActiveChatGroup, refreshChatUnreadSoon } from '../utils/chatUnread';

// Screens that show the Updates count (the bell) listen here so the number
// updates as soon as a fee reminder or complaint reply arrives while the app
// is open.
const updateListeners = new Set<() => void>();
export function onUpdateReceived(fn: () => void) {
  updateListeners.add(fn);
  return () => { updateListeners.delete(fn); };
}

let Notifications: any = null;
try {
  if (Constants.appOwnership !== 'expo') {
    Notifications = require('expo-notifications');
    if (Notifications && typeof Notifications.setNotificationHandler === 'function') {
      Notifications.setNotificationHandler({
        handleNotification: async (notification: any) => {
          const data = notification?.request?.content?.data;
          if (data?.type === 'fee_reminder' || data?.type === 'complaint') {
            updateListeners.forEach((fn) => fn());
          }
          if (data?.type === 'chat') {
            refreshChatUnreadSoon(300);
            // Already looking at this chat: no banner or sound
            if (data.groupId && data.groupId === getActiveChatGroup()) {
              return { shouldShowAlert: false, shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
            }
          }
          return { shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false };
        },
      });
    }
  }
} catch (e) {
  // Ignored in Expo Go or if native module not ready
}

const API_URL = 'https://api.anytimehelp.co.in/api';

/**
 * Request permissions and get the Expo Push Token for this device.
 */
export async function registerForPushNotificationsAsync(): Promise<string | undefined> {
  if (!Notifications || Constants.appOwnership === 'expo') {
    return undefined;
  }
  let token;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance?.MAX ?? 4,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7C',
      });
    }

    if (Device.isDevice) {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      
      if (finalStatus !== 'granted') {
        console.log('Failed to get push token for push notification!');
        return;
      }

      // Get the token that uniquely identifies this device
      const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      if (!projectId) {
        console.error('EAS project ID not found in app.json!');
      }
      const tokenResponse = await Notifications.getExpoPushTokenAsync({
        projectId: projectId,
      });
      token = tokenResponse.data;
      console.log('Expo Push Token:', token);
    } else {
      console.log('Must use physical device for Push Notifications');
    }
  } catch (error) {
    console.error('Error during push notification registration:', error);
  }

  return token;
}

// Partner-only logins (hospital / shop staff) have no user account: the /users
// routes answer them with 401, which would sign the person out.
async function isPartnerOnly() {
  try {
    return JSON.parse((await SecureStore.getItemAsync('userData')) || '{}').role === 'Partner';
  } catch (_) {
    return false;
  }
}

/**
 * Partner staff: send new booking notifications to this phone. Called when the
 * partner screens open, also for society staff who work for a partner too.
 */
export async function registerPartnerPush() {
  try {
    const token = await registerForPushNotificationsAsync();
    const authToken = await SecureStore.getItemAsync('userToken');
    if (!token || !authToken) return;
    await axios.put(`${API_URL}/partner/push-token`, { token }, { headers: { 'x-auth-token': authToken } });
    await SecureStore.setItemAsync('partnerPush', '1');
  } catch (error) {
    console.log('Could not set up partner notifications:', error);
  }
}

/**
 * Send the token to your backend
 */
export async function sendPushTokenToBackend(token: string) {
  try {
    const authToken = await SecureStore.getItemAsync('userToken');
    if (!authToken || await isPartnerOnly()) return;

    await axios.put(`${API_URL}/users/push-token`, { expoPushToken: token }, {
      headers: { 'x-auth-token': authToken }
    });
    console.log('Push token successfully sent to backend');
  } catch (error) {
    console.error('Error sending push token to backend:', error);
  }
}

/**
 * Logout: tell the backend to stop sending this account's notifications to this phone.
 * Call it before the login token is deleted. Never blocks logout.
 */
export async function clearPushTokenOnBackend() {
  try {
    const authToken = await SecureStore.getItemAsync('userToken');
    if (!authToken) return;
    if (await SecureStore.getItemAsync('partnerPush')) {
      await axios.put(`${API_URL}/partner/push-token`, { token: '' }, { headers: { 'x-auth-token': authToken }, timeout: 5000 }).catch(() => {});
      await SecureStore.deleteItemAsync('partnerPush');
    }
    if (await isPartnerOnly()) return;
    await axios.delete(`${API_URL}/users/push-token`, {
      headers: { 'x-auth-token': authToken },
      timeout: 5000,
    });
  } catch (error) {
    console.log('Could not clear push token on logout:', error);
  }
}

/**
 * Set the app badge count to 0 to clear it
 */
export async function clearAppBadge() {
  try {
    if (Notifications?.setBadgeCountAsync) {
      await Notifications.setBadgeCountAsync(0);
    }
    const authToken = await SecureStore.getItemAsync('userToken');
    if (authToken && !(await isPartnerOnly())) {
      await axios.put(`${API_URL}/users/clear-badge`, {}, {
        headers: { 'x-auth-token': authToken }
      });
    }
  } catch (error) {
    console.log('Error clearing badge:', error);
  }
}
