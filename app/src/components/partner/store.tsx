// State shared by the partner screens: the open workspace, its numbers and the
// code being verified. Lists and details load through usePartnerList / usePartnerItem.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import {
  ApiError, Booking, DiscountRecord, Match, Stats, Workspace,
  fetchWorkspaces, partnerApi, slotText, toBooking, toMatch, toRecord, toWorkspace,
} from './api';

const LAST_WORKSPACE_KEY = 'partnerWorkspace';

export type PartnerTab = 'home' | 'bookings' | 'customers' | 'profile';
export type BookingSegment = 'requested' | 'confirmed' | 'past';
export type Toast = { message: string; error?: boolean };
type Page = { items: any[]; page: number; hasMore: boolean };

type PartnerStore = {
  workspaces: Workspace[];
  biz: Workspace;
  isHospital: boolean;
  canBook: boolean; // may see and answer bookings
  openWorkspace: (id: string) => void;
  stats: Stats | null;

  tab: PartnerTab;
  setTab: (tab: PartnerTab) => void;
  segment: BookingSegment;
  setSegment: (segment: BookingSegment) => void;

  refresh: (silent?: boolean) => Promise<void>;
  version: number; // changes when lists have to load again
  cache: React.RefObject<Map<string, Page>>;

  // Each returns the new booking, or null after showing why it failed
  confirmBooking: (b: Booking) => Promise<Booking | null>;
  declineBooking: (b: Booking, reason: string) => Promise<Booking | null>;
  rescheduleBooking: (b: Booking, slot: Date) => Promise<Booking | null>;

  code: string;
  setCode: (code: string) => void;
  match: Match | null; // the verified code
  verifyCode: () => Promise<ApiError | null>;
  rejectMatch: () => Promise<void>;
  applyDiscount: (serviceId: string, bill: number) => Promise<DiscountRecord | null>;
  applied: DiscountRecord | null;

  toast: Toast | null;
  showToast: (message: string) => void;
  showError: (e: unknown) => void;
};

const Ctx = createContext<PartnerStore | null>(null);

export function usePartner() {
  const store = useContext(Ctx);
  if (!store) throw new Error('usePartner must be used inside PartnerProvider');
  return store;
}

export const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
export const savedOn = (bill: number, pct: number) => Math.round((bill * pct) / 100); // same rounding as the server
export const firstName = (name: string) => name.replace(/^(dr|mr|mrs|ms)\.?\s+/i, '').split(' ')[0];

