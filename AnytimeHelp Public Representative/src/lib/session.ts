// Login session kept on the phone (SecureStore). Separate keys from the main
// app, so both apps can be installed on one phone.
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'repToken';
const PROFILE_KEY = 'repProfile';

export type RepProfile = {
  _id: string;
  name: string;
  designation: string;
  ward: string;
  bio: string;
  photo: string;
  has_own_photo?: boolean;
  cover_photo?: string;
  verified: boolean;
  areas: string[];
  followers_count: number;
  organisation?: string;
  rwas?: string[];
  office_hours?: string;
  residents?: number;
  office_team?: TeamMember[];
  // Who is signed in: the official, or someone on their office team
  role?: 'owner' | 'assistant' | 'office';
  signed_in_as?: string;
};

export type TeamMember = { _id: string; name: string; access: 'assistant' | 'office'; phone?: string };

// Office staff with 'office' access can only view complaints
export const canAct = (p?: RepProfile | null) => !p?.role || p.role === 'owner' || p.role === 'assistant';

let cachedToken: string | null | undefined;

export const getToken = async () => {
  if (cachedToken === undefined) cachedToken = await SecureStore.getItemAsync(TOKEN_KEY);
  return cachedToken;
};

export const saveSession = async (token: string, profile: RepProfile) => {
  cachedToken = token;
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await SecureStore.setItemAsync(PROFILE_KEY, JSON.stringify(profile));
};

export const getSavedProfile = async (): Promise<RepProfile | null> => {
  try {
    const raw = await SecureStore.getItemAsync(PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const saveProfile = (profile: RepProfile) => SecureStore.setItemAsync(PROFILE_KEY, JSON.stringify(profile));

export const clearSession = async () => {
  cachedToken = null;
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(PROFILE_KEY);
};
