import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import PartnerIcon from '../../components/partner/PartnerIcon';
import { usePartner } from '../../components/partner/store';
import { C, GREEN_GRADIENT, SubHeader, useGutter } from '../../components/partner/ui';

const KEY_ROWS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['clear', '0', 'delete']];

export default function PartnerVerify() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const gutter = useGutter(20);
  // Short phones: tighter layout, so the keypad and button fit without scrolling
  const { height } = useWindowDimensions();
  const short = height < 720;
  const { biz, isHospital, code, setCode, verifyCode, showError } = usePartner();
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);

  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const press = (key: string) => {
    if (busy) return;
    setWrong('');
    if (key === 'clear') setCode('');
    else if (key === 'delete') setCode(code.slice(0, -1));
    else if (code.length < 6) setCode(code + key);
  };

  const verify = async () => {
    if (code.length < 6) { showError({ message: 'Enter all 6 digits' }); return; }
    setBusy(true);
    const error = await verifyCode();
    setBusy(false);
    if (!error) { router.push('/partner/customer' as any); return; }
    setWrong(error.message);
    shake.value = withSequence(...[-6, 6, -6, 6, 0].map((x) => withTiming(x, { duration: 80 })));
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="dark" />
      <SubHeader title="Verify code" meta={biz.name} onBack={() => router.back()} />
      <ScrollView bounces={false} contentContainerStyle={{ flexGrow: 1, gap: short ? 10 : 14, paddingHorizontal: gutter, paddingTop: short ? 2 : 14, paddingBottom: Math.max(insets.bottom, 12) + 12 }}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          {!short && (
            <LinearGradient colors={GREEN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.icon}>
              <PartnerIcon name="ticket" size={30} color={C.white} />
            </LinearGradient>
          )}
          <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Enter customer’s code</Text>
          <Text style={{ maxWidth: 290, fontSize: 13, lineHeight: 20, color: C.muted, textAlign: 'center' }}>
            {isHospital
              ? 'Ask the patient to open their booking or offer in the AnytimeHelp app and read out the 6-digit code.'
              : 'Ask the customer to tap Get code on your offer in the AnytimeHelp app and read out the 6-digit code.'}
          </Text>
        </View>

        <Animated.View accessible accessibilityLabel={`Code: ${code.split('').join(' ') || 'empty'}`} style={[{ flexDirection: 'row', justifyContent: 'center', gap: 8 }, shakeStyle]}>
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const digit = code[i];
            const borderColor = wrong ? '#E5484D' : i === code.length ? C.blue : digit ? '#B9C9F5' : C.border;
            return (
              <View key={i} style={[s.box, short && { height: 50 }, { borderColor, backgroundColor: digit ? '#F8FAFF' : C.white }]}>
                <Text style={{ fontSize: 26, fontWeight: '800', color: C.ink }}>{digit || ''}</Text>
              </View>
            );
          })}
        </Animated.View>

        {wrong ? (
          <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <PartnerIcon name="alert" size={15} color="#C2311E" width={2.2} />
            <Text style={{ flexShrink: 1, fontSize: 13, fontWeight: '700', color: '#C2311E' }}>{wrong}</Text>
          </View>
        ) : (
          <Text style={{ fontSize: 12, color: C.faint, textAlign: 'center' }}>
            Each code works for 10 minutes
          </Text>
        )}

        <View style={{ flex: 1 }} />

        <View style={{ gap: short ? 8 : 10 }}>
          {KEY_ROWS.map((row) => (
            <View key={row[0]} style={{ flexDirection: 'row', gap: 10 }}>
              {row.map((key) => {
                const isDigit = key.length === 1;
                return (
                  <TouchableOpacity
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={isDigit ? key : key === 'clear' ? 'Clear' : 'Delete'}
                    activeOpacity={0.6}
                    onPress={() => press(key)}
                    style={[s.key, short && { height: 46 }, !isDigit && { backgroundColor: '#EEF1F6' }]}
                  >
                    {isDigit && <Text style={{ fontSize: 22, fontWeight: '700', color: C.ink }}>{key}</Text>}
                    {key === 'clear' && <Text style={{ fontSize: 14, fontWeight: '800', color: C.muted }}>Clear</Text>}
                    {key === 'delete' && <PartnerIcon name="backspace" size={24} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>

        <TouchableOpacity accessibilityRole="button" activeOpacity={0.85} disabled={busy} onPress={verify} style={[s.verifyBtn, short && { height: 50 }, { backgroundColor: code.length === 6 ? C.blue : '#C9D3E6' }]}>
          {busy ? <ActivityIndicator color={C.white} /> : <Text style={{ fontSize: 16, fontWeight: '800', color: C.white }}>Verify code</Text>}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  icon: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 22px rgba(14,163,113,0.32)' },
  box: { flex: 1, maxWidth: 48, height: 58, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  key: { flex: 1, height: 58, borderRadius: 16, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  verifyBtn: { height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
