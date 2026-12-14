// Overdue count shown as the red badge on the Complaints tab. Home and the
// Complaints screen update it whenever they load fresh numbers.
import { useEffect, useState } from 'react';

let overdue = 0;
const listeners = new Set<(n: number) => void>();

export const setOverdueBadge = (n: number) => {
  overdue = Math.max(0, n || 0);
  listeners.forEach(fn => fn(overdue));
};

export const useOverdueBadge = () => {
  const [n, setN] = useState(overdue);
  useEffect(() => {
    listeners.add(setN);
    return () => { listeners.delete(setN); };
  }, []);
  return n;
};
