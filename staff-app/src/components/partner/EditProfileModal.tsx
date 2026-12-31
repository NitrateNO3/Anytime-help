import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import Toast from 'react-native-toast-message';
import { PartnerBusiness, partnerRequest } from './api';
import { BUSINESS_CATEGORIES } from './presets';
import { Button, Chip, CodeInput, Field, FormSection, FullScreenModal, IconTile, P, Sheet } from './ui';

type Props = {
  visible: boolean;
  business: PartnerBusiness | null;
  onClose: () => void;
  onSaved: (updated: PartnerBusiness) => void;
};

export default function EditProfileModal({ visible, business, onClose, onSaved }: Props) {
  const [category, setCategory] = useState('Services');
  const [offer, setOffer] = useState('');
  const [meta, setMeta] = useState('');
  const [hours, setHours] = useState('');
  const [km, setKm] = useState('');
  const [branch, setBranch] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // OTP Login Phone Change state
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpStep, setOtpStep] = useState<'PHONE' | 'OTP'>('PHONE');
  const [phoneBusy, setPhoneBusy] = useState(false);

  useEffect(() => {
    if (visible && business) {
      setCategory(business.category || 'Services');
      setOffer(business.offer || '');
      setMeta(business.meta || '');
      setHours(business.hours || '');
      setKm(business.km || '');
      setBranch(business.branch || '');
      setWhatsapp(business.whatsapp || '');
      setImages(Array.isArray(business.images) ? business.images : (business.image ? [business.image] : []));
    }
  }, [visible, business]);

  const pickImage = async () => {
    if (images.length >= 5) {
      Toast.show({ type: 'info', text1: 'Limit reached', text2: 'You can add up to 5 photos (1 banner + 4 gallery).' });
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Toast.show({ type: 'error', text1: 'Permission needed', text2: 'Allow photo access to upload images.' });
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.7,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]?.base64) {
      const asset = res.assets[0];
      const mime = asset.mimeType || 'image/jpeg';
      setImages((prev) => [...prev, `data:${mime};base64,${asset.base64}`]);
    }
  };

  const removeImage = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!business) return;
    setSaving(true);
    try {
      const res = await partnerRequest<{ business: PartnerBusiness }>('put', `/${business.id}/settings`, {
        category,
        offer: offer.trim(),
        meta: meta.trim(),
        hours: hours.trim(),
        km: km.trim(),
        branch: branch.trim(),
        whatsapp: whatsapp.trim(),
        images,
      });
      onSaved(res.business);
      onClose();
      // After this modal is gone, so the message shows on the dashboard
      setTimeout(() => Toast.show({ type: 'success', text1: 'Profile updated', text2: 'Changes are now live for residents.' }), 450);
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Update failed', text2: err.response?.data?.msg || 'Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const sendPhoneOtp = async () => {
    if (!business) return;
    const clean = newPhone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!/^[6-9]\d{9}$/.test(clean)) {
      Toast.show({ type: 'error', text1: 'Invalid number', text2: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    setPhoneBusy(true);
    try {
      const res = await partnerRequest('post', `/${business.id}/phone/send-otp`, { new_phone: clean });
      setOtpStep('OTP');
      Toast.show({ type: 'success', text1: 'OTP Sent', text2: res?.msg || 'Check the new phone for your 6-digit OTP.' });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Could not send OTP', text2: err.response?.data?.msg || 'Please try again.' });
    } finally {
      setPhoneBusy(false);
    }
  };

  const verifyPhoneOtp = async () => {
    if (!business) return;
    const clean = newPhone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!/^\d{6}$/.test(otp.trim())) {
      Toast.show({ type: 'error', text1: 'Invalid OTP', text2: 'Enter the 6-digit OTP sent to the new number.' });
      return;
    }
    setPhoneBusy(true);
    try {
      const res = await partnerRequest('post', `/${business.id}/phone/verify-otp`, {
        new_phone: clean,
        otp: otp.trim(),
      });
      // Save fresh session token bound to the new phone number
      if (res.token) await SecureStore.setItemAsync('userToken', res.token);
      if (res.user) await SecureStore.setItemAsync('userData', JSON.stringify(res.user));
      if (Array.isArray(res.partner_workspaces)) {
        await SecureStore.setItemAsync('partnerWorkspaces', JSON.stringify(res.partner_workspaces));
      }
      setShowPhoneModal(false);
      setTimeout(() => Toast.show({ type: 'success', text1: 'Login phone updated', text2: `Now linked to +91 ${clean}` }), 450);
      setOtpStep('PHONE');
      setNewPhone('');
      setOtp('');
      onSaved({ ...business, phone: clean });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Verification failed', text2: err.response?.data?.msg || 'Please try again.' });
    } finally {
      setPhoneBusy(false);
    }
  };

  if (!business) return null;

  const adminRows: [string, string][] = [
    ['Partner ID', business.partner_id || '-'],
    ['Rating', String(business.rating || '4.5')],
    ['Visible in', business.isUniversal ? 'All areas' : (business.area || 'Local area')],
    ['Listing status', business.isActive ? 'Active' : 'Suspended'],
    ['Ranking order', `#${business.sortOrder ?? 0}`],
  ];

  return (
    <FullScreenModal
      visible={visible}
      title="Business profile"
      subtitle="What residents see about you"
      onClose={onClose}
      footer={<Button label="Save changes" busy={saving} onPress={handleSave} />}
    >
      <FormSection title={`Photos (${images.length}/5)`} sub="The first photo is your cover banner.">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {images.map((uri, idx) => (
            <View key={idx} style={s.thumbWrap}>
              <Image source={{ uri }} style={s.thumb} />
              {idx === 0 && <View style={s.cover}><Text style={s.coverText}>Cover</Text></View>}
              <TouchableOpacity onPress={() => removeImage(idx)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove photo ${idx + 1}`} style={s.removeImg}>
                <Ionicons name="close" size={15} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          ))}
          {images.length < 5 && (
            <TouchableOpacity onPress={pickImage} accessibilityRole="button" style={s.addImg}>
              <Ionicons name="camera-outline" size={24} color={P.primary} />
              <Text style={s.addImgText}>Add photo</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </FormSection>

      <FormSection title="Category">
        <View style={s.chips}>
          {BUSINESS_CATEGORIES.map((cat) => (
            <Chip key={cat} label={cat} on={category === cat} onPress={() => setCategory(cat)} />
          ))}
        </View>
      </FormSection>

      <FormSection title="Listing details">
        <Field label="Offer" icon="pricetag-outline" value={offer} onChangeText={setOffer} placeholder="15% off on first haircut" />
        <Field label="Subtitle" icon="text-outline" value={meta} onChangeText={setMeta} placeholder="AC Salon · Open till 9 PM" />
        <Field label="Display hours" icon="time-outline" value={hours} onChangeText={setHours} placeholder="9:00 AM - 9:00 PM (Mon-Sat)" />
      </FormSection>

      <FormSection title="Location and contact">
        <Field label="Distance or market" icon="navigate-outline" value={km} onChangeText={setKm} placeholder="0.6 km or Block C Market" />
        <Field label="Branch or address" icon="location-outline" value={branch} onChangeText={setBranch} placeholder="Sector 51, Gurugram" />
        <Field label="WhatsApp number" icon="logo-whatsapp" value={whatsapp} onChangeText={setWhatsapp} keyboardType="phone-pad" placeholder="9876543210" />
      </FormSection>

      <FormSection title="Login phone" sub="Changing it needs an OTP on the new number.">
        <View style={s.phoneRow}>
          <IconTile icon="call-outline" size={42} />
          <Text style={s.phoneValue} numberOfLines={1}>{business.phone ? `+91 ${business.phone}` : 'Not set'}</Text>
          <Button
            label="Change"
            kind="soft"
            compact
            onPress={() => {
              setOtpStep('PHONE');
              setNewPhone('');
              setOtp('');
              setShowPhoneModal(true);
            }}
          />
        </View>
      </FormSection>

      <FormSection title="Managed by AnytimeHelp" sub="Contact the admin to change these.">
        <View>
          {adminRows.map(([key, value], i) => (
            <View key={key} style={[s.adminRow, i > 0 && s.adminLine]}>
              <Text style={s.adminKey}>{key}</Text>
              <View style={s.adminValWrap}>
                {key === 'Rating' && <Ionicons name="star" size={13} color="#F59E0B" />}
                <Text style={s.adminVal}>{value}</Text>
              </View>
            </View>
          ))}
        </View>
      </FormSection>

      {/* Change login phone. Inside this modal, so iOS can show it on top. */}
      <Sheet
        visible={showPhoneModal}
        title="Change login phone"
        onClose={() => setShowPhoneModal(false)}
        footer={(
          <Button
            label={otpStep === 'PHONE' ? 'Send OTP' : 'Verify and update'}
            busy={phoneBusy}
            onPress={otpStep === 'PHONE' ? sendPhoneOtp : verifyPhoneOtp}
          />
        )}
      >
        <Text style={s.sheetText}>
          {otpStep === 'PHONE'
            ? 'Enter your new 10-digit mobile number. We will send an SMS OTP to verify it.'
            : `Enter the 6-digit OTP sent to +91 ${newPhone.replace(/\D/g, '').slice(-10)}.`}
        </Text>
        {otpStep === 'PHONE' ? (
          <Field icon="call-outline" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" maxLength={10} placeholder="10-digit mobile number" />
        ) : (
          <CodeInput value={otp} onChange={setOtp} accessibilityLabel="6-digit OTP" />
        )}
      </Sheet>
    </FullScreenModal>
  );
}

const s = StyleSheet.create({
  thumbWrap: { width: 100, height: 100, borderRadius: 14, overflow: 'hidden', backgroundColor: P.line },
  thumb: { width: '100%', height: '100%' },
  cover: { position: 'absolute', bottom: 6, left: 6, backgroundColor: 'rgba(15,23,42,0.75)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
  coverText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  removeImg: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(15,23,42,0.7)', alignItems: 'center', justifyContent: 'center' },
  addImg: { width: 100, height: 100, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#A9BFF3', backgroundColor: P.primarySoft, alignItems: 'center', justifyContent: 'center', gap: 4 },
  addImgText: { fontSize: 12, fontWeight: '600', color: P.primary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  phoneValue: { flex: 1, fontSize: 16, fontWeight: '700', color: P.ink },
  adminRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 11 },
  adminLine: { borderTopWidth: 1, borderTopColor: P.line },
  adminKey: { fontSize: 14, color: P.muted },
  adminValWrap: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  adminVal: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: P.ink, textAlign: 'right' },
  sheetText: { fontSize: 14.5, lineHeight: 21, color: P.muted, marginBottom: 16 },
});
