import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import Toast from 'react-native-toast-message';
import { PartnerBusiness, partnerRequest } from './api';
import { BUSINESS_CATEGORIES } from './presets';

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
      Toast.show({ type: 'success', text1: 'Profile updated', text2: 'Changes are now live for residents.' });
      onSaved(res.business);
      onClose();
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
      Toast.show({ type: 'success', text1: 'Login phone updated', text2: `Now linked to +91 ${clean}` });
      setShowPhoneModal(false);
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

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={s.screen}>
        <View style={s.header}>
          <Text style={s.title}>Edit Business Profile</Text>
          <TouchableOpacity onPress={onClose} style={s.closeBtn}>
            <Ionicons name="close" size={22} color="#334155" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
          {/* Photos */}
          <Text style={s.label}>Banner & Gallery Photos ({images.length}/5)</Text>
          <Text style={s.hint}>The first photo is shown as your cover banner.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 8 }}>
            {images.map((uri, idx) => (
              <View key={idx} style={s.thumbWrap}>
                <Image source={{ uri }} style={s.thumb} />
                {idx === 0 && (
                  <View style={s.bannerBadge}>
                    <Text style={s.bannerBadgeText}>BANNER</Text>
                  </View>
                )}
                <TouchableOpacity onPress={() => removeImage(idx)} style={s.removeImg}>
                  <Ionicons name="close" size={14} color="#FFF" />
                </TouchableOpacity>
              </View>
            ))}
            {images.length < 5 && (
              <TouchableOpacity onPress={pickImage} style={s.addImg}>
                <Ionicons name="camera-outline" size={24} color="#2563EB" />
                <Text style={s.addImgText}>Add Photo</Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Category */}
          <Text style={s.label}>Category</Text>
          <View style={s.chipWrap}>
            {BUSINESS_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <TouchableOpacity key={cat} onPress={() => setCategory(cat)} style={[s.chip, active && s.chipOn]}>
                  <Text style={[s.chipText, active && s.chipTextOn]}>{cat}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Offer / Promotion */}
          <Text style={s.label}>Promotion / Offer Banner</Text>
          <TextInput
            value={offer}
            onChangeText={setOffer}
            placeholder="e.g. 15% off on first haircut"
            style={s.input}
          />

          {/* Timing / Subtitle */}
          <Text style={s.label}>Timing / Subtitle</Text>
          <TextInput
            value={meta}
            onChangeText={setMeta}
            placeholder="e.g. AC Salon · Open till 9 PM"
            style={s.input}
          />

          <Text style={s.label}>Display Hours</Text>
          <TextInput
            value={hours}
            onChangeText={setHours}
            placeholder="e.g. 9:00 AM – 9:00 PM (Mon–Sat)"
            style={s.input}
          />

          {/* Distance / Location */}
          <Text style={s.label}>Distance / Market Label</Text>
          <TextInput
            value={km}
            onChangeText={setKm}
            placeholder="e.g. 0.6 km or Block C Market"
            style={s.input}
          />

          <Text style={s.label}>Branch / Address</Text>
          <TextInput
            value={branch}
            onChangeText={setBranch}
            placeholder="e.g. Sector 51, Gurugram"
            style={s.input}
          />

          {/* WhatsApp */}
          <Text style={s.label}>Contact WhatsApp Number</Text>
          <TextInput
            value={whatsapp}
            onChangeText={setWhatsapp}
            keyboardType="phone-pad"
            placeholder="e.g. 9876543210"
            style={s.input}
          />

          {/* Login Phone (OTP-verified change) */}
          <View style={s.phoneBox}>
            <View style={{ flex: 1 }}>
              <Text style={s.phoneLabel}>Login Phone Number</Text>
              <Text style={s.phoneValue}>+91 {business.phone || 'Not set'}</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setOtpStep('PHONE');
                setNewPhone('');
                setOtp('');
                setShowPhoneModal(true);
              }}
              style={s.changeBtn}
            >
              <Text style={s.changeBtnText}>Change (OTP)</Text>
            </TouchableOpacity>
          </View>

          {/* Read-Only Admin Fields */}
          <View style={s.roCard}>
            <Text style={s.roTitle}>Managed by AnytimeHelp Admin (Read-Only)</Text>
            <View style={s.roRow}>
              <Text style={s.roKey}>Partner ID</Text>
              <Text style={s.roVal}>{business.partner_id || '—'}</Text>
            </View>
            <View style={s.roRow}>
              <Text style={s.roKey}>Rating</Text>
              <Text style={s.roVal}>★ {business.rating || '4.5'}</Text>
            </View>
            <View style={s.roRow}>
              <Text style={s.roKey}>Visibility Area</Text>
              <Text style={s.roVal}>{business.isUniversal ? 'Universal (All Areas)' : (business.area || 'Local Area')}</Text>
            </View>
            <View style={s.roRow}>
              <Text style={s.roKey}>Listing Status</Text>
              <Text style={s.roVal}>{business.isActive ? 'Active' : 'Suspended'}</Text>
            </View>
            <View style={s.roRow}>
              <Text style={s.roKey}>Ranking Order</Text>
              <Text style={s.roVal}>#{business.sortOrder ?? 0}</Text>
            </View>
          </View>

          <TouchableOpacity disabled={saving} onPress={handleSave} style={[s.saveBtn, saving && { opacity: 0.6 }]}>
            {saving ? <ActivityIndicator color="#FFF" /> : <Text style={s.saveBtnText}>Save Profile Changes</Text>}
          </TouchableOpacity>
        </ScrollView>

        {/* OTP Phone Change Sub-modal */}
        <Modal visible={showPhoneModal} transparent animationType="fade" onRequestClose={() => setShowPhoneModal(false)}>
          <View style={s.overlay}>
            <View style={s.dialog}>
              <Text style={s.dialogTitle}>Change Login Phone</Text>
              <Text style={s.dialogSub}>
                {otpStep === 'PHONE'
                  ? 'Enter your new unique 10-digit mobile number. We will send an SMS OTP to verify it.'
                  : `Enter the 6-digit OTP sent to +91 ${newPhone.replace(/\D/g, '').slice(-10)}.`}
              </Text>
              {otpStep === 'PHONE' ? (
                <TextInput
                  value={newPhone}
                  onChangeText={setNewPhone}
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholder="10-digit mobile number"
                  style={s.input}
                />
              ) : (
                <TextInput
                  value={otp}
                  onChangeText={setOtp}
                  keyboardType="number-pad"
                  maxLength={6}
                  placeholder="6-digit OTP"
                  style={[s.input, { letterSpacing: 6, textAlign: 'center', fontSize: 20, fontWeight: '700' }]}
                />
              )}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <TouchableOpacity onPress={() => setShowPhoneModal(false)} style={s.cancelBtn}>
                  <Text style={s.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={phoneBusy}
                  onPress={otpStep === 'PHONE' ? sendPhoneOtp : verifyPhoneOtp}
                  style={[s.saveBtn, { flex: 1, marginTop: 0 }, phoneBusy && { opacity: 0.6 }]}
                >
                  {phoneBusy ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={s.saveBtnText}>{otpStep === 'PHONE' ? 'Send OTP' : 'Verify & Update'}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 14,
    paddingHorizontal: 18,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  closeBtn: { padding: 6, borderRadius: 20, backgroundColor: '#F1F5F9' },
  body: { padding: 18, paddingBottom: 40 },
  label: { fontSize: 13, fontWeight: '700', color: '#1E293B', marginTop: 14, marginBottom: 6 },
  hint: { fontSize: 12, color: '#64748B', marginBottom: 4 },
  input: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0F172A',
  },
  thumbWrap: { width: 92, height: 92, borderRadius: 12, overflow: 'hidden', position: 'relative' },
  thumb: { width: '100%', height: '100%' },
  bannerBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    backgroundColor: 'rgba(15,23,42,0.8)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  bannerBadgeText: { fontSize: 9, fontWeight: '800', color: '#FFF' },
  removeImg: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(220,38,38,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addImg: {
    width: 92,
    height: 92,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  addImgText: { fontSize: 11, fontWeight: '700', color: '#2563EB' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  chipOn: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  chipText: { fontSize: 12.5, fontWeight: '600', color: '#334155' },
  chipTextOn: { color: '#FFF' },
  phoneBox: {
    marginTop: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  phoneLabel: { fontSize: 12, fontWeight: '600', color: '#1E40AF' },
  phoneValue: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginTop: 2 },
  changeBtn: { backgroundColor: '#1D4ED8', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  changeBtnText: { color: '#FFF', fontSize: 12.5, fontWeight: '700' },
  roCard: {
    marginTop: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  roTitle: { fontSize: 12, fontWeight: '800', color: '#475569', marginBottom: 2 },
  roRow: { flexDirection: 'row', justifyContent: 'space-between' },
  roKey: { fontSize: 13, color: '#64748B' },
  roVal: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  saveBtn: {
    marginTop: 22,
    backgroundColor: '#1D4ED8',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', padding: 20 },
  dialog: { backgroundColor: '#FFF', borderRadius: 18, padding: 20 },
  dialogTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  dialogSub: { fontSize: 13, color: '#64748B', marginTop: 4, marginBottom: 14, lineHeight: 19 },
  cancelBtn: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
  },
  cancelBtnText: { color: '#334155', fontWeight: '700', fontSize: 14 },
});
