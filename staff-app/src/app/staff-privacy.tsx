import React, { useCallback } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet, ScrollView, BackHandler } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import ScreenHeader from '../components/ScreenHeader';
import PolicyHtml from '../components/PolicyHtml';

const privacyPolicyHTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, system-ui, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; padding: 20px; color: #4B5563; line-height: 1.6; padding-bottom: 50px;}
    h1 { font-size: 22px; color: #111827; line-height: 1.3;}
    h2 { font-size: 18px; color: #111827; margin-top: 24px; line-height: 1.3;}
    h3 { font-size: 16px; color: #111827; margin-top: 20px; line-height: 1.3;}
    p { margin-bottom: 16px; font-size: 14px; }
    ul { padding-left: 20px; margin-bottom: 16px; font-size: 14px; }
    li { margin-bottom: 8px; }
    strong { color: #111827; }
    .alert-box { border: 1px solid #F87171; background-color: #FEF2F2; padding: 16px; border-radius: 8px; margin-bottom: 24px; }
    .alert-box h2 { margin-top: 0; color: #B91C1C; font-size: 16px; }
    .alert-box p { color: #991B1B; margin-bottom: 8px; font-size: 14px;}
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; margin-top: 8px;}
    th, td { border: 1px solid #D1D5DB; padding: 8px; text-align: left; font-size: 13px; }
    th { background-color: #F3F4F6; color: #111827;}
    .summary { background-color: #F3F4F6; padding: 16px; border-radius: 8px; margin-bottom: 24px; }
  </style>
</head>
<body>

<h1>ANYTIME HELP — STAFF TERMS & CONDITIONS, PRIVACY & DATA DECLARATION</h1>

<p><strong>Version:</strong> 1.0<br/>
<strong>Effective from:</strong> 30 August 2026<br/>
<strong>Applies to:</strong> Staff members of Anytime Help<br/>
<strong>Operated by:</strong> Anytime Help</p>

<div class="summary">
  <h3>In short</h3>
  <p>Anytime Help is an app used by staff to view and resolve complaints. This document outlines your responsibilities as a staff member regarding user data, confidentiality, and professional conduct.</p>
</div>

<h2>PART 1 — TERMS OF USE</h2>

<h3>2. Confidentiality</h3>
<p><strong>2.1</strong> As a staff member, you will have access to resident names, addresses, and contact details to resolve complaints. You must keep this information strictly confidential.</p>
<p><strong>2.2</strong> Do not share, screenshot, or distribute resident information or complaint details outside of the platform.</p>

<h3>3. Professional Conduct</h3>
<p><strong>3.1</strong> You are expected to behave professionally while using the platform and interacting with residents.</p>
<p><strong>3.2</strong> Update the status of tasks accurately and upload clear 'after' pictures when a task is completed.</p>

<h2>PART 2 — PRIVACY & DATA DECLARATION</h2>

<h3>4. Your Data</h3>
<p><strong>4.1</strong> We collect your name, phone number, and category assignments to manage your account and assign relevant tasks.</p>

<br/>
<p><em>* This is the staff-facing portion of the Privacy & Data Declaration.</em></p>

</body>
</html>
`;

export default function StaffPrivacyPolicy() {
  const router = useRouter();

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/staff-settings');
    }
  };

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        handleBack();
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => sub.remove();
    }, [])
  );

  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.container}>
      <ScreenHeader title="Privacy Policy & Terms" onBack={handleBack} />
      <ScrollView style={{ flex: 1, backgroundColor: '#F4F6FA' }}>
        <PolicyHtml html={privacyPolicyHTML} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6FA' },
});
