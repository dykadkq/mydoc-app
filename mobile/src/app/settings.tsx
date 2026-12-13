import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';

import { tr } from '@/i18n';
import { biometricKind, biometricLabel, checkBiometrics, type BiometricKind } from '@/lib/biometrics';
import { clearCache } from '@/lib/cache';
import { disableReminders, enableReminders } from '@/lib/reminders';
import { useApp, type Prefs, type TextSize, type ThemeChoice } from '@/state/app';
import { ask, Card, Divider, ListRow, Screen, Section, Segmented, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

/** Everything the user can tune: look, notifications, the sign-in code and data. */
export default function Settings() {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { session, prefs, setPrefs, hasPin, setPin, setPinPrompt } = useApp();
  const [bio, setBio] = useState<BiometricKind | null>(null);
  useEffect(() => {
    void biometricKind().then(setBio);
  }, []);
  const account = !!session && session.role !== 'guest';
  const sw = (value: boolean, onChange: (v: boolean) => void) => (
    <Switch value={value} onValueChange={onChange} trackColor={{ true: t.c.primary, false: t.c.line }} thumbColor="#fff" />
  );

  const toggleReminders = async (on: boolean) => {
    if (on) {
      if (!(await enableReminders())) return toast(tr('Разрешите уведомления в настройках телефона'), { error: true });
      setPrefs({ reminders: true });
      toast(tr('Напомним накануне в 19:00 и за 2 часа до приёма.'));
    } else {
      await disableReminders();
      setPrefs({ reminders: false });
    }
  };

  /**
   * Changing or switching off the code needs the current one first, or Face ID / a fingerprint when it is turned on.
   * The code itself is asked on PinConfirm, over the app.
   */
  const confirmThen = async (what: 'change' | 'off') => {
    if (prefs.biometrics && bio && (await checkBiometrics())) {
      if (what === 'change') return setPinPrompt('change');
      await setPin(null);
      setPrefs({ biometrics: false });
      return toast(tr('Код выключен'));
    }
    setPinPrompt(what === 'change' ? 'confirm-change' : 'confirm-off');
  };

  const toggleBio = async (on: boolean) => {
    if (!on) return setPrefs({ biometrics: false });
    // The phone checks the face or finger once now, so a wrong setup shows up here and not at the lock screen.
    if (await checkBiometrics()) {
      setPrefs({ biometrics: true });
      toast(tr('Готово: приложение откроется по {0}', bio ? biometricLabel(bio) : ''));
    }
  };

  return (
    <Screen title={tr('Настройки')} back>
      <Section title={tr('Оформление')} style={{ marginTop: 4 }} />
      <Card padding={14}>
        <Txt v="small" style={{ marginBottom: 8 }}>
          {tr('Язык')}
        </Txt>
        <Segmented
          options={[
            { key: 'ru', label: 'Русский' },
            { key: 'kk', label: 'Қазақша' },
          ]}
          value={prefs.lang}
          onChange={(lang) => setPrefs({ lang })}
        />
        <Txt v="small" style={{ marginTop: 16, marginBottom: 8 }}>
          {tr('Тема')}
        </Txt>
        <Segmented<ThemeChoice>
          options={[
            { key: 'system', label: tr('Как в системе') },
            { key: 'light', label: tr('Светлая') },
            { key: 'dark', label: tr('Тёмная') },
          ]}
          value={prefs.theme}
          onChange={(theme) => setPrefs({ theme })}
        />
        <Txt v="small" style={{ marginTop: 16, marginBottom: 8 }}>
          {tr('Размер текста')}
        </Txt>
        <Segmented<TextSize>
          options={[
            { key: 'normal', label: tr('Обычный') },
            { key: 'large', label: tr('Крупнее') },
            { key: 'xl', label: tr('Крупный') },
          ]}
          value={prefs.textSize}
          onChange={(textSize) => setPrefs({ textSize })}
        />
        <Txt v="caption" style={{ marginTop: 10 }}>
          {tr('Так будет выглядеть текст заключений и расписания.')}
        </Txt>
        <Divider />
        <ListRow icon="leaf-outline" title={tr('Меньше движения')} subtitle={tr('Экраны сменяются без анимации')} right={sw(prefs.calm, (calm) => setPrefs({ calm }))} />
      </Card>

      {session?.role === 'patient' ? (
        <>
          <Section title={tr('Уведомления')} />
          <Card padding={6}>
            <ListRow icon="alarm-outline" title={tr('Напоминания о приёме')} subtitle={tr('Накануне в 19:00 и за 2 часа')} right={sw(prefs.reminders, toggleReminders)} />
          </Card>
        </>
      ) : null}

      {account ? (
        <>
          <Section title={tr('Безопасность')} />
          <Card padding={6}>
            <ListRow
              icon="keypad-outline"
              title={hasPin ? tr('Сменить код для входа') : tr('Придумать код для входа')}
              subtitle={hasPin ? tr('Код включён: приложение открывается по нему') : tr('Четыре цифры вместо кода из WhatsApp')}
              onPress={() => void (hasPin ? confirmThen('change') : setPinPrompt('setup'))}
              tint={[t.c.primaryTint, t.c.primaryInk]}
            />
            {hasPin && bio ? (
              <ListRow
                icon={bio === 'face' ? 'scan-outline' : 'finger-print-outline'}
                title={bio === 'face' ? tr('Входить по Face ID') : tr('Входить по отпечатку')}
                subtitle={tr('Код останется на случай, если не сработает')}
                right={sw(prefs.biometrics, toggleBio)}
              />
            ) : null}
            {hasPin ? (
              <>
                <Txt v="small" style={{ marginTop: 10, marginBottom: 8, marginLeft: 10 }}>
                  {tr('Спрашивать код после фона')}
                </Txt>
                <View style={{ marginHorizontal: 8, marginBottom: 4 }}>
                <Segmented<`${Prefs['lockAfter']}`>
                  options={[
                    { key: '0', label: tr('Сразу') },
                    { key: '1', label: tr('1 мин') },
                    { key: '2', label: tr('2 мин') },
                    { key: '5', label: tr('5 мин') },
                  ]}
                  value={`${prefs.lockAfter}`}
                  onChange={(k) => setPrefs({ lockAfter: Number(k) as Prefs['lockAfter'] })}
                />
                </View>
                <ListRow
                  icon="lock-open-outline"
                  title={tr('Выключить код')}
                  danger
                  onPress={async () => {
                    if (!(await ask(tr('Выключить код для входа?'), tr('Приложение будет открываться без кода, пока вы не выйдете.'), tr('Выключить'), true))) return;
                    await confirmThen('off');
                  }}
                />
              </>
            ) : null}
          </Card>
        </>
      ) : null}

      <Section title={tr('Данные')} />
      <Card padding={6}>
        <ListRow icon="shield-checkmark-outline" title={tr('Политика конфиденциальности')} subtitle={tr('Что приложение хранит и кому передаёт')} onPress={() => router.push('/privacy')} tint={[t.c.emeraldTint, t.c.emeraldInk]} />
        <ListRow
          icon="trash-outline"
          title={tr('Очистить кэш')}
          subtitle={tr('Списки загрузятся заново из клиники')}
          onPress={() => {
            clearCache();
            toast(tr('Кэш очищен'));
          }}
        />
      </Card>
      <Txt v="small" center style={{ marginTop: 20 }}>
        {tr('Версия {0}', Constants.expoConfig?.version ?? '1.2.0')} · MyDoc · MedTech Hackathon 2026
      </Txt>
    </Screen>
  );
}
