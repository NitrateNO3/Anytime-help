import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import Toast from 'react-native-toast-message';

const CONFIG_URL = 'https://api.anytimehelp.co.in/api/config';

// Used until /api/config answers (or if it can't be reached)
const DEFAULT_URL = Platform.OS === 'ios'
  ? 'https://apps.apple.com/in/app/anytimehelp-officials/id6851134059'
  : 'https://play.google.com/store/apps/details?id=com.quenchmark.anytimestaff';

// Tells staff still using the main app to move to the separate AnytimeHelp Officials app
export default function StaffAppMovedCard() {
  const [storeUrl, setStoreUrl] = useState(DEFAULT_URL);

  useEffect(() => {
    let active = true;
    axios.get(CONFIG_URL)
      .then((res) => {
        const url = Platform.OS === 'ios' ? res.data?.staff_app_store_url : res.data?.staff_play_store_url;
        if (active && url) setStoreUrl(url);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const openStore = async () => {
    try {
      await Linking.openURL(storeUrl);
    } catch {
      Toast.show({
        type: 'error',
        text1: 'Could not open the store',
        text2: 'Please search for "AnytimeHelp Officials" in your app store.',
      });
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Ionicons name="information-circle" size={22} color="#2F6FED" />
        <Text style={styles.title}>Staff app has moved</Text>
      </View>
      <Text style={styles.body}>
        Please download the new &quot;AnytimeHelp Officials&quot; app and log in with this same mobile number. Your account and data are safe.
      </Text>
      <TouchableOpacity style={styles.button} activeOpacity={0.85} onPress={openStore} accessibilityRole="button">
        <Ionicons name="download-outline" size={18} color="#FFFFFF" />
        <Text style={styles.buttonText}>Download New App</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14, gap: 10, marginBottom: 16, borderWidth: 1, borderColor: '#BFD3FF' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 16, fontWeight: '700', color: '#0B1020' },
  body: { fontSize: 14, lineHeight: 20, color: '#475069' },
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#2F6FED', borderRadius: 12, paddingVertical: 12,
  },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
});
