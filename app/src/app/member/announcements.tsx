import React, { useState, useEffect, useCallback } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, RefreshControl, Platform, ActivityIndicator, BackHandler, Modal, TextInput, KeyboardAvoidingView, Image, Keyboard } from 'react-native';
import { AppAlert } from '../../components/AppAlert';
import ZoomableImage from '../../components/ZoomableImage';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { useRouter, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { io } from 'socket.io-client';
import { socketAuth } from '../../utils/socketAuth';
import * as ImagePicker from 'expo-image-picker';
import AnnouncementImage from '../../components/AnnouncementImage';

import { useTabBarSpace } from '../../components/GlassTabBar';
const API_URL = 'https://api.anytimehelp.co.in/api';

export default function Announcements() {
  // Room under the content for the floating tab bar (follows the phone's navigation bar)
  const tabBarSpace = useTabBarSpace();
  const router = useRouter();
  const { t } = useTranslation();
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [loadingAnnouncements, setLoadingAnnouncements] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [user, setUser] = useState<any>(null);
  
  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newTargetPhase, setNewTargetPhase] = useState('All');
  const [newImage, setNewImage] = useState<string | null>(null);
  const [fullScreenImage, setFullScreenImage] = useState<string | null>(null);

  const pickImage = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.5,
      base64: true
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      setNewImage(`data:image/jpeg;base64,${result.assets[0].base64}`);
    }
  };

  const getAvailableAudiences = () => {
    if (!user?.permissions) return [{ label: 'All', value: 'All' }];
    const options = [];
    if (user.permissions.includes('Announcements (All)')) options.push({ label: 'All', value: 'All' });
    if (user.permissions.includes('Announcements (Residents)')) options.push({ label: 'Residents', value: 'Residents' });
    if (user.permissions.includes('Announcements (Members)')) options.push({ label: 'Members', value: 'Members' });
    if (options.length === 0) options.push({ label: 'All', value: 'All' }); // Fallback
    return options;
  };

  // Set default phase when opening modal
  useEffect(() => {
    if (createModalVisible) {
      const opts = getAvailableAudiences();
      if (!opts.some(o => o.value === newTargetPhase)) {
        setNewTargetPhase(opts[0].value);
      }
    }
  }, [createModalVisible]);
  useEffect(() => {
    SecureStore.getItemAsync('userData').then((data) => {
      if (data) setUser(JSON.parse(data));
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      SecureStore.getItemAsync('userData').then((data) => {
        if (data) setUser(JSON.parse(data));
      });
      fetchAnnouncements();
      import('../../services/pushNotifications').then(({ clearAppBadge }) => clearAppBadge());

      const socket = io(API_URL.replace('/api', ''), { ...socketAuth, transports: ['websocket', 'polling'] });
      socket.on('announcement_changed', () => {
        fetchAnnouncements();
      });
      socket.on('user_updated', async (data: any) => {
        const stored = await SecureStore.getItemAsync('userData');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed._id === data.userId || parsed.id === data.userId) {
            const updatedUser = { ...parsed, permissions: data.permissions, name: data.name, designation: data.designation };
            await SecureStore.setItemAsync('userData', JSON.stringify(updatedUser));
            setUser(updatedUser);
          }
        }
      });

      const onBackPress = () => {
        router.replace('/member' as any);
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      
      return () => {
        sub.remove();
        socket.disconnect();
      };
    }, [])
  );

  const fetchAnnouncements = async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const res = await axios.get(`${API_URL}/announcements`, {
        headers: { 'x-auth-token': token }
      });
      setAnnouncements(res.data || []);
      if (res.data) {
        await SecureStore.setItemAsync('last_announcements_count', res.data.length.toString());
      }
    } catch (err) {
      console.log('Error fetching announcements:', err);
    } finally {
      setLoadingAnnouncements(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchAnnouncements();
  };

  const formatDateTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      const datePart = d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
      const timePart = d.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
      return `${datePart} • ${timePart}`;
    } catch (e) {
      return dateStr;
    }
  };

  const formatCreatorName = (rawName: string) => {
    if (!rawName) return '';
    if (rawName.includes('(')) return rawName.split('(')[0].trim();
    if (rawName.includes(',')) return rawName.split(',')[0].trim();
    if (rawName.includes('-')) return rawName.split('-')[0].trim();
    return rawName;
  };

  const handleCreateAnnouncement = async () => {
    if (!newTitle.trim() || !newDesc.trim()) {
      AppAlert.alert('Validation Error', 'Title and description are required.');
      return;
    }

    setIsCreating(true);
    try {
      const token = await SecureStore.getItemAsync('userToken');
      await axios.post(`${API_URL}/announcements`, {
        title: newTitle.trim(),
        message: newDesc.trim(),
        phases: [newTargetPhase],
        targetAudience: newTargetPhase,
        image: newImage
      }, {
        headers: { 'x-auth-token': token }
      });
      
      AppAlert.alert('Success', 'Announcement posted successfully');
      setCreateModalVisible(false);
      setNewTitle('');
      setNewDesc('');
      setNewImage(null);
      fetchAnnouncements();
    } catch (err: any) {
      console.log('Error creating announcement:', err);
      AppAlert.alert('Error', err.response?.data?.msg || 'Failed to create announcement');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <View style={styles.headerBar}>
        <TouchableOpacity 
          onPress={() => router.replace('/member' as any)} 
          style={styles.backButton}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('resident.announcements')}</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView 
        style={styles.container} 
        contentContainerStyle={[styles.contentContainer, { paddingBottom: tabBarSpace }]} 
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#0F172A']} />}
      >
        {loadingAnnouncements ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color="#0F172A" />
          </View>
        ) : announcements.length === 0 ? (
          <View style={styles.centerContainer}>
            <Ionicons name="notifications-off-outline" size={60} color="#CBD5E1" />
            <Text style={styles.emptyText}>{t('resident.noAnnouncements')}</Text>
          </View>
        ) : (
          announcements.map((item, index) => (
            <View key={item._id || index} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.titleContainer}>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                </View>
              </View>
              <Text style={styles.cardMessage}>{item.message}</Text>
              {item.image && (
                <TouchableOpacity activeOpacity={0.8} onPress={() => setFullScreenImage(item.image)}>
                  <AnnouncementImage uri={item.image} />
                </TouchableOpacity>
              )}
              
              <View style={styles.cardFooter}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="time-outline" size={13} color="#94A3B8" />
                  <Text style={styles.dateText}>{formatDateTime(item.date || item.createdAt)}</Text>
                </View>
                {item.creatorName && (
                  <View style={styles.creatorBadge}>
                    <Text style={styles.creatorText} numberOfLines={1} ellipsizeMode="tail">By: {formatCreatorName(item.createdBy?.name || item.creatorName)}</Text>
                  </View>
                )}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Full Screen Image Modal */}
      <Modal visible={!!fullScreenImage} transparent={true} animationType="fade" onRequestClose={() => setFullScreenImage(null)}>
        <View style={styles.fullScreenImageContainer}>
          <TouchableOpacity style={styles.closeImageBtn} onPress={() => setFullScreenImage(null)}>
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </TouchableOpacity>
          {fullScreenImage && <ZoomableImage uri={fullScreenImage} />}
        </View>
      </Modal>

      {(user?.permissions && user.permissions.some((p: string) => p.startsWith('Announcements'))) && (
        <TouchableOpacity 
          style={[styles.fab, { bottom: tabBarSpace - 20 }]} 
          onPress={() => setCreateModalVisible(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={28} color="#FFFFFF" />
        </TouchableOpacity>
      )}

      {/* Create Announcement Modal */}
      <Modal
        visible={createModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setCreateModalVisible(false)}
      >
        <KeyboardAvoidingView 
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => Keyboard.dismiss()} />
          <View style={[styles.modalContent, { flexShrink: 1, maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>New Announcement</Text>
              <TouchableOpacity onPress={() => setCreateModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={24} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

            <View style={styles.formGroup}>
              <Text style={styles.label}>Title *</Text>
              <TextInput
                style={styles.input}
                placeholder="Announcement Title"
                value={newTitle}
                onChangeText={setNewTitle}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Description *</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Enter details..."
                value={newDesc}
                onChangeText={setNewDesc}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Image (Optional)</Text>
              {newImage ? (
                <View style={{ position: 'relative' }}>
                  <Image source={{ uri: newImage }} style={{ width: '100%', height: 150, borderRadius: 12, backgroundColor: '#E2E8F0' }} resizeMode="cover" />
                  <TouchableOpacity onPress={() => setNewImage(null)} style={{ position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.5)', padding: 6, borderRadius: 16 }}>
                    <Ionicons name="close" size={20} color="#FFF" />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity onPress={pickImage} style={{ padding: 16, borderWidth: 1, borderColor: '#CBD5E1', borderStyle: 'dashed', borderRadius: 12, alignItems: 'center', backgroundColor: '#F8FAFC' }}>
                  <Ionicons name="image-outline" size={32} color="#94A3B8" />
                  <Text style={{ marginTop: 8, color: '#64748B', fontWeight: '500' }}>Tap to upload an image</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Send To</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {getAvailableAudiences().map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => setNewTargetPhase(opt.value)}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      alignItems: 'center',
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: newTargetPhase === opt.value ? '#2563EB' : '#E2E8F0',
                      backgroundColor: newTargetPhase === opt.value ? '#EFF6FF' : '#F8FAFC'
                    }}
                  >
                    <Text style={{ 
                      fontWeight: '600', 
                      fontSize: 14, 
                      color: newTargetPhase === opt.value ? '#0F172A' : '#64748B' 
                    }}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <TouchableOpacity 
              style={styles.submitButton}
              onPress={handleCreateAnnouncement}
              disabled={isCreating}
            >
              {isCreating ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.submitButtonText}>Post Announcement</Text>
              )}
            </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F8FAFC' },
  headerBar: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between',
    paddingHorizontal: 20, 
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ? StatusBar.currentHeight + 8 : 24) : 20, 
    paddingBottom: 14, 
    backgroundColor: '#0F172A',
    elevation: 4,
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    zIndex: 1,
  },
  backButton: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF', textAlign: 'center', flex: 1 },

  container: { flex: 1 },
  contentContainer: { padding: 16, paddingTop: 16 },
  
  loadingContainer: { alignItems: 'center', justifyContent: 'center', paddingTop: 60 },
  loadingText: { marginTop: 12, fontSize: 14, color: '#64748B' },

  card: { 
    backgroundColor: '#FFFFFF', 
    borderRadius: 16, 
    padding: 16,
    marginBottom: 14, 
    shadowColor: '#000', 
    shadowOffset: { width: 0, height: 2 }, 
    shadowOpacity: 0.04, 
    shadowRadius: 8, 
    elevation: 2, 
    borderWidth: 1, 
    borderColor: '#F1F5F9' 
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  announcementTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563EB',
  },
  dateText: { 
    fontSize: 12, 
    color: '#94A3B8',
    fontWeight: '500',
  },
  cardTitle: { 
    fontSize: 16, 
    fontWeight: '700', 
    color: '#0F172A', 
    marginBottom: 8,
    lineHeight: 22,
  },
  cardMessage: { 
    fontSize: 14, 
    color: '#475569', 
    lineHeight: 22 
  },
  emptyStateContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 24 },
  emptyIconCircle: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  emptyTextLarge: { fontSize: 17, fontWeight: '700', color: '#1E293B', marginBottom: 6, textAlign: 'center' },
  emptyTextSub: { fontSize: 14, color: '#64748B', textAlign: 'center', lineHeight: 20 },

  centerContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', marginTop: 100 },
  emptyText: { marginTop: 16, fontSize: 16, color: '#64748B' },
  
  titleContainer: { flex: 1 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  creatorBadge: { backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, flexShrink: 1, marginLeft: 12 },
  creatorText: { fontSize: 11, color: '#64748B', fontWeight: '600', flexShrink: 1 },
  
  fab: { position: 'absolute', bottom: 90, right: 24, width: 56, height: 56, borderRadius: 28, backgroundColor: '#0F172A', justifyContent: 'center', alignItems: 'center', elevation: 8, shadowColor: '#0F172A', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8 },
  
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, minHeight: 400 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  modalTitle: { fontSize: 20, fontWeight: '700', color: '#0F172A' },
  formGroup: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', color: '#334155', marginBottom: 8 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, padding: 14, fontSize: 15, color: '#0F172A' },
  textArea: { minHeight: 100 },
  submitButton: { backgroundColor: '#0F172A', borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 8 },
  submitButtonText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  
  fullScreenImageContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center' },
  fullScreenImage: { width: '100%', height: '100%' },
  closeImageBtn: { position: 'absolute', top: Platform.OS === 'android' ? 40 : 60, right: 20, zIndex: 10, padding: 8, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20 },
});
