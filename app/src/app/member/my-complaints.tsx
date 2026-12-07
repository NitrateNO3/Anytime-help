import React, { useState, useCallback } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, StatusBar, ActivityIndicator, RefreshControl, Alert, Platform, Modal, Animated, TextInput, BackHandler } from 'react-native';
import ZoomableImage from '../../components/ZoomableImage';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import { io } from 'socket.io-client';
import { socketAuth } from '../../utils/socketAuth';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useTabBarSpace } from '../../components/GlassTabBar';
const API_URL = 'https://api.anytimehelp.co.in/api';
const SOCKET_URL = 'https://api.anytimehelp.co.in';

const SkeletonCard = () => {
  const animatedValue = React.useRef(new Animated.Value(0.3)).current;

  React.useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(animatedValue, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(animatedValue, {
          toValue: 0.3,
          duration: 1000,
          useNativeDriver: true,
        }),
      ])
    ).start();
  }, [animatedValue]);

  return (
    <Animated.View style={[{ 
      backgroundColor: '#FFFFFF', 
      borderRadius: 24, 
      padding: 16, 
      marginBottom: 20, 
      shadowColor: '#000', 
      shadowOffset: { width: 0, height: 8 }, 
      shadowOpacity: 0.06, 
      shadowRadius: 20, 
      elevation: 4 
    }, { opacity: animatedValue }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
        <View style={{ width: 60, height: 20, backgroundColor: '#E5E7EB', borderRadius: 12 }} />
        <View style={{ width: 80, height: 20, backgroundColor: '#E5E7EB', borderRadius: 12 }} />
      </View>
      <View style={{ width: '70%', height: 24, backgroundColor: '#E5E7EB', borderRadius: 8, marginBottom: 8 }} />
      <View style={{ width: '40%', height: 16, backgroundColor: '#E5E7EB', borderRadius: 6, marginBottom: 16 }} />
      <View style={{ width: '100%', height: 14, backgroundColor: '#E5E7EB', borderRadius: 4, marginBottom: 6 }} />
      <View style={{ width: '80%', height: 14, backgroundColor: '#E5E7EB', borderRadius: 4, marginBottom: 16 }} />
      <View style={{ width: '100%', height: 160, backgroundColor: '#E5E7EB', borderRadius: 16, marginBottom: 12 }} />
      <View style={{ width: '100%', height: 8, backgroundColor: '#E5E7EB', borderRadius: 4 }} />
    </Animated.View>
  );
};

export default function MyComplaints() {
  // Room under the content for the floating tab bar (follows the phone's navigation bar)
  const tabBarSpace = useTabBarSpace();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const [allFetchedComplaints, setAllFetchedComplaints] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingAnnouncements, setLoadingAnnouncements] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'Complaints' | 'Announcements'>('Complaints');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [complaintToDelete, setComplaintToDelete] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorModalVisible, setErrorModalVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [lastViewedDate, setLastViewedDate] = useState<Date>(new Date(0));
  const [fullScreenImage, setFullScreenImage] = useState<string | null>(null);
  const { tab, view } = useLocalSearchParams();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('All');
  const [serverStats, setServerStats] = useState({ pending: 0, inProgress: 0, resolved: 0 });
  const [selectedCategory, setSelectedCategory] = useState('');
  const [viewMode, setViewMode] = useState<'all' | 'mine'>((view as 'mine' | 'all') || 'all');
  const [isOffline, setIsOffline] = useState(false);
  const [filterCategories, setFilterCategories] = useState<string[]>(['All', 'Electricity', 'Garbage', 'Sweeping', 'Sewage cleaning', 'Rainwater drainage', 'Tree cutting', 'Street light', 'Water service']);
  
  const mounted = React.useRef(false);
  const fetchIdRef = React.useRef(0);

  React.useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const delayDebounceFn = setTimeout(() => {
      const { viewMode: v, selectedCategory: c, selectedStatus: st } = stateRef.current;
      fetchComplaints(1, false, searchQuery, c, v, st);
    }, 500);
    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  const fetchComplaints = async (pageNum = 1, append = false, currentSearch = searchQuery, currentCategory = selectedCategory, currentViewMode = viewMode, currentStatus = selectedStatus, silent = false) => {
    const currentFetchId = ++fetchIdRef.current;
    try {
      if (!append && !silent) setLoading(true);
      else if (append) setLoadingMore(true);

      const token = await SecureStore.getItemAsync('userToken');
      const userData = await SecureStore.getItemAsync('userData');
      let parsedUser = user;
      if (userData) {
        parsedUser = JSON.parse(userData);
        setUser(parsedUser);
      }

      const statusParam = currentStatus && currentStatus !== 'All' 
        ? `&status=${currentStatus === 'RESOLVED' ? 'DONE' : currentStatus}` 
        : '';

      const res = await axios.get(`${API_URL}/complaints?page=${pageNum}&limit=25&overall_stats=true${statusParam}${currentSearch ? `&search=${encodeURIComponent(currentSearch)}` : ''}${currentCategory ? `&category=${encodeURIComponent(currentCategory)}` : ''}${(currentViewMode === 'mine' || (parsedUser && !parsedUser.permissions?.includes('All Complaints'))) ? '&mine=true' : ''}`, {
        headers: { 'x-auth-token': token }
      });
      
      if (currentFetchId !== fetchIdRef.current) return;

      const newComplaints = res.data.complaints || (Array.isArray(res.data) ? res.data : []);
      const hasMoreData = res.data.hasMore !== undefined ? res.data.hasMore : false;

      if (res.data.stats) {
        setServerStats({
          pending: Number(res.data.stats.pending) || 0,
          inProgress: Number(res.data.stats.inProgress) || 0,
          resolved: Number(res.data.stats.resolved) || 0,
        });
      }

      if (append) {
        setAllFetchedComplaints(prev => {
          const existingIds = new Set(prev.map(c => c._id));
          const filteredNew = newComplaints.filter((c: any) => !existingIds.has(c._id));
          return [...prev, ...filteredNew];
        });
      } else {
        setAllFetchedComplaints(newComplaints);
        AsyncStorage.setItem('cached_member_complaints', JSON.stringify(newComplaints));
      }
      
      setHasMore(hasMoreData);
      setPage(pageNum);
      setIsOffline(false);
    } catch (err: any) {
      if (currentFetchId !== fetchIdRef.current) return;
      console.log('Fetch complaints error:', err.message);
      if (!append) {
        const cachedStr = await AsyncStorage.getItem('cached_member_complaints');
        if (cachedStr) {
          setAllFetchedComplaints(JSON.parse(cachedStr));
          setIsOffline(true);
        } else {
          setAllFetchedComplaints([]);
        }
      }
    } finally {
      if (currentFetchId === fetchIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    }
  };

  const fetchAnnouncements = async (silent = false) => {
    try {
      if (!silent && announcements.length === 0) setLoadingAnnouncements(true);
      const token = await SecureStore.getItemAsync('userToken');
      const res = await axios.get(`${API_URL}/announcements`, {
        headers: { 'x-auth-token': token }
      });
      setAnnouncements(res.data);
      AsyncStorage.setItem('cached_announcements', JSON.stringify(res.data));
      setIsOffline(false);
    } catch (err: any) {
      console.log('Fetch announcements error:', err.message);
      const cachedStr = await AsyncStorage.getItem('cached_announcements');
      if (cachedStr) {
        setAnnouncements(JSON.parse(cachedStr));
        setIsOffline(true);
      }
    } finally {
      setLoadingAnnouncements(false);
    }
  };

  const fetchFilterCategories = async () => {
    try {
      const res = await axios.get(`${API_URL}/categories`);
      if (res.data && res.data.length > 0) {
        res.data.forEach((c: any) => {
          if (c.title && c.title_hi) {
            i18n.addResource('hi', 'translation', `categories.${c.title}`, c.title_hi);
          }
        });
        let catTitles = res.data.map((c: any) => c.title);
        setFilterCategories(['All', ...catTitles]);
      }
    } catch (err) {
      console.error('Fetch categories error:', err);
    }
  };


  const stateRef = React.useRef({ viewMode, searchQuery, selectedCategory, selectedStatus });
  React.useEffect(() => {
    stateRef.current = { viewMode, searchQuery, selectedCategory, selectedStatus };
  }, [viewMode, searchQuery, selectedCategory, selectedStatus]);

  React.useEffect(() => {
    if (view === 'mine' || view === 'all') {
      setViewMode(view);
      stateRef.current.viewMode = view;
    }
  }, [view]);

  React.useEffect(() => {
    const socket = io(SOCKET_URL, { ...socketAuth, transports: ['websocket', 'polling'] });
    socket.on('complaint_changed', () => {
      const { viewMode: v, searchQuery: s, selectedCategory: c, selectedStatus: st } = stateRef.current;
      fetchComplaints(1, false, s, c, v, st);
    });
    socket.on('announcement_changed', () => {
      fetchAnnouncements();
    });
    socket.on('categories_updated', () => {
      fetchFilterCategories();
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

    return () => {
      socket.disconnect();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      const { viewMode: currentV, searchQuery: currentS, selectedCategory: currentC, selectedStatus: currentSt } = stateRef.current;
      fetchComplaints(1, false, currentS, currentC, currentV, currentSt, true);
      fetchAnnouncements(true);
      fetchFilterCategories();

      if (tab === 'Complaints') {
        setActiveTab('Complaints');
      }

      const onBackPress = () => {
        (router.canGoBack() ? router.back() : router.replace('/member' as any));
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => sub.remove();
    }, [tab])
  );

  const isCloseToBottom = ({layoutMeasurement, contentOffset, contentSize}: any) => {
    const paddingToBottom = 50;
    return layoutMeasurement.height + contentOffset.y >= contentSize.height - paddingToBottom;
  };

  const handleScroll = (event: any) => {
    if (activeTab === 'Complaints') {
      if (isCloseToBottom(event.nativeEvent) && hasMore && !loadingMore && !loading) {
        const { viewMode: v, searchQuery: s, selectedCategory: c, selectedStatus: st } = stateRef.current;
        fetchComplaints(page + 1, true, s, c, v, st);
      }
    }
  };

  const confirmDelete = (id: string) => {
    setComplaintToDelete(id);
    setDeleteModalVisible(true);
  };

  const handleDelete = async () => {
    if (!complaintToDelete) return;
    setIsDeleting(true);
    try {
      const token = await SecureStore.getItemAsync('userToken');
      await axios.delete(`${API_URL}/complaints/${complaintToDelete}`, {
        headers: { 'x-auth-token': token }
      });
      setAllFetchedComplaints(prev => prev.filter(c => c._id !== complaintToDelete));
      setDeleteModalVisible(false);
      setComplaintToDelete(null);
    } catch (error) {
      console.error('Delete error', error);
      setDeleteModalVisible(false);
      setErrorMessage('Could not delete complaint. Please try again.');
      setErrorModalVisible(true);
    } finally {
      setIsDeleting(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    const { viewMode: v, searchQuery: s, selectedCategory: c, selectedStatus: st } = stateRef.current;
    fetchComplaints(1, false, s, c, v, st);
    fetchAnnouncements();
    fetchFilterCategories();
  };

  const parseResolutionData = (afterImageStr: string | null) => {
    if (!afterImageStr) return null;
    try {
      const parsed = JSON.parse(afterImageStr);
      return parsed; // { uri, location: { latitude, longitude } }
    } catch(e) {
      return { uri: afterImageStr, location: null };
    }
  };

  const stats = serverStats;

  const displayedComplaints = [...allFetchedComplaints]
    .sort((a, b) => {
       // Escalated complaints show first ONLY if not resolved
       const aIsActiveEscalated = a.is_escalated && a.status !== 'RESOLVED' && a.status !== 'DONE';
       const bIsActiveEscalated = b.is_escalated && b.status !== 'RESOLVED' && b.status !== 'DONE';
       if (aIsActiveEscalated && !bIsActiveEscalated) return -1;
       if (!aIsActiveEscalated && bIsActiveEscalated) return 1;

       const statusOrder = { 'PENDING': 0, 'IN_PROGRESS': 1, 'RESOLVED': 2, 'DONE': 2 };
       const statusA = (statusOrder as any)[a.status] !== undefined ? (statusOrder as any)[a.status] : 0;
       const statusB = (statusOrder as any)[b.status] !== undefined ? (statusOrder as any)[b.status] : 0;
       if (statusA !== statusB) return statusA - statusB;
       return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      
      {isOffline && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
          <Text style={styles.offlineText}>No Internet Connection - Showing offline data</Text>
        </View>
      )}

      {/* Header */}
      <View style={styles.headerBar}>
        <TouchableOpacity 
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/member' as any))} 
          style={styles.backButton}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t('member.complaints', { defaultValue: 'Complaints' })}</Text>
        </View>
      </View>

      {/* View Mode Toggle */}
      {(user?.permissions?.includes('All Complaints')) && (
        <View style={{ flexDirection: 'row', backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' }}>
          <TouchableOpacity 
            style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: viewMode === 'all' ? '#0F172A' : 'transparent' }}
            onPress={() => {
              setViewMode('all');
              stateRef.current.viewMode = 'all';
              fetchComplaints(1, false, searchQuery, selectedCategory, 'all', selectedStatus);
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: viewMode === 'all' ? '700' : '500', color: viewMode === 'all' ? '#0F172A' : '#64748B' }}>
              {t('member.allComplaints', { defaultValue: 'All Complaints' })}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: viewMode === 'mine' ? '#0F172A' : 'transparent' }}
            onPress={() => {
              setViewMode('mine');
              stateRef.current.viewMode = 'mine';
              fetchComplaints(1, false, searchQuery, selectedCategory, 'mine', selectedStatus);
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: viewMode === 'mine' ? '700' : '500', color: viewMode === 'mine' ? '#0F172A' : '#64748B' }}>
              {t('member.myComplaints', { defaultValue: 'My Complaints' })}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <ScrollView 
        style={[styles.container, { zIndex: 1 }]} 
        contentContainerStyle={[styles.contentContainer, { paddingTop: 14, paddingBottom: tabBarSpace + 70 }]} 
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={400}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Search & Category Chips */}
        <View style={{ marginBottom: 14 }}>
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={18} color="#64748B" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('resident.searchComplaints')}
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => { 
                setSearchQuery(''); 
                stateRef.current.searchQuery = '';
                fetchComplaints(1, false, '', selectedCategory, viewMode, selectedStatus); 
              }}>
                <Ionicons name="close-circle" size={18} color="#CBD5E1" />
              </TouchableOpacity>
            )}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: 20, gap: 8 }}>
            {filterCategories.map(cat => {
              const isActive = (cat === 'All' && selectedCategory === '') || cat === selectedCategory;
              return (
                <TouchableOpacity 
                  key={cat} 
                  style={[styles.catChip, isActive && styles.catChipActive]}
                  onPress={() => {
                    const newCat = cat === 'All' ? '' : cat;
                    setSelectedCategory(newCat);
                    stateRef.current.selectedCategory = newCat;
                    fetchComplaints(1, false, searchQuery, newCat, viewMode, selectedStatus);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.catChipText, isActive && styles.catChipTextActive]}>
                    {t(`categories.${cat}`, { defaultValue: cat })}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Status Filter Cards */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 0, marginBottom: 16, gap: 10 }}>
          <TouchableOpacity 
            style={[styles.statItem, selectedStatus === 'PENDING' && { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}
            activeOpacity={0.7}
            onPress={() => {
              const nextStatus = selectedStatus === 'PENDING' ? 'All' : 'PENDING';
              setSelectedStatus(nextStatus);
              stateRef.current.selectedStatus = nextStatus;
              const { viewMode: v, searchQuery: s, selectedCategory: c } = stateRef.current;
              fetchComplaints(1, false, s, c, v, nextStatus);
            }}
          >
            <Text style={[styles.statNumber, { color: '#F59E0B' }]}>{stats.pending}</Text>
            <Text style={styles.statLabel}>{t('staff.pending', { defaultValue: 'Pending' })}</Text>
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.statItem, selectedStatus === 'IN_PROGRESS' && { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
            activeOpacity={0.7}
            onPress={() => {
              const nextStatus = selectedStatus === 'IN_PROGRESS' ? 'All' : 'IN_PROGRESS';
              setSelectedStatus(nextStatus);
              stateRef.current.selectedStatus = nextStatus;
              const { viewMode: v, searchQuery: s, selectedCategory: c } = stateRef.current;
              fetchComplaints(1, false, s, c, v, nextStatus);
            }}
          >
            <Text style={[styles.statNumber, { color: '#3B82F6' }]}>{stats.inProgress}</Text>
            <Text style={styles.statLabel}>{t('staff.inProgress', { defaultValue: 'In Progress' })}</Text>
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.statItem, selectedStatus === 'RESOLVED' && { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}
            activeOpacity={0.7}
            onPress={() => {
              const nextStatus = selectedStatus === 'RESOLVED' ? 'All' : 'RESOLVED';
              setSelectedStatus(nextStatus);
              stateRef.current.selectedStatus = nextStatus;
              const { viewMode: v, searchQuery: s, selectedCategory: c } = stateRef.current;
              fetchComplaints(1, false, s, c, v, nextStatus);
            }}
          >
            <Text style={[styles.statNumber, { color: '#10B981' }]}>{stats.resolved}</Text>
            <Text style={styles.statLabel}>{t('staff.resolved', { defaultValue: 'Resolved' })}</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={{ marginTop: 10 }}>
            {[1, 2, 3].map(key => <SkeletonCard key={key} />)}
          </View>
        ) : displayedComplaints.length === 0 ? (
          <View style={styles.emptyStateContainer}>
            <Ionicons name="document-text-outline" size={56} color="#CBD5E1" />
            <Text style={styles.emptyTextLarge}>{viewMode === 'mine' ? t('member.youHaveNoComplaints', { defaultValue: 'You have no complaints' }) : t('resident.noComplaints')}</Text>
          </View>
        ) : (
          displayedComplaints.map((item) => {
            const step = (item.status === 'RESOLVED' || item.status === 'DONE') ? 2 : (item.status === 'IN_PROGRESS' ? 1 : 0);
            const statusBadgeStyle = step === 0 ? styles.badgePending : (step === 1 ? styles.badgeInProgress : styles.badgeResolved);
            const statusTextStyle = step === 0 ? styles.badgeTextPending : (step === 1 ? styles.badgeTextInProgress : styles.badgeTextResolved);
            const statusLabel = step === 0 ? t('staff.pending') : (step === 1 ? t('staff.inProgress') : t('staff.resolved'));
            const statusIcon = step === 0 ? 'time-outline' : (step === 1 ? 'construct-outline' : 'checkmark-circle-outline');

            return (
              <TouchableOpacity 
                key={item._id} 
                style={[
                  styles.card,
                  item.is_escalated && { borderColor: '#EF4444', borderWidth: 1.5, backgroundColor: '#FFF5F5' }
                ]} 
                activeOpacity={0.8}
                onPress={() => router.push(`/member-complaint-details?id=${item._id}` as any)}
              >
                {item.before_image ? (
                  <View style={styles.imageContainer}>
                    <Image source={{ uri: item.before_image }} style={styles.cardImage} />
                  </View>
                ) : null}

                <View style={styles.cardContent}>
                  {/* Complaint ID & Date Row */}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={{ backgroundColor: '#EEF2FF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: '#E0E7FF' }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#4338CA', letterSpacing: 0.5 }}>
                          {item.complaint_id || `#AH-${item._id?.slice(-5).toUpperCase()}`}
                        </Text>
                      </View>
                      {item.is_escalated && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#FEF2F2', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: '#FCA5A5', gap: 3 }}>
                          <Ionicons name="flame" size={11} color="#DC2626" />
                          <Text style={{ fontSize: 10, fontWeight: '800', color: '#DC2626', letterSpacing: 0.5 }}>
                            ESCALATED
                          </Text>
                        </View>
                      )}
                    </View>
                    {item.created_at ? (
                      <Text style={{ fontSize: 11, color: '#94A3B8' }}>
                        {new Date(item.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                      </Text>
                    ) : null}
                  </View>

                  {item.is_escalated && (item.escalated_by_name || item.escalated_by?.name) ? (
                    <Text style={{ fontSize: 11, color: '#B91C1C', fontWeight: '700', marginBottom: 4 }}>
                      Escalated by: {item.escalated_by_name || item.escalated_by?.name}
                    </Text>
                  ) : null}

                  {/* Top Row: Title + Status Badge */}
                  <View style={styles.cardTopRow}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.cardTitle}>{t(`categories.${item.title}`, { defaultValue: item.title })}</Text>
                    </View>
                    <View style={[styles.statusBadge, statusBadgeStyle]}>
                      <Ionicons name={statusIcon as any} size={12} color={statusTextStyle.color} style={{ marginRight: 4 }} />
                      <Text style={[styles.statusBadgeText, statusTextStyle]}>{statusLabel}</Text>
                    </View>
                  </View>

                  {/* Location / Address */}
                  <View style={styles.locationRow}>
                    <Ionicons name="location-outline" size={14} color="#64748B" style={{ marginRight: 4, marginTop: 1 }} />
                    <Text style={styles.cardLocation} numberOfLines={2}>
                      {item.address || item.location}
                    </Text>
                  </View>

                  {/* Description snippet */}
                  {item.description ? (
                    <Text style={[styles.descText, { marginBottom: 0, marginTop: 6 }]} numberOfLines={1}>
                      {item.description}
                    </Text>
                  ) : null}
                  {!item.description && item.voice_note ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                      <Ionicons name="mic" size={13} color="#2563EB" />
                      <Text style={[styles.descText, { marginBottom: 0, marginLeft: 4 }]}>Voice note</Text>
                    </View>
                  ) : null}

                  {/* Replies badge if any */}
                  {item.replies && item.replies.length > 0 && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#EFF6FF', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#BFDBFE', gap: 5, marginTop: 8, alignSelf: 'flex-start' }}>
                      <Ionicons name="chatbubbles" size={13} color="#2563EB" />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#1D4ED8' }}>
                        {item.replies.length} {item.replies.length === 1 ? 'Reply' : 'Replies'}
                      </Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })
        )}
            
            {loadingMore && (
              <View style={{ marginTop: 10 }}>
                {[1, 2].map(key => <SkeletonCard key={key} />)}
              </View>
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

      {/* Delete Confirmation Modal */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={deleteModalVisible}
        onRequestClose={() => setDeleteModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.deleteModalContainer}>
            <View style={styles.deleteIconCircle}>
              <Ionicons name="trash" size={32} color="#EF4444" />
            </View>
            <Text style={styles.deleteModalTitle}>{t('resident.deleteComplaint')}</Text>
            <Text style={styles.deleteModalText}>
              {t('resident.deleteConfirm')}
            </Text>
            <View style={styles.deleteModalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setDeleteModalVisible(false)} disabled={isDeleting}>
                <Text style={styles.cancelBtnText}>{t('staff.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[styles.deleteBtn, isDeleting && { opacity: 0.6 }]} 
                onPress={handleDelete}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.deleteBtnText}>{t('resident.deleteBtn')}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Error Confirmation Modal */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={errorModalVisible}
        onRequestClose={() => setErrorModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.deleteModalContainer}>
            <View style={styles.deleteIconCircle}>
              <Ionicons name="close" size={40} color="#EF4444" />
            </View>
            <Text style={styles.deleteModalTitle}>Oops!</Text>
            <Text style={styles.deleteModalText}>{errorMessage}</Text>
            <TouchableOpacity 
              style={styles.deleteBtn} 
              onPress={() => setErrorModalVisible(false)}
            >
              <Text style={styles.deleteBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F8FAFC' },
  statItem: { flex: 1, alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 16, paddingVertical: 14, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 6, elevation: 2, borderWidth: 1, borderColor: '#F1F5F9' },
  statNumber: { fontSize: 22, fontWeight: '800', color: '#3B82F6', marginBottom: 2 },
  statLabel: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  offlineBanner: { backgroundColor: '#EF4444', paddingVertical: 8, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  offlineText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  container: { flex: 1 },
  contentContainer: { paddingHorizontal: 16, paddingBottom: 180 },
  headerBar: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    paddingHorizontal: 20, 
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ? StatusBar.currentHeight + 8 : 24) : 20, 
    paddingBottom: 14, 
    backgroundColor: '#0F172A',
    elevation: 4,
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  backButton: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  searchBar: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#FFFFFF', 
    borderRadius: 14, 
    paddingHorizontal: 12, 
    marginBottom: 12, 
    borderWidth: 1, 
    borderColor: '#E2E8F0', 
    height: 46,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  searchInput: { flex: 1, height: '100%', color: '#0F172A', fontSize: 14, paddingVertical: 0 },
  catChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  catChipActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  catChipText: { fontSize: 13, fontWeight: '600', color: '#64748B' },
  catChipTextActive: { color: '#FFFFFF' },
  card: { 
    backgroundColor: '#FFFFFF', 
    borderRadius: 20, 
    marginBottom: 16, 
    borderWidth: 1, 
    borderColor: '#F1F5F9', 
    shadowColor: '#0F172A', 
    shadowOffset: { width: 0, height: 4 }, 
    shadowOpacity: 0.05, 
    shadowRadius: 10, 
    elevation: 3, 
    overflow: 'hidden' 
  },
  imageContainer: { width: '100%', height: 160, overflow: 'hidden' },
  cardImage: { width: '100%', height: 160 },
  cardContent: { padding: 16 },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 },
  cardTitle: { fontSize: 17, fontWeight: '700', color: '#0F172A', lineHeight: 22 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10 },
  badgePending: { backgroundColor: '#FEF3C7' },
  badgeInProgress: { backgroundColor: '#EFF6FF' },
  badgeResolved: { backgroundColor: '#ECFDF5' },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  badgeTextPending: { color: '#D97706' },
  badgeTextInProgress: { color: '#2563EB' },
  badgeTextResolved: { color: '#059669' },
  locationRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  cardLocation: { fontSize: 13, color: '#64748B', fontWeight: '500', flex: 1, lineHeight: 18 },
  descText: { fontSize: 13, color: '#334155', lineHeight: 19, marginBottom: 12 },
  trackerWrapper: { backgroundColor: '#F8FAFC', borderRadius: 14, paddingVertical: 12, paddingHorizontal: 8, marginTop: 4 },
  trackerBackgroundLine: { 
    position: 'absolute', top: 20, left: 32, right: 32, height: 3, 
    backgroundColor: '#E2E8F0', borderRadius: 2 
  },
  trackerFillLine: { height: '100%', borderRadius: 2 },
  trackerNodesRow: { flexDirection: 'row', justifyContent: 'space-between' },
  trackerNodeCol: { width: 75, alignItems: 'center' },
  trackerDot: { 
    width: 22, height: 22, borderRadius: 11, justifyContent: 'center', alignItems: 'center',
    borderWidth: 2, borderColor: '#FFFFFF', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, 
    shadowOpacity: 0.15, shadowRadius: 2, elevation: 2 
  },
  trackerDotCurrent: { transform: [{ scale: 1.2 }] },
  trackerLabel: { fontSize: 10, fontWeight: '600', color: '#94A3B8', marginTop: 6, textAlign: 'center' },
  deleteFooter: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  deleteLink: { flexDirection: 'row', alignItems: 'center', paddingVertical: 2, paddingHorizontal: 6 },
  deleteLinkText: { fontSize: 12, fontWeight: '600', color: '#EF4444' },
  emptyStateContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 60, paddingHorizontal: 40 },
  emptyTextLarge: { fontSize: 18, fontWeight: '700', color: '#1E293B', marginTop: 12, textAlign: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  deleteModalContainer: { width: '100%', backgroundColor: '#FFFFFF', borderRadius: 24, padding: 24, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.1, shadowRadius: 20, elevation: 10 },
  deleteIconCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#FEE2E2', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  deleteModalTitle: { fontSize: 20, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  deleteModalText: { fontSize: 14, color: '#64748B', textAlign: 'center', marginBottom: 20, lineHeight: 20 },
  deleteModalActions: { flexDirection: 'row', width: '100%', gap: 12 },
  cancelBtn: { flex: 1, paddingVertical: 12, borderRadius: 14, backgroundColor: '#F1F5F9', alignItems: 'center' },
  cancelBtnText: { fontSize: 15, fontWeight: '600', color: '#475569' },
  deleteBtn: { flex: 1, paddingVertical: 12, borderRadius: 14, backgroundColor: '#EF4444', alignItems: 'center' },
  deleteBtnText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  fullScreenImageContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center' },
  fullScreenImage: { width: '100%', height: '100%' },
  closeImageBtn: { position: 'absolute', top: Platform.OS === 'android' ? 40 : 60, right: 20, zIndex: 10, padding: 8, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20 },
});
