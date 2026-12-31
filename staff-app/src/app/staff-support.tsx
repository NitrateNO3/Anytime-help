import React, { useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, BackHandler, Linking } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import ScreenHeader from '../components/ScreenHeader';
import { Button, Card, IconTile, MetaRow, P } from '../components/partner/ui';

const SUPPORT_EMAIL = 'support@anytimehelp.co.in';

export default function StaffSupport() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/staff-settings');
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        handleBack();
        return true;
      });
      return () => sub.remove();
    }, [handleBack])
  );

  const emailSupport = () => {
    Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {
      Toast.show({ type: 'info', text1: 'No email app found', text2: `Write to ${SUPPORT_EMAIL}` });
    });
  };

  return (
    <View style={styles.container}>
      <ScreenHeader title="Help & Support" onBack={handleBack} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <Card style={styles.card}>
          <IconTile icon="help-buoy-outline" size={56} />
          <Text style={styles.title}>Need assistance?</Text>
          <Text style={styles.text}>For any issue with the staff app, contact your supervisor or write to our support team.</Text>
          <Button label="Email support" icon="mail-outline" onPress={emailSupport} style={styles.button} />
          <Text style={styles.email} selectable>{SUPPORT_EMAIL}</Text>
        </Card>
        <Card style={{ gap: 10 }}>
          <Text style={styles.tipTitle}>To get help faster, include</Text>
          <MetaRow icon="call-outline" text="Your registered mobile number" />
          <MetaRow icon="document-text-outline" text="The task number, if it is about a task" />
          <MetaRow icon="image-outline" text="A screenshot of the problem" />
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: P.bg },
  content: { padding: 16, gap: 14 },
  card: { alignItems: 'center', paddingVertical: 24 },
  title: { fontSize: 19, fontWeight: '800', color: P.ink, marginTop: 14 },
  text: { fontSize: 14.5, lineHeight: 21, color: P.muted, textAlign: 'center', marginTop: 6 },
  button: { alignSelf: 'stretch', marginTop: 20 },
  email: { fontSize: 13, color: P.muted, marginTop: 12 },
  tipTitle: { fontSize: 15, fontWeight: '700', color: P.ink },
});
