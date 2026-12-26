import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Receipt from '../../components/partner/Receipt';
import { toRecord } from '../../components/partner/api';
import { inr, usePartner, usePartnerItem } from '../../components/partner/store';
import { ActionBar, Avatar, Button, C, ListState, SubHeader, useGutter } from '../../components/partner/ui';

export default function PartnerRecord() {
  const router = useRouter();
  const gutter = useGutter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { setTab } = usePartner();
  const { item: record, loading, error } = usePartnerItem(`/discounts/${id}`, toRecord);
  const backToCustomers = () => { setTab('customers'); router.dismissTo('/partner' as any); };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="dark" />
      <SubHeader title={record?.no || 'Record'} meta="Customer record" onBack={() => router.dismissTo('/partner' as any)} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 24, gap: 14 }}>
        {record ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}>
              <Avatar init={record.init} size={54} bg={C.greenSoft} fg={C.green} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>{record.name}</Text>
                <Text style={{ fontSize: 12.5, color: C.muted }}>{record.ahId}</Text>
              </View>
              <Text style={{ fontSize: 15, fontWeight: '800', color: C.green }}>−{inr(record.saved)}</Text>
            </View>
            <Receipt record={record} note="This record is shared with the AnytimeHelp team for monthly partner reports." />
          </>
        ) : <ListState loading={loading} error={error} empty={false} />}
      </ScrollView>
      <ActionBar>
        <Button label="Back to customers" kind="outline" onPress={backToCustomers} textStyle={{ fontSize: 15, fontWeight: '800' }} />
      </ActionBar>
    </View>
  );
}
