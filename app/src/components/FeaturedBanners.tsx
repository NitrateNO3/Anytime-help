import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Linking, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import axios from 'axios';
import useImageRatio from '../utils/useImageRatio';

const API_URL = 'https://api.anytimehelp.co.in/api';

type Banner = { _id?: string; url: string; title?: string; link?: string; duration?: number };

// The Home screen's "Featured updates" banners (admin: Bottom Banners), as a compact
// auto-sliding strip for other screens (e.g. Lodge grievance). Renders nothing when
// the admin has no active banners. Tap opens the banner's link, when it has one.
export default function FeaturedBanners({ target, style }: { target: 'Resident' | 'Member'; style?: StyleProp<ViewStyle> }) {
  const router = useRouter();
  const [banners, setBanners] = useState<Banner[]>([]);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList<Banner>>(null);
  const ratio = useImageRatio(banners[0]?.url);

  useEffect(() => {
    let alive = true;
    axios.get(`${API_URL}/bottom-banners?target=${target}`)
      .then(res => { if (alive && Array.isArray(res.data)) setBanners(res.data.filter((b: Banner) => !!b?.url)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [target]);

  // Auto-advance, using each banner's own duration like the Home slider
  useEffect(() => {
    if (banners.length < 2 || !width) return;
    const sec = Number(banners[index]?.duration) > 0 ? Number(banners[index].duration) : 4;
    const timer = setTimeout(() => {
      const next = index >= banners.length - 1 ? 0 : index + 1;
      setIndex(next);
      listRef.current?.scrollToOffset({ offset: next * width, animated: true });
    }, sec * 1000);
    return () => clearTimeout(timer);
  }, [banners, index, width]);

  if (!banners.length) return null;

  const openLink = (link?: string) => {
    const l = link?.trim();
    if (!l) return;
    if (l.startsWith('http://') || l.startsWith('https://')) Linking.openURL(l).catch(() => {});
    else if (l.startsWith('/')) router.push(l as any);
  };

  const height = width ? Math.round(width / ratio) : 0;

  return (
    <View style={style} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <View style={[styles.card, { height }]}>
          <FlatList
            ref={listRef}
            data={banners}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(item, i) => item._id || `featured-${i}`}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            onMomentumScrollEnd={e => {
              const i = Math.round(e.nativeEvent.contentOffset.x / width);
              setIndex(Math.max(0, Math.min(i, banners.length - 1)));
            }}
            renderItem={({ item }) => (
              <TouchableOpacity activeOpacity={item.link ? 0.9 : 1} disabled={!item.link} onPress={() => openLink(item.link)} style={{ width, height }}>
                <ExpoImage source={{ uri: item.url }} style={styles.image} contentFit="contain" cachePolicy="memory-disk" transition={200} />
                {!!item.title && (
                  <>
                    <LinearGradient colors={['transparent', 'rgba(15, 23, 42, 0.65)']} style={styles.gradient} />
                    <Text style={styles.caption} numberOfLines={1}>{item.title}</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          />
          <View style={styles.tag} pointerEvents="none">
            <Ionicons name="sparkles" size={10} color="#FFFFFF" style={{ marginRight: 3 }} />
            <Text style={styles.tagText}>Featured</Text>
          </View>
          {banners.length > 1 && (
            <View style={styles.dots} pointerEvents="none">
              {banners.map((b, i) => (
                <View key={b._id || i} style={[styles.dot, i === index && styles.dotActive]} />
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, overflow: 'hidden', backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#E2E8F0' },
  image: { width: '100%', height: '100%' },
  gradient: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 56 },
  caption: {
    position: 'absolute', left: 12, right: 60, bottom: 10, color: '#FFFFFF', fontSize: 13, fontWeight: '700',
    textShadowColor: 'rgba(0, 0, 0, 0.75)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3,
  },
  tag: {
    position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.75)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8,
  },
  tagText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  dots: { position: 'absolute', bottom: 8, right: 12, flexDirection: 'row', gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.55)' },
  dotActive: { width: 14, backgroundColor: '#FFFFFF' },
});
