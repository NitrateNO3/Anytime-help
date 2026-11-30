import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// width / height of a remote image, so banners can be sized to their real shape
// instead of being cropped. Clamped to keep extreme images reasonable.
//
// Known ratios are also saved on the phone: on the next app launch a banner is
// drawn at its real size straight away, instead of starting at 16:9 and then
// jumping to its real height once the image size is known.
const cache = new Map<string, number>(); // raw w / h per url
const STORE_KEY = 'imageRatios';
const MAX_SAVED = 60;

let loaded = false;
const loading = AsyncStorage.getItem(STORE_KEY)
  .then((raw) => {
    const saved = raw ? JSON.parse(raw) : {};
    Object.entries(saved).forEach(([url, r]) => { if (!cache.has(url) && typeof r === 'number') cache.set(url, r); });
  })
  .catch(() => {})
  .finally(() => { loaded = true; });

let saveTimer: ReturnType<typeof setTimeout> | null = null;
const persist = () => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const entries = Array.from(cache.entries()).slice(-MAX_SAVED);
    AsyncStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries))).catch(() => {});
  }, 500);
};

export default function useImageRatio(url?: string | null, fallback = 16 / 9, min = 0.8, max = 3.5) {
  const clamp = (r: number) => Math.min(max, Math.max(min, r));
  const [ratio, setRatio] = useState<number>(() => {
    const known = url ? cache.get(url) : undefined;
    return known ? clamp(known) : fallback;
  });

  useEffect(() => {
    if (!url) return;
    let alive = true;
    const measure = () => {
      const known = cache.get(url);
      if (known) { if (alive) setRatio(clamp(known)); return; }
      Image.getSize(url, (w, h) => {
        if (!(w > 0 && h > 0)) return;
        cache.set(url, w / h);
        persist();
        if (alive) setRatio(clamp(w / h));
      }, () => {});
    };
    // Wait for the saved ratios on the first launch render, then measure if still unknown
    if (loaded) measure(); else loading.then(measure);
    return () => { alive = false; };
  }, [url, min, max]);

  return ratio;
}
