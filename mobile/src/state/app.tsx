/** Who is signed in, the interface settings and the gateway client, shared by every screen. */
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { Api } from '@/api/client';
import type { Meta, SessionDto } from '@/api/types';
import { setLang, type Lang } from '@/i18n';
import { makeTheme, ThemeContext } from '@/ui/theme';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type Prefs = { lang: Lang; theme: ThemeChoice; reminders: boolean };

// Reminders start off: they need the phone's permission, asked when the user turns them on.
const DEFAULT_PREFS: Prefs = { lang: 'ru', theme: 'system', reminders: false };
const SESSION_KEY = 'mydoc.session';
const PREFS_KEY = 'mydoc.prefs';

type AppState = {
  api: Api;
  ready: boolean;
  session: SessionDto | null;
  meta: Meta | null;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  signIn: (s: SessionDto) => Promise<void>;
  signOut: () => Promise<void>;
  loadMeta: () => Promise<Meta | null>;
  /** Bumped after a booking, a cancel or a move, so lists on other screens reload. */
  tick: number;
  bump: () => void;
};

const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(AppContext);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await SecureStore.getItemAsync(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown) {
  try {
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, JSON.stringify(value));
  } catch {
    // Keychain unavailable (rare): the app still works, it just asks to sign in next time.
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const api = useRef(new Api()).current;
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<SessionDto | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [tick, setTick] = useState(0);
  const scheme = useColorScheme();

  // The language is read by tr() during render, so it is set before the children render.
  setLang(prefs.lang);
  api.token = session?.token ?? null;

  useEffect(() => {
    (async () => {
      const [s, p] = await Promise.all([readJson<SessionDto>(SESSION_KEY), readJson<Partial<Prefs>>(PREFS_KEY)]);
      if (p) setPrefsState({ ...DEFAULT_PREFS, ...p });
      if (s && new Date(s.expiresAt).getTime() > Date.now()) {
        api.token = s.token;
        setSession(s);
      }
      setReady(true);
    })();
  }, [api]);

  const signOut = useCallback(async () => {
    api.token = null;
    setSession(null);
    await writeJson(SESSION_KEY, null);
  }, [api]);

  useEffect(() => {
    api.onExpired = () => void signOut();
  }, [api, signOut]);

  const signIn = useCallback(
    async (s: SessionDto) => {
      api.token = s.token;
      setSession(s);
      await writeJson(SESSION_KEY, s);
    },
    [api],
  );

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((old) => {
      const next = { ...old, ...p };
      void writeJson(PREFS_KEY, next);
      return next;
    });
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const m = await api.get<Meta>('/meta');
      setMeta(m);
      return m;
    } catch {
      return null;
    }
  }, [api]);

  const bump = useCallback(() => setTick((t) => t + 1), []);

  const isDark = prefs.theme === 'system' ? scheme === 'dark' : prefs.theme === 'dark';
  const theme = useMemo(() => makeTheme(isDark, prefs.lang), [isDark, prefs.lang]);

  const value = useMemo<AppState>(
    () => ({ api, ready, session, meta, prefs, setPrefs, signIn, signOut, loadMeta, tick, bump }),
    [api, ready, session, meta, prefs, setPrefs, signIn, signOut, loadMeta, tick, bump],
  );

  return (
    <AppContext.Provider value={value}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </AppContext.Provider>
  );
}
