/**
 * The four-digit sign-in code: the keypad, the lock that asks for it, and the screen where the user makes it up.
 * Both screens lie over the app instead of being routes, so they never race the navigation after a sign-in.
 */
import * as Haptics from 'expo-haptics';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tr } from '@/i18n';
import { biometricKind, biometricLabel, checkBiometrics, type BiometricKind } from '@/lib/biometrics';
import { clearCache } from '@/lib/cache';
import { firstName } from '@/lib/format';
import { PIN_TRIES, useApp } from '@/state/app';
import { BrandMark } from '@/ui/brand';
import { Button, Icon, Txt, useToast } from '@/ui/kit';
import { FadeIn, Tap, transition, useMotion, useMotionTarget } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export const PIN_LENGTH = 4;

/** 1111, 1234, 9876: guessed first, so not accepted. */
export function weakPin(pin: string): boolean {
  const d = pin.split('').map(Number);
  const same = d.every((x) => x === d[0]);
  const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  return same || up || down;
}

function Dot({ filled }: { filled: boolean }) {
  const t = useTheme();
  const v = useMotionTarget(filled ? 1 : 0, 150);
  return (
    <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: t.c.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: t.c.primary, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }} />
    </View>
  );
}

function Key({ children, onPress, label }: { children: ReactNode; onPress?: () => void; label: string }) {
  const t = useTheme();
  return (
    <Tap
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.9}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: onPress ? t.c.surface : 'transparent' }}
    >
      {children}
    </Tap>
  );
}

/**
 * Dots and a keypad. `onDone` gets the full code and answers whether it was taken; a refused code shakes the dots
 * and clears them, so the user simply types again.
 */
export function PinPad({ title, subtitle, error, onDone, footer }: { title: string; subtitle?: string; error?: string | null; onDone: (pin: string) => Promise<boolean>; footer?: ReactNode }) {
  const t = useTheme();
  const level = useMotion();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const shake = useAnimatedValue(0);
  const translateX = shake.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: [0, 9, -8, 5, -3, 0] });

  const refuse = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    if (level !== 'full') return setPin('');
    shake.setValue(0);
    transition(shake, 1, 260, Easing.linear).start(() => setPin(''));
  };

  const press = (digit: string) => {
    if (busy || pin.length >= PIN_LENGTH) return;
    void Haptics.selectionAsync().catch(() => {});
    const next = pin + digit;
    setPin(next);
    if (next.length < PIN_LENGTH) return;
    setBusy(true);
    // A short beat so the last dot is seen filling before the answer.
    setTimeout(() => {
      void onDone(next)
        .then((ok) => (ok ? setPin('') : refuse()))
        .finally(() => setBusy(false));
    }, 120);
  };

  const erase = () => {
    if (busy) return;
    setPin((p) => p.slice(0, -1));
  };

  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
      <FadeIn style={{ alignItems: 'center' }}>
        <BrandMark size={56} />
        <Txt v="title" center style={{ marginTop: 18 }}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="caption" center style={{ marginTop: 6, maxWidth: 300 }}>
            {subtitle}
          </Txt>
        ) : null}
      </FadeIn>
      <Animated.View style={{ flexDirection: 'row', gap: 18, marginTop: 28, transform: level === 'full' ? [{ translateX }] : undefined }}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <Dot key={i} filled={i < pin.length} />
        ))}
      </Animated.View>
      <Txt v="caption" center color={t.c.red} style={{ marginTop: 14, minHeight: 36, maxWidth: 300 }}>
        {error ?? ''}
      </Txt>
      <FadeIn delay={120} style={{ gap: 14, marginTop: 6 }}>
        {rows.map((r) => (
          <View key={r[0]} style={{ flexDirection: 'row', gap: 22 }}>
            {r.map((d) => (
              <Key key={d} label={d} onPress={() => press(d)}>
                <Txt v="title" style={{ fontSize: 28 }}>
                  {d}
                </Txt>
              </Key>
            ))}
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 22 }}>
          <Key label="">
            <View />
          </Key>
          <Key label="0" onPress={() => press('0')}>
            <Txt v="title" style={{ fontSize: 28 }}>
              0
            </Txt>
          </Key>
          <Key label={tr('Стереть')} onPress={pin.length ? erase : undefined}>
            <Icon name="backspace-outline" size={26} color={pin.length ? t.c.graphite : t.c.mist} />
          </Key>
        </View>
      </FadeIn>
      {footer ? <View style={{ marginTop: 18 }}>{footer}</View> : null}
    </View>
  );
}

function Overlay({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  // accessibilityViewIsModal: VoiceOver reads only the code screen, not the app underneath it.
  return <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 12, zIndex: 100, elevation: 100 }]}>{children}</View>;
}

