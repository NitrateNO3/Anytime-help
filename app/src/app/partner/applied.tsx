import React, { useCallback, useEffect } from 'react';
import { BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming, ZoomIn } from 'react-native-reanimated';
import PartnerIcon from '../../components/partner/PartnerIcon';
import Receipt from '../../components/partner/Receipt';
import { firstName, inr, usePartner } from '../../components/partner/store';
import { ActionBar, Button, C, EmptyCard, GREEN_GRADIENT, SubHeader, useGutter } from '../../components/partner/ui';

export default function PartnerApplied() {
  const router = useRouter();
  const gutter = useGutter();
  const { applied: record, setCode, setTab } = usePartner();

  const ring = useSharedValue(0);
  useEffect(() => {
    ring.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.ease) }), -1);
  }, [ring]);
  const ringStyle = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - ring.value), transform: [{ scale: 0.8 + ring.value * 1.1 }] }));

  // The discount is recorded, so back never returns to the bill or the used code
  const close = useCallback(() => { setCode(''); router.dismissTo('/partner' as any); }, [router, setCode]);
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, [close]));

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="dark" />
      <SubHeader title="Discount applied" meta={record ? `Recorded · ${record.when.replace('Today, ', '')}` : ''} onBack={close} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 24, gap: 14 }}>
        {record ? (
          <>
            <View style={{ alignItems: 'center', gap: 10, paddingTop: 48, paddingBottom: 6 }}>
              <View style={{ width: 96, height: 96 }}>
                <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 48, backgroundColor: '#22C55E' }, ringStyle]} />
                <Animated.View entering={ZoomIn.springify().damping(14)}>
                  <LinearGradient colors={GREEN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.tick}>
                    <PartnerIcon name="check" size={46} color={C.white} width={3} />
                  </LinearGradient>
                </Animated.View>
              </View>
              <Text style={{ fontSize: 24, fontWeight: '800', letterSpacing: -0.2, color: C.ink, marginTop: 8 }}>Discount applied</Text>
              <Text style={{ fontSize: 14, color: C.slate }}>{record.name} saved <Text style={{ fontWeight: '700', color: C.green }}>{inr(record.saved)}</Text></Text>
            </View>
            <Receipt record={record} note={`Recorded in Customers. ${firstName(record.name)} sees it in the AnytimeHelp app, and the code can’t be used again.`} />
          </>
        ) : <EmptyCard text="This record was not found." />}
      </ScrollView>
      <ActionBar>
        <Button label="Done" kind="outline" width={110} onPress={() => { setTab('home'); close(); }} />
        <Button label="Verify next customer" onPress={() => { setCode(''); router.dismissTo('/partner/verify' as any); }} />
      </ActionBar>
    </View>
  );
}

const s = StyleSheet.create({
  tick: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', boxShadow: '0 14px 30px rgba(14,163,113,0.4)' },
});
