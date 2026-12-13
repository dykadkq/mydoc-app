import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

export type Loaded<T> = {
  data: T | undefined;
  /** Previous result for layout only (e.g. the date strip while the hours change). */
  previous: T | undefined;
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
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], opts: { focus?: boolean; key?: string } = {}): Loaded<T> {
  // Only expose actionable data for the selected key, even on the render before the effect runs.
  const key = opts.key;
  const [resolvedKey, setResolvedKey] = useState(key);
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
    // A new key is already loading synchronously below. Avoid an extra render per doctor.
    if (mode === 'load' && key === undefined) setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const v = await fnRef.current();
      if (my !== seq.current) return;
      setData(v);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      if (key !== undefined) setData(undefined);
      setError(e);
    } finally {
      if (my === seq.current) {
        setResolvedKey(key);
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [key]);

  useEffect(() => {
    void run('load');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, ...deps]);

  // A key change already loads above. Keep the focus callback stable when switching family cards.
  const onReturn = useRef(run);
  onReturn.current = run;
  useFocusEffect(
    useCallback(() => {
      if (!opts.focus) return;
      if (mounted.current) void onReturn.current('quiet');
      mounted.current = true;
    }, [opts.focus]),
  );

  const current = resolvedKey === key;
  return {
    data: current ? data : undefined,
    previous: data,
    error: current ? error : null,
    loading: !current || (loading && data === undefined),
    refreshing,
    refresh: () => run('refresh'),
    reload: () => run('quiet'),
    set: setData,
  };
}
