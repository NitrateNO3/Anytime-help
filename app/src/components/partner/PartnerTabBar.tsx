// Floating bottom bar with the raised green Verify button in the middle
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import PartnerIcon, { PartnerIconName } from './PartnerIcon';
import { useTabBarBottom } from '../GlassTabBar';
import { PartnerTab, usePartner } from './store';
import { C, GREEN_GRADIENT, useGutter } from './ui';

const TABS: Record<PartnerTab, { label: string; icon: PartnerIconName }> = {
  home: { label: 'Home', icon: 'home' },
  bookings: { label: 'Bookings', icon: 'calendar' },
  customers: { label: 'Customers', icon: 'users' },
  profile: { label: 'Profile', icon: 'user' },
};
// Shops take no bookings, and some hospital staff only verify codes
const WITH_BOOKINGS: (PartnerTab | 'verify')[] = ['home', 'bookings', 'verify', 'customers', 'profile'];
const NO_BOOKINGS: (PartnerTab | 'verify')[] = ['home', 'customers', 'verify', 'profile'];

export default function PartnerTabBar({ onVerify }: { onVerify: () => void }) {
  const bottom = useTabBarBottom();
  const gutter = useGutter();
  const { canBook, tab, setTab, stats } = usePartner();
  const requests = stats?.bookings.requested || 0;

  return (
    <View style={[s.bar, { bottom, left: gutter, right: gutter }]}>
      {(canBook ? WITH_BOOKINGS : NO_BOOKINGS).map((key) => {
        if (key === 'verify') {
          return (
            <TouchableOpacity key={key} accessibilityRole="button" accessibilityLabel="Verify code" activeOpacity={0.85} onPress={onVerify} style={s.verify}>
              <LinearGradient colors={GREEN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.verifyCircle}>
                <PartnerIcon name="ticket" size={26} color={C.white} />
              </LinearGradient>
              <Text style={{ fontSize: 11, fontWeight: '800', color: C.green, marginTop: 8 }}>Verify</Text>
            </TouchableOpacity>
          );
        }
        const on = key === tab;
        const color = on ? C.blue : C.muted;
        const badge = key === 'bookings' ? requests : 0;
        return (
          <TouchableOpacity
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={badge ? `${TABS[key].label}, ${badge} new` : TABS[key].label}
            onPress={() => setTab(key)}
            style={s.tab}
          >
            <View style={[s.iconPill, on && { backgroundColor: C.blueTint }]}>
              <PartnerIcon name={TABS[key].icon} size={22} color={color} width={1.9} />
              {badge > 0 && <View style={s.badge}><Text style={{ fontSize: 10, fontWeight: '800', color: C.white, includeFontPadding: false }}>{badge}</Text></View>}
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontSize: 11, fontWeight: on ? '800' : '600', color }}>{TABS[key].label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bar: { position: 'absolute', left: 16, right: 16, zIndex: 20, height: 68, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, borderRadius: 26, borderWidth: 1, borderColor: '#E6E9F0', backgroundColor: C.white, boxShadow: '0 12px 32px rgba(11,16,32,0.12)' },
  tab: { flex: 1, height: 58, alignItems: 'center', justifyContent: 'center', gap: 3 },
  iconPill: { width: 48, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -2, right: 2, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, borderWidth: 2, borderColor: C.white, backgroundColor: '#E5484D', alignItems: 'center', justifyContent: 'center' },
  // Taller than the bar, so the raised part of the circle takes touches on Android too
  verify: { flex: 1, height: 90, marginTop: -23, alignItems: 'center' },
  verifyCircle: { width: 58, height: 58, borderRadius: 29, borderWidth: 4, borderColor: C.bg, alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 22px rgba(14,163,113,0.4)' },
});
