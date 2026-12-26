import React, { useCallback, useState } from 'react';
import { AppState, BackHandler, RefreshControl, ScrollView, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import HomeTab from '../../components/partner/HomeTab';
import BookingsTab from '../../components/partner/BookingsTab';
import CustomersTab from '../../components/partner/CustomersTab';
import ProfileTab from '../../components/partner/ProfileTab';
import PartnerTabBar from '../../components/partner/PartnerTabBar';
import BookingSheet from '../../components/partner/BookingSheet';
import TeamSheet from '../../components/partner/TeamSheet';
import { usePartnerLogout } from '../../components/partner/Blocked';
import { useTabBarBottom } from '../../components/GlassTabBar';
import type { Booking, TeamMember } from '../../components/partner/api';
import { usePartner } from '../../components/partner/store';
import { C } from '../../components/partner/ui';

export default function PartnerHome() {
  const router = useRouter();
  const barBottom = useTabBarBottom();
  const { biz, tab, setTab, setCode, refresh } = usePartner();
  const logout = usePartnerLogout();
  const [declining, setDeclining] = useState<Booking | null>(null);
  const [team, setTeam] = useState<{ member: TeamMember | null } | null>(null); // member null = add someone
  const [refreshing, setRefreshing] = useState(false);

  // Up to date on opening, on coming back to the app, and every minute while open
  useFocusEffect(useCallback(() => {
    refresh(true);
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh(true); }, 60 * 1000);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(true); });
    return () => { clearInterval(timer); sub.remove(); };
    // biz.id: load again after switching workspace
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, biz.id]));
  const pull = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  // Android back: any other tab goes to Home first
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'home') return false;
      setTab('home');
      return true;
    });
    return () => sub.remove();
  }, [tab, setTab]));

  const openVerify = () => { setCode(''); router.push('/partner/verify' as any); };
  const openBooking = (id: string) => router.push({ pathname: '/partner/booking' as any, params: { id } });
  const openRecord = (id: string) => router.push({ pathname: '/partner/record' as any, params: { id } });
  const closeDecline = useCallback(() => setDeclining(null), []);
  const closeTeam = useCallback(() => setTeam(null), []);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style={tab === 'home' ? 'light' : 'dark'} />
      {/* The key makes every tab and workspace start at the top */}
      <ScrollView key={`${biz.id}-${tab}`} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={C.blue} colors={[C.blue]} />} contentContainerStyle={{ paddingBottom: barBottom + 96 }}>
        {tab === 'home' && <HomeTab onVerify={openVerify} onOpenBooking={openBooking} onOpenRecord={openRecord} onDecline={setDeclining} />}
        {tab === 'bookings' && <BookingsTab onOpenBooking={openBooking} />}
        {tab === 'customers' && <CustomersTab onOpenRecord={openRecord} />}
        {tab === 'profile' && <ProfileTab onSwitchWorkspace={() => router.push('/partner/workspaces' as any)} onAddStaff={() => setTeam({ member: null })} onEditStaff={(member) => setTeam({ member })} onLogout={logout} />}
      </ScrollView>
      <PartnerTabBar onVerify={openVerify} />

      {declining && <BookingSheet kind="decline" booking={declining} onClose={closeDecline} />}
      {team && <TeamSheet member={team.member} onClose={closeTeam} />}
    </View>
  );
}
