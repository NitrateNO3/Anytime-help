// Login: mobile number -> OTP, same flow as the main AnytimeHelp app.
// There is no sign-up: the Super Admin adds representatives and turns on
// their app access (admin panel > Officials).
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable,
  StyleSheet, Text, TextInput, TouchableWithoutFeedback, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { api, friendlyError } from '../lib/api';
import { saveSession } from '../lib/session';
import { useAppAlert } from '../components/AppAlert';
import { C } from '../lib/theme';

export default function LoginScreen() {
  const router = useRouter();
  const { toast } = useAppAlert();
  const [step, setStep] = useState<'PHONE' | 'OTP'>('PHONE');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [timer, setTimer] = useState(0);

  // Resend countdown
  useEffect(() => {
    if (timer <= 0) return;
    const id = setInterval(() => setTimer(t => Math.max(0, t - 1)), 1000);
    return () => clearInterval(id);
  }, [timer]);

  // Android back on the OTP step goes back to the number
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'OTP') { setStep('PHONE'); setOtp(''); return true; }
      return false;
    });
    return () => sub.remove();
  }, [step]);

  const sendOtp = async () => {
    const digits = phone.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(digits)) {
      toast('Please enter a valid 10-digit mobile number.', 'error');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/send-otp', { phone_number: digits });
      setStep('OTP');
      setOtp('');
      setTimer(Number(res.data?.cooldown) || 30);
      toast(res.data?.msg || 'OTP sent to your mobile number');
    } catch (err: any) {
      if (err?.response?.data?.cooldown) setTimer(Number(err.response.data.cooldown));
      toast(friendlyError(err, 'Could not send the OTP. Please try again.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const verify = async () => {
    if (!/^\d{6}$/.test(otp)) {
      toast('Please enter the 6-digit OTP.', 'error');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/verify-otp', { phone_number: phone.replace(/\D/g, ''), otp });
      await saveSession(res.data.token, res.data.official);
      router.replace('/(tabs)');
    } catch (err: any) {
      toast(friendlyError(err, 'Could not verify the OTP. Please try again.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={[C.teal2, C.teal, '#0B4A43']} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.inner}>
            <View style={styles.hero}>
              <View style={styles.badge}>
                <Ionicons name="shield-checkmark" size={14} color={C.orange2} />
                <Text style={styles.badgeText}>PUBLIC REPRESENTATIVES</Text>
              </View>
              <Image source={require('../../assets/images/logo.png')} style={styles.logo} resizeMode="contain" />
              <Text style={styles.title}>Welcome Back</Text>
              <Text style={styles.subtitle}>Login to AnytimeHelp Public Representative</Text>
            </View>

            <View style={styles.card}>
              {step === 'PHONE' ? (
                <>
                  <Text style={styles.label}>Mobile number</Text>
                  <View style={styles.inputRow}>
                    <Ionicons name="call-outline" size={20} color={C.muted} />
                    <Text style={styles.prefix}>+91</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="Registered mobile number"
                      placeholderTextColor={C.faint}
                      keyboardType="phone-pad"
                      maxLength={10}
                      value={phone}
                      onChangeText={t => setPhone(t.replace(/\D/g, ''))}
                      returnKeyType="done"
                      onSubmitEditing={sendOtp}
                    />
                  </View>
                  <Pressable style={[styles.button, loading && { opacity: 0.7 }]} onPress={sendOtp} disabled={loading}>
                    {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.buttonText}>Get OTP</Text>}
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.label}>Enter the OTP sent to +91 {phone}</Text>
                  <View style={styles.inputRow}>
                    <Ionicons name="keypad-outline" size={20} color={C.muted} />
                    <TextInput
                      style={[styles.input, { letterSpacing: 4 }]}
                      placeholder="6-digit OTP"
                      placeholderTextColor={C.faint}
                      keyboardType="number-pad"
                      maxLength={6}
                      value={otp}
                      onChangeText={t => setOtp(t.replace(/\D/g, ''))}
                      autoFocus
                      textContentType="oneTimeCode"
                      autoComplete="sms-otp"
                      returnKeyType="done"
                      onSubmitEditing={verify}
                    />
                  </View>
                  <Pressable style={[styles.button, loading && { opacity: 0.7 }]} onPress={verify} disabled={loading}>
                    {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.buttonText}>Verify & Login</Text>}
                  </Pressable>
                  <View style={styles.linksRow}>
                    {timer > 0 ? (
                      <Text style={styles.muted}>Resend OTP in {timer}s</Text>
                    ) : (
                      <Pressable onPress={sendOtp} disabled={loading} hitSlop={8}>
                        <Text style={styles.link}>Resend OTP</Text>
                      </Pressable>
                    )}
                    <Pressable onPress={() => { setStep('PHONE'); setOtp(''); }} hitSlop={8}>
                      <Text style={styles.link}>Change number</Text>
                    </Pressable>
                  </View>
                </>
              )}

              <View style={styles.note}>
                <Ionicons name="information-circle-outline" size={16} color={C.muted} />
                <Text style={styles.noteText}>
                  Only representatives added by the AnytimeHelp admin can sign in. To get access, please contact the admin.
                </Text>
              </View>
            </View>
          </KeyboardAvoidingView>
        </TouchableWithoutFeedback>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.teal },
  inner: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 16, paddingBottom: 20 },
  hero: { alignItems: 'center', marginBottom: 26 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFF4E8',
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#FBD3A9',
  },
  badgeText: { color: C.orange2, fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  logo: { width: 120, height: 120, marginTop: 14, marginBottom: 14 },
  title: { fontSize: 28, fontWeight: '800', color: '#FFFFFF' },
  subtitle: { fontSize: 15, color: '#D7EEEA', marginTop: 6, fontWeight: '500' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 22, paddingTop: 26 },
  label: { fontSize: 14, fontWeight: '700', color: C.ink2, marginBottom: 10 },
  inputRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, height: 58, borderRadius: 30,
    backgroundColor: '#F4F7F7', borderWidth: 1, borderColor: C.line, paddingHorizontal: 18,
  },
  prefix: { fontSize: 16, color: C.ink, fontWeight: '600' },
  input: { flex: 1, height: '100%', fontSize: 16, color: C.ink, paddingVertical: 0 },
  button: {
    height: 58, borderRadius: 30, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', marginTop: 16,
  },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  linksRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, paddingHorizontal: 6 },
  link: { color: C.teal, fontWeight: '700', fontSize: 14.5 },
  muted: { color: C.muted, fontWeight: '500', fontSize: 14.5 },
  note: { flexDirection: 'row', gap: 8, marginTop: 22, backgroundColor: '#F6F8F8', borderRadius: 12, padding: 12 },
  noteText: { flex: 1, fontSize: 12.5, color: C.muted, lineHeight: 18 },
});
