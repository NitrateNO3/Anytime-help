import React, { useEffect, useState, useRef } from 'react';
import { View, Image, StyleSheet, TouchableOpacity, Text, SafeAreaView, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';

export default function Index() {
  const router = useRouter();
  const [destination, setDestination] = useState<string | null>(null);
  const navigatedRef = useRef(false);

  useEffect(() => {
    checkToken();
  }, []);

  const checkToken = async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const userData = await SecureStore.getItemAsync('userData');

      let target = '/login';
      if (token && userData) {
        const user = JSON.parse(userData);
        if (user.role === 'Resident') {
          target = '/resident';
        } else if (user.role === 'Staff') {
          target = '/staff';
        } else if (user.role === 'Member') {
          target = '/member';
        } else if (user.role === 'Partner') {
          target = '/partner';
        } else {
          target = '/login';
        }
      }

      // Logged in: go straight to Home. This welcome screen (with its Get Started
      // button) is only for people who still have to sign in; showing it for a
      // moment to a logged-in user looked like a glitch on every app launch.
      if (target !== '/login') {
        navigatedRef.current = true;
        router.replace(target as any);
        return;
      }
      setDestination(target);
    } catch (e) {
      setDestination('/login');
    }
  };

  const handleGetStarted = () => {
    if (navigatedRef.current) return;
    navigatedRef.current = true;
    router.replace((destination || '/login') as any);
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <Image
        source={require('../../assets/images/Splash.png')}
        style={styles.splashImage}
        resizeMode="cover"
      />

      <SafeAreaView style={styles.overlaySafeArea}>
        <View style={styles.spacer} />
        {/* Shown only once we know the user has to sign in */}
        {destination && (
          <TouchableOpacity
            style={styles.getStartedBtn}
            activeOpacity={0.85}
            onPress={handleGetStarted}
          >
            <Text style={styles.getStartedBtnText}>Get Started</Text>
          </TouchableOpacity>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#EEF7FF',
  },
  splashImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
    top: 0,
    left: 0,
  },
  overlaySafeArea: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: Platform.OS === 'ios' ? 14 : 24,
  },
  spacer: {
    flex: 1,
  },
  getStartedBtn: {
    width: '92%',
    maxWidth: 360,
    height: 52,
    backgroundColor: '#1B40B6',
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#1B40B6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  getStartedBtnText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
