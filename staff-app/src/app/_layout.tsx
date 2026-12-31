import 'react-native-gesture-handler';
import 'react-native-reanimated';
import { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, Linking, StyleSheet, Platform, AppState } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import Toast from 'react-native-toast-message';
import * as SecureStore from 'expo-secure-store';
import { io } from 'socket.io-client';
import { socketAuth } from '../utils/socketAuth';
import { isSessionOver } from '../utils/sessionOver';
import '../utils/apiAuth';
import axios from 'axios';
import Constants from 'expo-constants';
import '../i18n';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { CopilotProvider } from 'react-native-copilot';
import { requireOptionalNativeModule } from 'expo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Updates from 'expo-updates';
import MaintenanceScreen, { MaintenanceState } from '../components/MaintenanceScreen';
import { AppAlertHost } from '../components/AppAlert';

const MAINTENANCE_CACHE_KEY = 'maintenanceState';

export { ErrorBoundary } from 'expo-router';

let Notifications: any = null;
try {
  if (Constants.appOwnership !== 'expo') {
    Notifications = require('expo-notifications');
  }
} catch (e) {
  // Gracefully ignored in Expo Go
}

const API_URL = 'https://api.anytimehelp.co.in';

export default function RootLayout() {
  const router = useRouter();
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [playStoreUrl, setPlayStoreUrl] = useState('');
  const [maintenance, setMaintenance] = useState<MaintenanceState | null>(null);

  const applyMaintenance = (m: any) => {
    const next: MaintenanceState = { enabled: !!m?.enabled, message: m?.message || '', ends_at: m?.ends_at || null };
    setMaintenance(next.enabled ? next : null);
    SecureStore.setItemAsync(MAINTENANCE_CACHE_KEY, JSON.stringify(next)).catch(() => {});
  };

  const applyCachedMaintenance = async () => {
    try {
      const raw = await SecureStore.getItemAsync(MAINTENANCE_CACHE_KEY);
      if (!raw) return;
      const cached: MaintenanceState = JSON.parse(raw);
      const endsAt = cached.ends_at ? new Date(cached.ends_at).getTime() : NaN;
      if (cached.enabled && !(endsAt && Date.now() > endsAt + 60 * 60 * 1000)) setMaintenance(cached);
    } catch (_) {}
  };

  const checkVersion = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/config`);
      const {
        staff_min_version,
        staff_play_store_url,
        staff_app_store_url,
        maintenance: maintenanceData,
      } = res.data || {};
      applyMaintenance(maintenanceData);

      // Only check the standalone Staff app's own version fields (never the main Resident app's)
      if (!staff_min_version || typeof staff_min_version !== 'string') {
        return;
      }

      const currentVersion = Constants.expoConfig?.version || '1.0.0';
      const isOutdated = currentVersion.localeCompare(staff_min_version, undefined, { numeric: true, sensitivity: 'base' }) < 0;

      if (isOutdated) {
        const targetUrl = Platform.OS === 'ios'
          ? (staff_app_store_url || '')
          : (staff_play_store_url || 'https://play.google.com/store/apps/details?id=com.quenchmark.anytimestaff');
        setPlayStoreUrl(targetUrl);
        setShowUpdateModal(true);
      } else {
        setShowUpdateModal(false);
      }
    } catch (e) {
      console.error('Error checking version:', e);
      await applyCachedMaintenance();
    }
  };

  useEffect(() => {
    if (!maintenance?.enabled) return;
    const timer = setInterval(checkVersion, 60 * 1000);
    return () => clearInterval(timer);
  }, [maintenance?.enabled]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') checkVersion();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (__DEV__) {
      try {
        const DevMenuPreferences = requireOptionalNativeModule('DevMenuPreferences');
        DevMenuPreferences?.setPreferencesAsync({
          showFloatingActionButton: false,
        });
      } catch (e) {
        // Ignored if not running inside expo-dev-menu
      }
    }

    applyCachedMaintenance();
    checkVersion();

    // Check and auto-apply EAS OTA updates in production
    const checkForUpdates = async () => {
      if (__DEV__) return;
      try {
        if (Updates.isEnabled) {
          const update = await Updates.checkForUpdateAsync();
          if (update.isAvailable) {
            await Updates.fetchUpdateAsync();
            await Updates.reloadAsync();
          }
        }
      } catch (err) {
        console.log('OTA update check skipped/error:', err);
      }
    };
    checkForUpdates();

    // Setup Push Notifications
    const setupPushNotifications = async () => {
      try {
        const token = await SecureStore.getItemAsync('userToken');
        const userDataStr = await SecureStore.getItemAsync('userData');
        const storedRole = userDataStr ? JSON.parse(userDataStr)?.role : null;
        if (token) {
          const { registerForPushNotificationsAsync, sendPushTokenToBackend, clearAppBadge } = await import('../services/pushNotifications');
          const pushToken = await registerForPushNotificationsAsync();
          if (pushToken) {
            if (storedRole === 'Partner') {
              await axios.put(`${API_URL}/api/partner/push-token`, { token: pushToken }, { headers: { 'x-auth-token': token } }).catch(() => {});
            } else {
              await sendPushTokenToBackend(pushToken);
            }
          }
          await clearAppBadge();
        }
      } catch (err) {
        console.error('Push notification setup error:', err);
      }
    };
    setupPushNotifications();

    // Navigate when notification is tapped (Staff-only routes)
    const handleNotificationNavigation = async (response: any) => {
      try {
        const data = response?.notification?.request?.content?.data;
        if (!data) return;

        const complaintId = data.id || data.complaintId || data._id;
        const type = data.type || (complaintId ? 'complaint' : null);

        let storedUser: any = null;
        try {
          const userDataStr = await SecureStore.getItemAsync('userData');
          if (userDataStr) {
            storedUser = JSON.parse(userDataStr);
          }
        } catch (e) {
          console.error('Error reading userData for notification tap:', e);
        }

        if (!storedUser) return;
        if (storedUser.role === 'Partner') {
          if (type === 'partner_new_booking' || type === 'partner_booking_cancelled') {
            setTimeout(() => router.replace('/partner' as any), 400);
          }
          return;
        }
        if (storedUser.role !== 'Staff') return;

        // Staff working in several areas: switch to the target area first
        if (data.areaId && String(data.areaId) !== String(storedUser.area_id || '')) {
          try {
            const { fetchStaffAreas, switchStaffArea } = await import('../utils/staffArea');
            const { areas } = await fetchStaffAreas();
            const target = areas.find(a => a.area_id === String(data.areaId));
            if (target && target.account_id !== String(storedUser.id || storedUser._id || '')) {
              await switchStaffArea(target.account_id);
              if (router.canDismiss()) router.dismissAll();
              router.replace('/staff');
            }
          } catch (e) {
            console.log('Could not switch area for notification:', e);
          }
        }

        setTimeout(() => {
          if (type === 'complaint' && complaintId) {
            router.push(`/task-details?id=${complaintId}` as any);
          } else if (type === 'official_post' && data.officialId) {
            router.push({ pathname: '/staff-community' as any, params: { officialId: String(data.officialId) } });
          } else if (type === 'announcement' || type === 'chat') {
            router.replace('/staff');
          }
        }, 500);
      } catch (err) {
        console.error('Error handling notification tap:', err);
      }
    };

    const initialNotificationTimer = setTimeout(async () => {
      try {
        if (Notifications?.getLastNotificationResponseAsync) {
          const response = await Notifications.getLastNotificationResponseAsync();
          if (response) {
            handleNotificationNavigation(response);
          }
        }
      } catch (e) {
        console.log('Error reading initial notification response:', e);
      }
    }, 1500);

    let responseListener: any = null;
    if (Notifications?.addNotificationResponseReceivedListener) {
      try {
        responseListener = Notifications.addNotificationResponseReceivedListener((response: any) => {
          handleNotificationNavigation(response);
        });
      } catch (e) {
        // Ignored in Expo Go
      }
    }

    const socket = io(API_URL, {
      ...socketAuth,
      transports: ['websocket'],
      forceNew: true,
    });

    socket.on('maintenance_updated', (m: any) => applyMaintenance(m));

    socket.on('user_deleted', async (data: { id: string }) => {
      try {
        const userDataStr = await SecureStore.getItemAsync('userData');
        if (userDataStr) {
          const user = JSON.parse(userDataStr);
          if (user.id === data.id || user._id === data.id) {
            await SecureStore.deleteItemAsync('userToken');
            await SecureStore.deleteItemAsync('userData');
            Toast.show({
              type: 'error',
              text1: 'Session Expired',
              text2: 'Your account has been removed by the admin.',
            });
            setTimeout(() => {
              router.replace('/login');
            }, 100);
          }
        }
      } catch (err) {
        console.error('Error handling remote logout:', err);
      }
    });

    let isHandling401 = false;
    const interceptor = axios.interceptors.response.use(
      (response) => response,
      async (error) => {
        if (await isSessionOver(error)) {
          if (isHandling401) {
            return Promise.reject(error);
          }
          isHandling401 = true;
          try {
            await SecureStore.deleteItemAsync('userToken');
            await SecureStore.deleteItemAsync('userData');
          } catch (_) {}
          Toast.show({
            type: 'error',
            text1: 'Session Expired',
            text2: 'Your account was removed or session expired.',
          });
          setTimeout(() => {
            router.replace('/login');
            setTimeout(() => {
              isHandling401 = false;
            }, 2500);
          }, 100);
        }
        return Promise.reject(error);
      }
    );

    return () => {
      clearTimeout(initialNotificationTimer);
      axios.interceptors.response.eject(interceptor);
      socket.disconnect();
      if (responseListener && typeof responseListener.remove === 'function') {
        responseListener.remove();
      }
    };
  }, []);

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <CopilotProvider overlay="svg" animated={true} backdropColor="rgba(0, 0, 0, 0.7)">
          <Stack id={undefined} screenOptions={{ headerShown: false, gestureEnabled: false }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="login" options={{ animation: 'fade', animationDuration: 200 }} />
            <Stack.Screen name="staff" options={{ animation: 'fade', animationDuration: 200 }} />
            <Stack.Screen name="partner" options={{ animation: 'fade', animationDuration: 200 }} />
            <Stack.Screen name="staff-select-area" />
            <Stack.Screen name="task-details" />
            <Stack.Screen name="updates" />
            <Stack.Screen name="staff-settings" />
            <Stack.Screen name="staff-blocked" />
            <Stack.Screen name="staff-edit-profile" />
            <Stack.Screen name="staff-community" />
            <Stack.Screen name="staff-about" />
            <Stack.Screen name="staff-privacy" />
            <Stack.Screen name="staff-support" />
            <Stack.Screen name="staff-raise" />
          </Stack>
        </CopilotProvider>
        <Toast />

        {/* Force Update Modal */}
        <Modal visible={showUpdateModal} transparent={true} animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Update Required</Text>
              <Text style={styles.modalText}>
                A new version of AnytimeHelp Officials is available. Please update your app to the latest version to continue.
              </Text>
              <TouchableOpacity
                style={styles.updateButton}
                onPress={() => {
                  if (playStoreUrl) {
                    Linking.openURL(playStoreUrl).catch((err) => {
                      console.error('Failed to open store URL:', err);
                    });
                  }
                }}
              >
                <Text style={styles.updateButtonText}>Update Now</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Maintenance Mode */}
        <MaintenanceScreen state={maintenance} onRetry={checkVersion} />

        {/* App-styled dialogs */}
        <AppAlertHost />
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    backgroundColor: '#FFF',
    borderRadius: 20,
    padding: 24,
    width: '100%',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#1E293B',
    marginBottom: 12,
  },
  modalText: {
    fontSize: 15,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  updateButton: {
    backgroundColor: '#1D4ED8',
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
  },
  updateButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
