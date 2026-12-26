import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PartnerIcon, { PartnerIconName } from './PartnerIcon';
import { ACCESS, Access, ApiError, TeamMember, partnerApi, toTeamMember } from './api';
import { usePartner } from './store';
import { Avatar, C, IconTile, ListState, Pill, useGutter } from './ui';

const ROLE_COLORS: Record<Access, { bg: string; fg: string }> = {
  admin: { bg: '#EEE8FF', fg: '#5B3FD1' },
  bookings: { bg: C.blueTint, fg: C.blueDark },
  verify: { bg: '#F1F3F7', fg: C.slate },
};

export default function ProfileTab({ onSwitchWorkspace, onAddStaff, onEditStaff, onLogout }: {
  onSwitchWorkspace: () => void; onAddStaff: () => void; onEditStaff: (m: TeamMember) => void; onLogout: () => void;
}) {
  const insets = useSafeAreaInsets();
  const gutter = useGutter();
  const { biz, version, showToast } = usePartner();
  const canManage = biz.me.access === 'admin';
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stale = false;
    partnerApi('get', `/${biz.id}/team`)
      .then((list) => { if (!stale) { setTeam(list.map(toTeamMember)); setError(''); } })
      .catch((e: ApiError) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [biz.id, version]);

  const settings: { label: string; sub: string; icon: PartnerIconName; onPress?: () => void }[] = [
    { label: 'Switch workspace', sub: 'Society staff, hospital or shop', icon: 'users', onPress: onSwitchWorkspace },
    { label: 'Business hours', sub: biz.hours || 'Not added yet', icon: 'clock', onPress: () => showToast('Business hours are managed by the AnytimeHelp team') },
    { label: 'Notifications', sub: 'Manage in phone settings', icon: 'bell', onPress: () => { Linking.openSettings().catch(() => {}); } },
    { label: 'Language', sub: 'English', icon: 'translate' },
    { label: 'Partner agreement', sub: 'Offer terms with AnytimeHelp', icon: 'file' },
    { label: 'Help & support', sub: 'Call or chat with the AnytimeHelp team', icon: 'help' },
  ];

  return (
    <View style={{ paddingTop: insets.top + 12, paddingHorizontal: gutter, gap: 16 }}>
      <Text style={{ fontSize: 26, fontWeight: '800', letterSpacing: -0.5, color: C.ink }}>Profile</Text>

      <View style={s.business}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile icon={biz.icon} size={54} radius={16} bg={biz.iconBg} iconSize={26} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>{biz.name}</Text>
            <Text style={{ fontSize: 12.5, color: C.muted }}>{biz.branch}</Text>
            <Text style={{ fontSize: 11, fontWeight: '800', color: C.green }}>Partner ID {biz.partnerId}</Text>
          </View>
        </View>
        <View style={s.signedIn}>
          <Avatar init={biz.me.init} size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: C.ink }}>{biz.me.name}</Text>
            <Text style={{ fontSize: 12, color: C.muted }}>{biz.me.title} · signed in on this phone</Text>
          </View>
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={s.groupTitle}>TEAM</Text>
        <View style={s.group}>
          {!team && <ListState loading={!error} error={error} empty={false} />}
          {team?.map((m, i) => (
            <TouchableOpacity
              key={m.id}
              accessibilityRole={canManage ? 'button' : undefined}
              disabled={!canManage || m.isMe}
              onPress={() => onEditStaff(m)}
              style={[s.row, { paddingVertical: 12 }, i === team.length - 1 && !canManage && s.lastRow]}
            >
              <Avatar init={m.init} size={36} bg="#F1F3F7" fg={C.slate} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: C.ink }}>{m.name}{m.isMe ? ' (you)' : ''}</Text>
                <Text style={{ fontSize: 11.5, color: C.muted }}>{ACCESS[m.access].can}</Text>
              </View>
              <Pill label={m.title} {...ROLE_COLORS[m.access]} />
            </TouchableOpacity>
          ))}
          {canManage && (
            <TouchableOpacity accessibilityRole="button" onPress={onAddStaff} style={s.addStaff}>
              <PartnerIcon name="plus" size={16} color={C.blue} width={2.4} />
              <Text style={{ fontSize: 14, fontWeight: '800', color: C.blue }}>Add staff member</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={s.groupTitle}>SETTINGS</Text>
        <View style={s.group}>
          {settings.map((x, i) => (
            <TouchableOpacity key={x.label} accessibilityRole="button" onPress={x.onPress || (() => showToast(`${x.label} is coming soon`))} style={[s.row, i === settings.length - 1 && s.lastRow]}>
              <IconTile icon={x.icon} size={34} radius={11} bg="#F1F4FA" color={C.blue} iconSize={17} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 14.5, fontWeight: '700', color: C.ink }}>{x.label}</Text>
                <Text style={{ fontSize: 11.5, color: C.muted }}>{x.sub}</Text>
              </View>
              <PartnerIcon name="chevR" size={16} color="#B4BBC8" />
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <TouchableOpacity accessibilityRole="button" onPress={onLogout} style={s.logout}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: C.red }}>Log out</Text>
      </TouchableOpacity>
      <Text style={{ fontSize: 11.5, color: '#A0A7B5', textAlign: 'center', paddingBottom: 8 }}>
        Developed by <Text style={{ fontWeight: '700', color: C.muted }}>QuenchMark</Text>
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  business: { gap: 14, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  signedIn: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.divider },
  groupTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1.2, color: C.faint },
  group: { borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: C.divider },
  lastRow: { borderBottomWidth: 0 },
  addStaff: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  logout: { height: 50, borderRadius: 16, borderWidth: 1, borderColor: '#F6C7BE', backgroundColor: '#FFF6F4', alignItems: 'center', justifyContent: 'center' },
});
