import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PartnerIcon from './PartnerIcon';
import { toRecord } from './api';
import { inr, usePartner, usePartnerList } from './store';
import { C, ListState, RecordCard, ShowMore, useGutter } from './ui';

export default function CustomersTab({ onOpenRecord }: { onOpenRecord: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const gutter = useGutter();
  const { stats } = usePartner();
  const [query, setQuery] = useState('');

  // Search on the server once typing pauses
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);
  const list = usePartnerList(`/discounts${search ? `?q=${encodeURIComponent(search)}` : ''}`, toRecord);
  const month = stats?.month;

  return (
    <View style={{ paddingTop: insets.top + 12, paddingHorizontal: gutter, gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 26, fontWeight: '800', letterSpacing: -0.5, color: C.ink }}>Customers</Text>
        <Text style={{ fontSize: 13, color: C.muted }}>Every verified code is recorded here</Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={[s.total, { backgroundColor: C.blue, borderColor: C.blue }]}>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#CFDCFF' }}>This month</Text>
          <Text style={{ fontSize: 22, fontWeight: '800', color: C.white }}>{month ? month.customers : '–'}</Text>
          <Text style={{ fontSize: 11.5, color: '#CFDCFF' }}>customers via AnytimeHelp</Text>
        </View>
        <View style={s.total}>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.muted }}>Discount given</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 22, fontWeight: '800', color: C.green }}>{month ? inr(month.saved) : '–'}</Text>
          <Text style={{ fontSize: 11.5, color: C.muted }}>{month ? `on ${inr(month.billed)} billed` : ''}</Text>
        </View>
      </View>

      <View style={s.search}>
        <PartnerIcon name="search" size={18} color={C.faint} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          accessibilityLabel="Search customers"
          placeholder="Search name, address or code"
          placeholderTextColor={C.faint}
          style={{ flex: 1, height: '100%', fontSize: 14, color: C.ink, paddingVertical: 0 }}
        />
      </View>

      <Text style={{ fontSize: 12, fontWeight: '800', letterSpacing: 1.2, color: C.faint }}>RECENT</Text>
      <ListState loading={list.loading} error={list.error} empty={list.items.length === 0} emptyText={search ? 'No customers match your search.' : 'No customers yet. Verified codes show here.'} />
      {list.items.map((r) => <RecordCard key={r.id} record={r} onPress={() => onOpenRecord(r.id)} />)}
      <ShowMore list={list} />
    </View>
  );
}

const s = StyleSheet.create({
  total: { flex: 1, gap: 4, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: '#E3E7EF', backgroundColor: C.white },
});
