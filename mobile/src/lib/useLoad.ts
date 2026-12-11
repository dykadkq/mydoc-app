import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

export type Loaded<T> = {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  refreshing: boolean;
  /** Pull-to-refresh: keeps the data on screen while loading. */
  refresh: () => Promise<void>;
  /** Quiet reload, e.g. after an action on the screen. */
  reload: () => Promise<void>;
  set: (v: T) => void;
};

/**
 * Loads data for a screen and reloads it when `deps` change. A late answer to an older request is dropped,
 * so a quick change of filters never shows stale data.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], opts: { focus?: boolean } = {}): Loaded<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const mounted = useRef(false);

  const run = useCallback(async (mode: 'load' | 'refresh' | 'quiet') => {
    const my = ++seq.current;
    if (mode === 'load') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const v = await fnRef.current();
      if (my !== seq.current) return;
      setData(v);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      setError(e);
    } finally {
      if (my === seq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void run('load');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  // Coming back to a screen (a tab, or after a pushed screen closes) refreshes it quietly.
  useFocusEffect(
    useCallback(() => {
      if (!opts.focus) return;
      if (mounted.current) void run('quiet');
      mounted.current = true;
    }, [opts.focus, run]),
  );

  return {
    data,
    error,
    loading: loading && data === undefined,
    refreshing,
    refresh: () => run('refresh'),
    reload: () => run('quiet'),
    set: setData,
  };
}