/** Shown over the app when it opens or comes back after a while: the code, or a fresh sign-in. */
export function LockScreen() {
  const { session, unlock, signOut, prefs, unlockByBiometrics } = useApp();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [bio, setBio] = useState<BiometricKind | null>(null);
  const forgot = async () => {
    clearCache();
    await signOut();
  };
  const byBio = async () => {
    if (await checkBiometrics()) unlockByBiometrics();
  };
  // With Face ID or a fingerprint turned on in Settings, the phone asks right away; the keypad stays for a fallback.
  useEffect(() => {
    if (!prefs.biometrics) return;
    let live = true;
    void biometricKind().then((k) => {
      if (!live) return;
      setBio(k);
      if (k) void byBio();
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.biometrics]);
  return (
    <Overlay>
      <PinPad
        title={tr('Введите код')}
        // «Ахметова Динара» greets Динара; a name that is not a person's («Руководитель демо-клиник») greets nobody.
        subtitle={
          session?.name && /^[А-ЯЁA-Z]/.test(firstName(session.name))
            ? tr('{0}, это вы? Код вы придумали при входе.', firstName(session.name))
            : tr('Код вы придумали при входе.')
        }
        error={error}
        onDone={async (pin) => {
          const r = await unlock(pin);
          if (r.ok) return true;
          if (r.signedOut) {
            clearCache();
            toast(tr('Код введён неверно {0} раз. Войдите снова по номеру телефона.', PIN_TRIES), { error: true });
            return true;
          }
          setError(tr('Неверный код. Осталось попыток: {0}', r.left));
          return false;
        }}
        footer={
          <View style={{ gap: 8 }}>
            {bio ? <Button title={tr('Войти: {0}', biometricLabel(bio))} variant="tint" size="md" icon={bio === 'face' ? 'scan-outline' : 'finger-print-outline'} onPress={() => void byBio()} /> : null}
            <Button title={tr('Забыли код? Войти заново')} variant="ghost" size="md" onPress={() => void forgot()} />
          </View>
        }
      />
    </Overlay>
  );
}

/** Making up the code: after a sign-in to one's own account, or from Profile to change it. */
export function PinSetup() {
  const { pinPrompt, setPinPrompt, setPin } = useApp();
  const toast = useToast();
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => setPinPrompt(null);
  return (
    <Overlay>
      <PinPad
        key={first ? 'again' : 'first'}
        title={first ? tr('Повторите код') : pinPrompt === 'change' ? tr('Новый код для входа') : tr('Придумайте код для входа')}
        subtitle={first ? undefined : tr('Четыре цифры. Дальше приложение будет открываться по ним, без кода из WhatsApp.')}
        error={error}
        onDone={async (pin) => {
          if (!first) {
            if (weakPin(pin)) {
              setError(tr('Слишком простой код. Не берите одинаковые цифры или цифры подряд.'));
              return false;
            }
            setError(null);
            setFirst(pin);
            return true;
          }
          if (pin !== first) {
            setFirst(null);
            setError(tr('Коды не совпали. Придумайте код ещё раз.'));
            return false;
          }
          await setPin(pin);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          toast(tr('Код сохранён. В следующий раз войдёте по нему.'));
          close();
          return true;
        }}
        footer={<Button title={pinPrompt === 'change' ? tr('Отмена') : tr('Не сейчас')} variant="ghost" size="md" onPress={close} />}
      />
    </Overlay>
  );
}

/**
 * Settings → «Сменить код» or «Выключить код»: the current code first, so a phone left unlocked on a table cannot have
 * its code changed or removed. Wrong tries count together with the lock screen's.
 */
export function PinConfirm() {
  const { pinPrompt, setPinPrompt, checkPin, setPin, setPrefs } = useApp();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const off = pinPrompt === 'confirm-off';
  return (
    <Overlay>
      <PinPad
        title={tr('Введите текущий код')}
        subtitle={off ? tr('Чтобы выключить код для входа') : tr('Чтобы сменить код для входа')}
        error={error}
        onDone={async (pin) => {
          const r = await checkPin(pin);
          if (r.signedOut) {
            clearCache();
            toast(tr('Код введён неверно {0} раз. Войдите снова по номеру телефона.', PIN_TRIES), { error: true });
            return true;
          }
          if (!r.ok) {
            setError(tr('Неверный код. Осталось попыток: {0}', r.left));
            return false;
          }
          if (off) {
            await setPin(null);
            setPrefs({ biometrics: false });
            toast(tr('Код выключен'));
            setPinPrompt(null);
          } else setPinPrompt('change');
          return true;
        }}
        footer={<Button title={tr('Отмена')} variant="ghost" size="md" onPress={() => setPinPrompt(null)} />}
      />
    </Overlay>
  );
}
