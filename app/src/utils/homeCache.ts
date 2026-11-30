import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

// Last Home screen data, kept on the phone so the next app launch shows it at
// once instead of empty numbers / "No updates" that then jump to the real
// data. Fresh data from the server replaces it a moment later.
// Stored per signed-in user, so a different account on the same phone never
// sees someone else's area.

export type HomeSnapshot = {
  stats?: { pending: number; inProgress: number; resolved: number };
  banners?: any[];
  bottomBanners?: any[];
  latestAnnouncement?: any;
};

const keyFor = async (portal: string) => {
  try {
    const raw = await SecureStore.getItemAsync('userData');
    const user = raw ? JSON.parse(raw) : null;
    const id = user?._id || user?.id;
    return id ? `homeCache:${portal}:${id}` : null;
  } catch {
    return null;
  }
};

export async function loadHomeSnapshot(portal: string): Promise<HomeSnapshot | null> {
  const key = await keyFor(portal);
  if (!key) return null;
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveHomeSnapshot(portal: string, snap: HomeSnapshot) {
  const key = await keyFor(portal);
  if (!key) return;
  try {
    await AsyncStorage.setItem(key, JSON.stringify(snap));
  } catch {}
}
