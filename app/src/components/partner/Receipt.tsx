// Rows and note shared by "Discount applied" and a customer record
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import PartnerIcon from './PartnerIcon';
import type { DiscountRecord } from './api';
import { inr } from './store';
import { C, KeyValueRow } from './ui';

export default function Receipt({ record: r, note }: { record: DiscountRecord; note: string }) {
  return (
    <>
      <Animated.View entering={FadeInDown.duration(450)} style={s.card}>
        <KeyValueRow k="Customer" v={r.name} />
        <KeyValueRow k="AnytimeHelp ID" v={r.ahId} />
        <KeyValueRow k="Address" v={r.addr} />
        <KeyValueRow k="Mobile" v={r.phone} />
        <KeyValueRow k="Code used" v={r.code} />
        <KeyValueRow k="For" v={`${r.service} · ${r.via}`} />
        <KeyValueRow k="Bill" v={inr(r.bill)} />
        <KeyValueRow k={`Discount (${r.pct}%)`} v={`−${inr(r.saved)}`} color={C.green} />
        <KeyValueRow k="Customer paid" v={inr(r.payable)} />
        <KeyValueRow k="Time" v={r.when} />
        <KeyValueRow k="Verified by" v={r.by} last />
      </Animated.View>
      <View style={s.note}>
        <View style={{ marginTop: 1 }}><PartnerIcon name="info" size={17} color={C.blueDark} /></View>
        <Text style={{ flex: 1, fontSize: 12.5, lineHeight: 19, color: C.blueDark }}>{note}</Text>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  card: { paddingVertical: 6, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  note: { flexDirection: 'row', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: C.blueSoft },
});
