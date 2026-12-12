/** Who is signed in, the interface settings and the gateway client, shared by every screen. */
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState as PhoneAppState, useColorScheme } from 'react-native';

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
/**
 * The user's own four-digit code for this phone. It lives in the phone's secure storage (Keychain, Android
 * Keystore) and is never sent anywhere: it unlocks the session already on the phone, the gateway knows nothing of it.
 */
const PIN_KEY = 'mydoc.pin';
/** Back from the background after this long, the app asks for the code again. */
const LOCK_AFTER_MS = 2 * 60_000;
/** Wrong codes in a row before the app signs out; the way back is a WhatsApp code or the password. */
export const PIN_TRIES = 5;

export type PinPrompt = 'setup' | 'change' | null;
export type UnlockResult = { ok: boolean; left: number; signedOut: boolean };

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
  /** The sign-in code: whether one is set, whether the app is locked now, and the screen that sets it. */
  hasPin: boolean;
  locked: boolean;
  unlock: (pin: string) => Promise<UnlockResult>;
  setPin: (pin: string | null) => Promise<void>;
  pinPrompt: PinPrompt;
  setPinPrompt: (p: PinPrompt) => void;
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
  const [hasPin, setHasPin] = useState(false);
  const [locked, setLocked] = useState(false);
  const [pinPrompt, setPinPrompt] = useState<PinPrompt>(null);
  const wrong = useRef(0);
  const scheme = useColorScheme();

  // The language is read by tr() during render, so it is set before the children render.
  setLang(prefs.lang);
  api.token = session?.token ?? null;

  useEffect(() => {
    (async () => {
      const [s, p, pin] = await Promise.all([
        readJson<SessionDto>(SESSION_KEY),
        readJson<Partial<Prefs>>(PREFS_KEY),
        SecureStore.getItemAsync(PIN_KEY).catch(() => null),
      ]);
      if (p) setPrefsState({ ...DEFAULT_PREFS, ...p });
      setHasPin(!!pin);
      if (s && new Date(s.expiresAt).getTime() > Date.now()) {
        api.token = s.token;
        setSession(s);
        // Someone's own account opens with their code; test accounts and guests have nothing to protect.
        if (pin && !s.guest) setLocked(true);
      }
      setReady(true);
    })();
  }, [api]);

  // Locks again after a while in the background. Refs keep the listener current without re-subscribing.
  const lockable = useRef(false);
  lockable.current = !!session && !session.guest && hasPin;
  useEffect(() => {
    let hiddenAt: number | null = null;
    const sub = PhoneAppState.addEventListener('change', (state) => {
      if (state === 'background') hiddenAt = Date.now();
      else if (state === 'active' && hiddenAt !== null) {
        if (Date.now() - hiddenAt >= LOCK_AFTER_MS && lockable.current) setLocked(true);
        hiddenAt = null;
      }
    });
    return () => sub.remove();
  }, []);

  const signOut = useCallback(async () => {
    api.token = null;
    setSession(null);
    setLocked(false);
    setPinPrompt(null);
    setHasPin(false);
    wrong.current = 0;
    // The code belonged to this account on this phone: the next person sets their own.
    await Promise.all([writeJson(SESSION_KEY, null), SecureStore.deleteItemAsync(PIN_KEY).catch(() => {})]);
  }, [api]);

  const unlock = useCallback(
    async (pin: string): Promise<UnlockResult> => {
      const saved = await SecureStore.getItemAsync(PIN_KEY).catch(() => null);
      if (saved && pin === saved) {
        wrong.current = 0;
        setLocked(false);
        return { ok: true, left: PIN_TRIES, signedOut: false };
      }
      wrong.current += 1;
      if (wrong.current >= PIN_TRIES) {
        await signOut();
        return { ok: false, left: 0, signedOut: true };
      }
      return { ok: false, left: PIN_TRIES - wrong.current, signedOut: false };
    },
    [signOut],
  );

  const setPin = useCallback(async (pin: string | null) => {
    if (pin) await SecureStore.setItemAsync(PIN_KEY, pin);
    else await SecureStore.deleteItemAsync(PIN_KEY).catch(() => {});
    wrong.current = 0;
    setHasPin(!!pin);
  }, []);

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
    () => ({ api, ready, session, meta, prefs, setPrefs, signIn, signOut, loadMeta, tick, bump, hasPin, locked, unlock, setPin, pinPrompt, setPinPrompt }),
    [api, ready, session, meta, prefs, setPrefs, signIn, signOut, loadMeta, tick, bump, hasPin, locked, unlock, setPin, pinPrompt],
  );

  return (
    <AppContext.Provider value={value}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </AppContext.Provider>
  );
}
