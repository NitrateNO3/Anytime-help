import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PartnerIconName } from '../../components/partner/PartnerIcon';
import { savedUser } from '../../components/partner/Blocked';
import { usePartner } from '../../components/partner/store';
import { C, HERO_GRADIENT, IconTile, Logo, Pill, useGutter } from '../../components/partner/ui';

type Row = { id: string; title: string; sub: string; icon: PartnerIconName; bg: string; tag: string; tagBg: string; tagFg: string };

export default function ChooseWorkspace() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const gutter = useGutter(22);
  const { workspaces, openWorkspace } = usePartner();
  // Society staff who also work for a partner
  const [staff, setStaff] = useState<any>(null);
  useEffect(() => { savedUser().then((u) => { if (u?.role === 'Staff') setStaff(u); }); }, []);
  const manyAreas = staff?.staff_areas?.length > 1;

  const rows: Row[] = [
    ...(staff ? [{ id: 'staff', title: 'Society staff', sub: manyAreas ? `${staff.staff_areas.length} areas` : staff.area_name || staff.name || '', icon: 'wrench' as const, bg: C.blue, tag: 'STAFF', tagBg: C.blueTint, tagFg: C.blueDark }] : []),
    ...workspaces.map((w) => ({
      id: w.id, title: w.name, sub: [w.me.title, w.branch].filter(Boolean).join(' · '), icon: w.icon, bg: w.iconBg, tag: 'PARTNER',
      ...(w.type === 'hospital' ? { tagBg: '#E6F6F7', tagFg: '#0B6E78' } : { tagBg: C.greenSoft, tagFg: C.green }),
    })),
  ];

  const open = (id: string) => {
    if (id === 'staff') {
      // The existing staff home; staff of several areas pick one first
      router.replace((manyAreas ? { pathname: '/staff-select-area', params: { from: 'login' } } : '/staff') as any);
      return;
    }
    openWorkspace(id);
    router.dismissTo('/partner' as any);
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.white }}>
      <StatusBar style="light" />
      <ScrollView bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
        <LinearGradient colors={HERO_GRADIENT} locations={[0, 0.55, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={[s.hero, { paddingTop: insets.top + 24 }]}>
          <View style={[s.ring, { width: 320, height: 320, top: -120, right: -120 }]} />
          <View style={[s.ring, { width: 220, height: 220, bottom: -90, left: -70 }]} />
          <Logo size={92} radius={28} />
          <Text style={{ fontSize: 24, fontWeight: '800', color: C.white, marginTop: 6 }}>AnytimeHelp</Text>
          <Text style={s.officials}>OFFICIALS</Text>
          <Text style={{ fontSize: 13, color: '#DCE6FF', marginTop: 2 }}>For society staff, partner hospitals and shops</Text>
        </LinearGradient>

        <View style={[s.panel, { paddingBottom: insets.bottom + 24, paddingHorizontal: gutter }]}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Choose a workspace</Text>
          <Text style={{ fontSize: 14, lineHeight: 21, color: C.muted, marginTop: -8 }}>This number is linked to these workspaces.</Text>
          <View style={{ gap: 10 }}>
            {rows.map((w) => (
              <TouchableOpacity key={w.id} accessibilityRole="button" activeOpacity={0.8} onPress={() => open(w.id)} style={s.workspace}>
                <IconTile icon={w.icon} size={46} radius={14} bg={w.bg} iconSize={22} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: C.ink }}>{w.title}</Text>
                  <Text style={{ fontSize: 12.5, color: C.muted }}>{w.sub}</Text>
                </View>
                <Pill label={w.tag} bg={w.tagBg} fg={w.tagFg} />
              </TouchableOpacity>
            ))}
          </View>
          <Text style={{ fontSize: 12, lineHeight: 18, color: C.muted }}>Most people have one workspace, and the app opens it straight away. You can switch any time from Settings.</Text>
          <View style={{ flex: 1 }} />
          <Text style={{ fontSize: 12, color: C.faint, textAlign: 'center' }}>
            Want to partner with AnytimeHelp? <Text style={{ fontWeight: '700', color: C.blue }}>Contact us</Text>
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingBottom: 56, overflow: 'hidden' },
  ring: { position: 'absolute', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  officials: { fontSize: 11, fontWeight: '800', letterSpacing: 2.4, color: C.white, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', borderRadius: 13, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 5 },
  panel: { flex: 1, marginTop: -24, gap: 14, paddingTop: 26, paddingHorizontal: 22, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: C.white },
  workspace: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1.5, borderColor: '#E3E7EF', backgroundColor: C.white },
});
