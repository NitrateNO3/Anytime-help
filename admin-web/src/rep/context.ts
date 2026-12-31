import { createContext, useContext } from 'react';
import type { RepProfile } from './types';

// Shared by every Representative page: who is signed in, and the overdue count
// shown on the Complaints menu item.
export type RepContextValue = {
  me: RepProfile | null;
  setMe: (p: RepProfile) => void;
  overdue: number;
  setOverdue: (n: number) => void;
};

export const RepContext = createContext<RepContextValue | null>(null);

export const useRep = () => {
  const v = useContext(RepContext);
  if (!v) throw new Error('useRep must be used inside RepLayout');
  return v;
};