// `renderBlocked` draws the screen shown while there is no workspace to open
export function PartnerProvider({ children, renderBlocked }: {
  children: React.ReactNode;
  renderBlocked: (state: { loading: boolean; error: ApiError | null; retry: () => void }) => React.ReactNode;
}) {
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [currentId, setCurrentId] = useState('');
  const [stats, setStats] = useState<{ id: string; stats: Stats } | null>(null);
  const [version, setVersion] = useState(0);
  const cache = useRef(new Map<string, Page>());

  const [tab, setTab] = useState<PartnerTab>('home');
  const [segment, setSegment] = useState<BookingSegment>('requested');
  const [code, setCodeState] = useState('');
  const [match, setMatch] = useState<Match | null>(null);
  const [applied, setApplied] = useState<DiscountRecord | null>(null);

  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastFor = useCallback((next: Toast) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(next);
    toastTimer.current = setTimeout(() => setToast(null), next.error ? 3600 : 2600);
  }, []);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [list, last] = await Promise.all([fetchWorkspaces(), SecureStore.getItemAsync(LAST_WORKSPACE_KEY).catch(() => null)]);
      setCurrentId((id) => id || last || '');
      setWorkspaces(list);
      return list;
    } catch (e) {
      setLoadError(e as ApiError);
      return [];
    }
  }, []);
  // Partner notifications are registered here, where we know the person is a partner
  useEffect(() => {
    load().then((list) => {
      if (list.length) import('../../services/pushNotifications').then((m) => m.registerPartnerPush()).catch(() => {});
    });
  }, [load]);

  const biz = workspaces?.find((w) => w.id === currentId) || workspaces?.[0];
  const bizId = biz?.id || '';
  const openId = useRef('');
  openId.current = bizId;

  const refresh = useCallback(async (silent = false) => {
    const id = openId.current;
    if (!id) return;
    setVersion((v) => v + 1);
    try {
      const data = await partnerApi('get', `/${id}`);
      const fresh = toWorkspace(data.business, data.me);
      setWorkspaces((list) => list && list.map((w) => (w.id === id ? fresh : w)));
      setStats({ id, stats: data.stats });
    } catch (e) {
      const error = e as ApiError;
      if (error.code === 'NO_ACCESS') { cache.current.clear(); load(); } // removed from the team
      else if (!silent) toastFor({ message: error.message, error: true });
    }
  }, [load, toastFor]);

  const value = useMemo<PartnerStore | null>(() => {
    if (!workspaces || !biz) return null;
    const showToast = (message: string) => toastFor({ message });
    const showError = (e: unknown) => toastFor({ message: (e as ApiError)?.message || 'Something went wrong. Please try again.', error: true });

    const act = async (b: Booking, action: string, body: object, done: (next: Booking) => string) => {
      try {
        const next = toBooking(await partnerApi('post', `/${biz.id}/bookings/${b.id}/${action}`, body));
        showToast(done(next));
        refresh();
        return next;
      } catch (e) {
        showError(e);
        if ((e as ApiError).code === 'BOOKING_CHANGED') refresh(); // someone else was faster
        return null;
      }
    };

    return {
      workspaces, biz,
      isHospital: biz.type === 'hospital',
      canBook: biz.type === 'hospital' && biz.me.access !== 'verify',
      openWorkspace: (id) => {
        const next = workspaces.find((w) => w.id === id);
        if (!next) return;
        SecureStore.setItemAsync(LAST_WORKSPACE_KEY, id).catch(() => {});
        setCurrentId(id);
        setTab('home');
        setSegment('requested');
        setCodeState('');
        setMatch(null);
      },
      stats: stats && stats.id === biz.id ? stats.stats : null,
      tab, setTab, segment, setSegment,
      refresh, version, cache,

      confirmBooking: (b) => act(b, 'confirm', {}, () => `${b.no} confirmed · ${firstName(b.name)} notified on AnytimeHelp`),
      declineBooking: (b, reason) => act(b, 'decline', { reason }, () => `${b.no} declined · patient notified`),
      rescheduleBooking: (b, slot) => act(b, 'reschedule', { slot: slot.toISOString() }, () => `Rescheduled to ${slotText(slot)} · patient notified`),

      code,
      setCode: (next) => { setCodeState(next); setMatch(null); },
      match,
      verifyCode: async () => {
        try {
          setMatch(toMatch(await partnerApi('post', `/${biz.id}/verify`, { code })));
          return null;
        } catch (e) { return e as ApiError; }
      },
      rejectMatch: async () => {
        const wrong = match?.code;
        setCodeState('');
        try {
          if (wrong) await partnerApi('post', `/${biz.id}/verify/mismatch`, { code: wrong });
          showToast('Not applied. Ask the customer to contact AnytimeHelp support.');
        } catch (e) { showError(e); }
      },
      applyDiscount: async (serviceId, bill) => {
        if (!match) return null;
        try {
          const record = toRecord(await partnerApi('post', `/${biz.id}/discounts`, { code: match.code, service_id: serviceId, bill }));
          setApplied(record);
          refresh();
          return record;
        } catch (e) {
          // A retry after a lost connection: the first try may have gone through
          if ((e as ApiError).code === 'CODE_USED') toastFor({ message: 'This code has already been used. Check Customers for the record.', error: true });
          else showError(e);
          return null;
        }
      },
      applied,
      toast, showToast, showError,
    };
  }, [workspaces, biz, stats, tab, segment, refresh, version, code, match, applied, toast, toastFor]);

  if (!value) {
    return <>{renderBlocked({ loading: !workspaces && !loadError, error: loadError, retry: load })}</>;
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// A paged list of the open workspace, e.g. usePartnerList('/bookings?status=past', toBooking).
// Shows what was loaded last time while it loads again. path null = don't load.
export function usePartnerList<T extends { id: string }>(path: string | null, map: (raw: any) => T) {
  const { biz, version, cache } = usePartner();
  const url = path === null ? null : `/${biz.id}${path}`;
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<{ url: string; message: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(async (page: number): Promise<Page> => {
    const data = await partnerApi('get', `${url}${url!.includes('?') ? '&' : '?'}page=${page}`);
    return { items: data.items.map(map), page, hasMore: data.has_more };
  }, [url, map]);

  useEffect(() => {
    if (!url) return;
    let stale = false;
    (async () => {
      try {
        // Load again as many pages as are on screen
        const pages = cache.current.get(url)?.page || 1;
        let all = await fetchPage(1);
        while (all.hasMore && all.page < pages) {
          const next = await fetchPage(all.page + 1);
          all = { ...next, items: [...all.items, ...next.items] };
        }
        if (stale) return;
        cache.current.set(url, all);
        setFailed(null);
        redraw((n) => n + 1);
      } catch (e) {
        if (!stale) setFailed({ url, message: (e as ApiError).message });
      }
    })();
    return () => { stale = true; };
  }, [url, version, fetchPage, cache]);

  const loaded = url ? cache.current.get(url) : undefined;
  const loadMore = async () => {
    if (!url || !loaded?.hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchPage(loaded.page + 1);
      const known = new Set(loaded.items.map((x) => x.id));
      cache.current.set(url, { ...next, items: [...loaded.items, ...next.items.filter((x) => !known.has(x.id))] });
    } catch (e) {
      setFailed({ url, message: (e as ApiError).message });
    }
    setLoadingMore(false);
  };
  return {
    items: (loaded?.items || []) as T[],
    loading: !!url && !loaded && failed?.url !== url,
    error: !loaded && failed && failed.url === url ? failed.message : '',
    hasMore: !!loaded?.hasMore, loadMore, loadingMore,
  };
}

// One booking or record. `setItem` shows the answer of an action straight away.
export function usePartnerItem<T extends { id: string }>(path: string, map: (raw: any) => T, first: T | null = null) {
  const { biz, version } = usePartner();
  const url = `/${biz.id}${path}`;
  const [item, setItem] = useState<T | null>(first);
  const [error, setError] = useState('');
  useEffect(() => {
    let stale = false;
    partnerApi('get', url)
      .then((raw) => { if (!stale) { setItem(map(raw)); setError(''); } })
      .catch((e) => { if (!stale) setError((e as ApiError).message); });
    return () => { stale = true; };
  }, [url, version, map]);
  return { item, setItem, error: item ? '' : error, loading: !item && !error };
}
