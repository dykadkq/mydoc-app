import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { errorText } from '@/api/client';
import type { Appointment } from '@/api/types';
import { useApp } from '@/state/app';
import { daysBetween } from './format';

/** `called`: invited into the room; `skipped`: did not come when called. Both are the queue's own marks, not MyDoc's. */
export type QueueState = 'waiting' | 'here' | 'called' | 'skipped' | 'done';
export type PatientLine = {
  state: QueueState; room: string; delay: number; ahead: number; totalBefore: number;
  expected: string; minutes: number; nextDay: boolean; preview: boolean;
};
export type DoctorLine = {
  visits: { id: number; state: QueueState }[]; room: string; delay: number; preview: boolean;
};
export const patientLinePath = (a: Appointment) => `/patient/clinics/${a.clinicId}/queue/${a.id}`;
export const clinicToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
export function inQueue(a: Appointment, demo: boolean) {
  const days = daysBetween(clinicToday(), a.date);
  return !a.outage && ['waiting', 'confirmed', 'prepaid'].includes(a.status) && days >= 0 && days <= (demo ? 7 : 0);
}

// One request at a time, only on the focused screen. Never reuse a response for a different account or date.
export function useQueue<T>(path: string | null, ms: number) {
  const { api, session, locked } = useApp();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ path: string; session: typeof session; data?: T; error?: string }>();
  const refresh = useCallback(() => setRevision(x => x + 1), []);
  useFocusEffect(useCallback(() => {
    if (!path || !session || locked) return;
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function update() {
      clearTimeout(timer);
      if (stopped || busy || AppState.currentState !== 'active' || !path) return;
      busy = true;
      try {
        const data = await api.get<T>(path);
        if (!stopped) setResult({ path, session, data });
      } catch (e) {
        if (!stopped) setResult({ path, session, error: errorText(e) });
      } finally {
        busy = false;
        if (!stopped && AppState.currentState === 'active' && ms) timer = setTimeout(update, ms);
      }
    }
    void update();
    const sub = AppState.addEventListener('change', () => void update());
    return () => { stopped = true; clearTimeout(timer); sub.remove(); };
  }, [api, path, session, revision, ms, locked]));
  const current = result && result.path === path && result.session === session && !locked ? result : undefined;
  return { data: current?.data, error: current?.error, refresh };
}
