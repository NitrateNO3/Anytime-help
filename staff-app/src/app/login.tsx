import React, { useState, useEffect, useCallback } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, StatusBar, ImageBackground, TouchableWithoutFeedback, Keyboard, Image, FlatList, Dimensions, BackHandler } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { getNextLanguage, getLanguageBadge } from '../utils/localization';

const API_URL = 'https://api.anytimehelp.co.in/api';
const bgImage = require('../../assets/images/electrician-review-response-templates-featured.webp');
const STAFF_ROLE = 'Staff';

const { width } = Dimensions.get('window');

export default function StaffLoginScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();

  const toggleLanguage = async () => {
    const newLang = getNextLanguage(i18n.language);
    await i18n.changeLanguage(newLang);
    await AsyncStorage.setItem('user-language', newLang);
  };

  const [phoneNumber, setPhoneNumber] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [step, setStep] = useState<'PHONE' | 'OTP'>('PHONE');
  const [loading, setLoading] = useState(false);
  const [timer, setTimer] = useState(0);

  const [banners, setBanners] = useState<any[]>([]);
  const flatListRef = React.useRef<FlatList>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loadingBanners, setLoadingBanners] = useState(true);

  // Fetch Staff Banners (falls back to general banners if none)
  useEffect(() => {
    const fetchBanners = async () => {
      try {
        const res = await axios.get(`${API_URL}/staff-banners`);
        if (Array.isArray(res.data) && res.data.length > 0) {
          setBanners(res.data);
        } else {
          const fallback = await axios.get(`${API_URL}/banners?type=staff`);
          setBanners(Array.isArray(fallback.data) ? fallback.data : []);
        }
      } catch (err) {
        try {
          const fallback = await axios.get(`${API_URL}/banners`);
          setBanners(Array.isArray(fallback.data) ? fallback.data : []);
        } catch (fallbackErr) {
          console.error('Error fetching banners', fallbackErr);
        }
      } finally {
        setLoadingBanners(false);
      }
    };
    fetchBanners();
  }, []);

  // Auto-scroll Banners
  useEffect(() => {
    if (banners.length > 1) {
      const interval = setInterval(() => {
        setCurrentIndex((prevIndex) => {
          const nextIndex = prevIndex === banners.length - 1 ? 0 : prevIndex + 1;
          flatListRef.current?.scrollToIndex({ index: nextIndex, animated: true });
          return nextIndex;
        });
      }, 3000);
      return () => clearInterval(interval);
    }
  }, [banners]);

  // Auto-login check whenever screen gains focus
  useFocusEffect(
    useCallback(() => {
      const checkLogin = async () => {
        try {
          const token = await SecureStore.getItemAsync('userToken');
          const userDataStr = await SecureStore.getItemAsync('userData');
          if (token && userDataStr) {
            const user = JSON.parse(userDataStr);
            if (user.role === 'Staff') {
              router.replace('/staff');
            } else if (user.role === 'Partner') {
              router.replace('/partner' as any);
            }
          }
        } catch (e) {
          console.log('No saved session');
        }
      };
      checkLogin();

      const onBackPress = () => {
        if (step === 'OTP') {
          setStep('PHONE');
          return true;
        }
        BackHandler.exitApp();
        return true;
      };
      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [step])
  );

  // OTP Countdown Timer
  useEffect(() => {
    let interval: any = null;
    if (step === 'OTP' && timer > 0) {
      interval = setInterval(() => setTimer((prev) => prev - 1), 1000);
    } else if (interval) {
      clearInterval(interval);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [step, timer]);

  const sendOTP = async () => {
    if (!phoneNumber || phoneNumber.length !== 10) {
      Toast.show({ type: 'error', text1: 'Validation Error', text2: 'Please enter a valid 10-digit phone number' });
      return;
    }

    setLoading(true);
    try {
      const res = await axios.post(`${API_URL}/auth/send-otp`, {
        phone_number: phoneNumber,
        role: STAFF_ROLE,
        partner_login: true,
      });

      setStep('OTP');
      setTimer(Number(res.data?.cooldown) || 0);
      Toast.show({ type: 'success', text1: 'OTP Sent', text2: res.data.msg || 'Please check your messages' });
    } catch (err: any) {
      console.log('Send OTP error:', err?.message);
      if (err.response?.data?.cooldown) setTimer(Number(err.response.data.cooldown));
      Toast.show({ type: 'error', text1: 'Failed to send OTP', text2: err.response?.data?.msg || 'Please check your internet and try again.' });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyLogin = async () => {
    if (!verificationCode || verificationCode.length !== 6) {
      Toast.show({ type: 'error', text1: 'Validation Error', text2: 'Please enter a valid 6-digit OTP' });
      return;
    }

    setLoading(true);
    try {
      const res = await axios.post(`${API_URL}/auth/verify-otp`, {
        phone_number: phoneNumber.trim(),
        otp: verificationCode.trim(),
        role: STAFF_ROLE,
        partner_login: true,
      });

      const { token, user, partner_workspaces } = res.data;

      if (user?.role !== 'Staff' && user?.role !== 'Partner') {
        Toast.show({ type: 'error', text1: 'Access Denied', text2: 'This app is for registered Staff and Business Partners.' });
        return;
      }

      await SecureStore.setItemAsync('userToken', token);
      await SecureStore.setItemAsync('userData', JSON.stringify(user));

      if (user.role === 'Partner') {
        if (Array.isArray(partner_workspaces)) {
          await SecureStore.setItemAsync('partnerWorkspaces', JSON.stringify(partner_workspaces));
        }
        try {
          const { registerForPushNotificationsAsync } = await import('../services/pushNotifications');
          const pushToken = await registerForPushNotificationsAsync();
          if (pushToken) {
            await axios.put(`${API_URL}/partner/push-token`, { token: pushToken }, { headers: { 'x-auth-token': token } });
          }
        } catch (pushErr) {
          console.log('Partner push token setup skipped:', pushErr);
        }
        Toast.show({ type: 'success', text1: 'Welcome', text2: 'Logged in to your business dashboard' });
        router.replace('/partner' as any);
        return;
      }

      // Trigger push notification permission prompt right after login (Staff)
      try {
        const { registerForPushNotificationsAsync, sendPushTokenToBackend } = await import('../services/pushNotifications');
        const pushToken = await registerForPushNotificationsAsync();
        if (pushToken) {
          await sendPushTokenToBackend(pushToken);
        }
      } catch (pushErr) {
        console.error('Push setup error during login:', pushErr);
      }

      Toast.show({ type: 'success', text1: 'Welcome', text2: 'Logged in successfully' });
      // Staff working in several areas first picks which area to open
      if (Array.isArray(user.staff_areas) && user.staff_areas.length > 1) {
        router.replace({ pathname: '/staff-select-area' as any, params: { from: 'login' } });
      } else {
        router.replace('/staff');
      }
    } catch (err: any) {
      console.log('Login error:', err?.message);
      Toast.show({ type: 'error', text1: 'Login Failed', text2: err.response?.data?.msg || 'Please check your internet and try again.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Top Image with Seamless Fade */}
      <View style={styles.imageContainer}>
        {loadingBanners ? (
          <View style={[styles.bgImage, { backgroundColor: '#1E40AF' }]}>
            <LinearGradient
              colors={['rgba(0, 0, 0, 0.5)', 'rgba(30, 64, 175, 0.5)', 'rgba(30, 64, 175, 0.85)', '#1E40AF']}
              style={styles.gradient}
            />
          </View>
        ) : banners.length > 0 ? (
          <FlatList
            ref={flatListRef}
            data={banners}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(item) => item._id}
            renderItem={({ item }) => (
              <View style={{ width, height: '100%' }}>
                <Image source={{ uri: item.url }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={15} />
                <Image source={{ uri: item.url }} style={{ width: '100%', height: '100%', transform: [{ translateY: -30 }] }} resizeMode="contain" />
                <LinearGradient
                  colors={['rgba(0, 0, 0, 0.5)', 'rgba(30, 64, 175, 0.5)', 'rgba(30, 64, 175, 0.85)', '#1E40AF']}
                  style={[StyleSheet.absoluteFill]}
                />
              </View>
            )}
          />
        ) : (
          <ImageBackground source={bgImage} style={styles.bgImage} resizeMode="cover">
            <LinearGradient
              colors={['rgba(0, 0, 0, 0.5)', 'rgba(30, 64, 175, 0.5)', 'rgba(30, 64, 175, 0.85)', '#1E40AF']}
              style={styles.gradient}
            />
          </ImageBackground>
        )}
      </View>

      <SafeAreaView style={styles.safeArea}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.keyboardView}
          >
            <View style={{ flex: 1 }}>
              <View style={styles.langToggleContainer}>
                <TouchableOpacity onPress={toggleLanguage} style={styles.langToggle}>
                  <Ionicons name="language-outline" size={16} color="#FFF" style={{ marginRight: 6 }} />
                  <Text style={styles.langToggleText}>{getLanguageBadge(i18n.language)}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.mainContent}>
                {/* Header / Hero */}
                <View style={styles.heroSection}>
                  <View style={styles.badgeContainer}>
                    <Ionicons name="construct" size={14} color="#D97706" />
                    <Text style={styles.badgeText}>STAFF PORTAL</Text>
                  </View>
                  <View style={styles.iconCircle}>
                    <Image
                      source={require('../../assets/images/logo.png')}
                      style={{ width: 110, height: 110 }}
                      resizeMode="contain"
                    />
                  </View>
                  <Text style={styles.title}>{t('login.welcomeBack') || 'Welcome Back'}</Text>
                  <Text style={styles.subtitle}>{t('staff.portalLoginSub', { defaultValue: 'Login to AnytimeHelp Officials' })}</Text>
                </View>

                {/* Form Card */}
                <View style={styles.formCard}>
                  <View style={styles.staffPillWrap}>
                    <Ionicons name="shield-checkmark" size={16} color="#1D4ED8" />
                    <Text style={styles.staffPillText}>{t('login.staff') || 'Staff'} Login</Text>
                  </View>

                  {step === 'PHONE' ? (
                    <>
                      <View style={styles.inputContainer}>
                        <Ionicons name="call-outline" size={20} color="#555" style={styles.inputIcon} />
                        <Text style={{ fontSize: 16, color: '#333', marginRight: 8 }}>+91</Text>
                        <TextInput
                          style={styles.input}
                          placeholder={t('login.phonePlaceholder') || 'Phone Number'}
                          placeholderTextColor="#777"
                          keyboardType="phone-pad"
                          maxLength={10}
                          value={phoneNumber}
                          onChangeText={setPhoneNumber}
                        />
                      </View>

                      <TouchableOpacity
                        style={[styles.loginBtn, loading && styles.loginBtnDisabled]}
                        onPress={sendOTP}
                        disabled={loading}
                      >
                        <Text style={styles.loginBtnText}>{loading ? t('login.sendingOtp') : t('login.getOtp')}</Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <>
                      <View style={styles.inputContainer}>
                        <Ionicons name="keypad-outline" size={20} color="#555" style={styles.inputIcon} />
                        <TextInput
                          style={styles.input}
                          placeholder={t('login.enterOtp')}
                          placeholderTextColor="#777"
                          keyboardType="number-pad"
                          maxLength={6}
                          value={verificationCode}
                          onChangeText={setVerificationCode}
                        />
                      </View>

                      <TouchableOpacity
                        style={[styles.loginBtn, loading && styles.loginBtnDisabled]}
                        onPress={handleVerifyLogin}
                        disabled={loading}
                      >
                        <Text style={styles.loginBtnText}>{loading ? t('login.verifying') : t('login.verifyLogin')}</Text>
                      </TouchableOpacity>

                      <View style={{ flexDirection: 'row', justifyContent: 'center', marginBottom: 20 }}>
                        {timer > 0 ? (
                          <Text style={{ color: '#555', fontWeight: '500' }}>{t('login.resendOtpIn').replace('{{timer}}', timer.toString())}</Text>
                        ) : (
                          <TouchableOpacity onPress={sendOTP} disabled={loading}>
                            <Text style={{ color: '#1D4ED8', fontWeight: '700' }}>{t('login.resendOtp')}</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      <TouchableOpacity onPress={() => setStep('PHONE')} style={{ alignItems: 'center', marginBottom: 20 }}>
                        <Text style={{ color: '#1D4ED8', fontWeight: '600' }}>{t('login.changePhone')}</Text>
                      </TouchableOpacity>
                    </>
                  )}

                  <View style={styles.footer}>
                    <Ionicons name="information-circle-outline" size={16} color="#475569" style={{ marginRight: 6 }} />
                    <Text style={styles.footerText}>
                      {t('staff.loginHelper', { defaultValue: 'Staff accounts are managed by your RWA Admin.' })}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </KeyboardAvoidingView>
        </TouchableWithoutFeedback>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1E40AF',
  },
  imageContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '55%',
  },
  bgImage: {
    width: '100%',
    height: '100%',
  },
  gradient: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingTop: 140,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
  },
  langToggleContainer: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 65 : (StatusBar.currentHeight ? StatusBar.currentHeight + 15 : 45),
    right: 20,
    zIndex: 10,
  },
  langToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E40AF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#3B82F6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  langToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFF',
  },
  heroSection: {
    alignItems: 'center',
    marginBottom: 30,
    marginTop: 20,
  },
  badgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  badgeText: {
    color: '#D97706',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginLeft: 6,
  },
  iconCircle: {
    width: 120,
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 20,
    backgroundColor: 'transparent',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#EFF6FF',
    fontWeight: '500',
  },
  formCard: {
    backgroundColor: '#DBEAFE',
    borderRadius: 30,
    padding: 24,
    paddingTop: 28,
    flex: 1,
    minHeight: 360,
    marginBottom: 20,
  },
  staffPillWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginBottom: 20,
  },
  staffPillText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FBF9',
    borderRadius: 30,
    marginBottom: 16,
    paddingHorizontal: 20,
    height: 60,
  },
  inputIcon: {
    marginRight: 12,
  },
  input: {
    flex: 1,
    height: '100%',
    fontSize: 16,
    color: '#333',
    paddingVertical: 0,
  },
  loginBtn: {
    backgroundColor: '#1D4ED8',
    borderRadius: 30,
    height: 60,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 24,
  },
  loginBtnDisabled: {
    opacity: 0.7,
  },
  loginBtnText: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 'auto',
    paddingBottom: 12,
    paddingHorizontal: 8,
  },
  footerText: {
    color: '#475569',
    fontSize: 13.5,
    fontWeight: '500',
    textAlign: 'center',
  },
});
