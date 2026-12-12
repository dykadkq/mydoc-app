/** The profile shared by every role: who is signed in, settings, help and sign-out. */
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Switch, View } from 'react-native';

import { errorText } from '@/api/client';
import type { Me, SessionDto } from '@/api/types';
import { tr } from '@/i18n';
import { clearCache } from '@/lib/cache';
import { disableReminders, enableReminders } from '@/lib/reminders';
import { useLoad } from '@/lib/useLoad';
import { useApp, type ThemeChoice } from '@/state/app';
import { ask, Avatar, Card, DemoBadge, Divider, ListRow, Row, Screen, Section, Segmented, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

const ROLE: Record<string, string> = { patient: 'Пациент', doctor: 'Врач', manager: 'Руководитель клиники', guest: 'Без аккаунта' };

export function ProfileView({ children, tabs = true }: { children?: ReactNode; tabs?: boolean }) {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, session, prefs, setPrefs, signOut, signIn, hasPin, setPin, setPinPrompt } = useApp();
  const me = useLoad(() => api.get<Me>('/me'), []);
  const [switching, setSwitching] = useState(false);

  const logout = async (quiet = false) => {
    if (!quiet && !(await ask(tr('Выйти из приложения?'), tr('Чтобы вернуться, понадобится пароль или код из WhatsApp.'), tr('Выйти'), true))) return;
    clearCache();
    await disableReminders();
    await signOut();
    router.replace('/');
  };

  const toPatient = async () => {
    setSwitching(true);
    try {
      const s = await api.post<SessionDto>('/auth/switch-to-patient');
      clearCache();
      await signIn({ ...s, guest: session?.guest });
      router.replace('/');
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setSwitching(false);
    }
  };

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

  return (
    <Screen tabs={tabs} back={tabs ? undefined : true}>
      <Txt v="title" style={{ marginTop: 8, marginBottom: 14 }}>
        {tr('Профиль')}
      </Txt>
      <Card padding={18}>
        <Row gap={14}>
          <Avatar name={session?.name ?? '?'} size={62} radius={22} />
          <View style={{ flex: 1 }}>
            <Txt v="heading">{session?.name}</Txt>
            <Txt v="caption">
              {tr(ROLE[session?.role ?? 'patient'])}
              {me.data?.phone ? ` · ${me.data.phone}` : ''}
            </Txt>
          </View>
        </Row>
        {me.data?.clinics.length ? (
          <>
            <Divider />
            <Txt v="small" style={{ marginBottom: 6 }}>
              {session?.role === 'patient' ? tr('Карточки в клиниках') : tr('Клиники')}
            </Txt>
            {me.data.clinics.map((c) => (
              <Row key={c.id} gap={8} style={{ paddingVertical: 3 }}>
                <Txt v="body" style={{ flexShrink: 1 }}>
                  {c.name}
                </Txt>
                {c.mode === 'demo' ? <DemoBadge /> : null}
              </Row>
            ))}
          </>
        ) : null}
      </Card>

      {children}

      {/* A test account shows fictional data; the user's own records come in through their own sign-in. */}
      {session?.guest ? (
        <>
          <Card style={{ marginTop: 12 }} padding={6} tone="primary">
            <ListRow
              icon="log-in-outline"
              title={tr('Войти в аккаунт')}
              subtitle={
                session.role === 'doctor' || session.role === 'manager'
                  ? tr('Для сотрудников: почта и пароль или код в WhatsApp.')
                  : tr('Ваши записи и заключения из клиник MyDoc. Код придёт в WhatsApp.')
              }
              onPress={() => router.push(session.role === 'doctor' || session.role === 'manager' ? '/login' : '/login?via=code')}
              tint={[t.c.surface, t.c.primaryInk]}
            />
          </Card>
          <Card style={{ marginTop: 12 }} padding={6}>
            <ListRow
              icon="people-circle-outline"
              title={tr('Сменить роль')}
              subtitle={tr('Посмотреть приложение глазами пациента, врача или руководителя')}
              onPress={() => void logout(true)}
            />
          </Card>
        </>
      ) : null}

      {me.data?.canSwitchToPatient ? (
        <Card style={{ marginTop: 12 }} padding={6}>
          <ListRow icon="swap-horizontal" title={switching ? tr('Переключаем…') : tr('Перейти в режим пациента')} subtitle={tr('Записаться к врачу и открыть свою медкарту')} onPress={toPatient} />
        </Card>
      ) : null}

      <Section title={tr('Настройки')} />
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
        {session?.role === 'patient' ? (
          <>
            <Divider />
            <ListRow
              icon="alarm-outline"
              title={tr('Напоминания о приёме')}
              subtitle={tr('Накануне в 19:00 и за 2 часа')}
              right={<Switch value={prefs.reminders} onValueChange={toggleReminders} trackColor={{ true: t.c.primary, false: t.c.line }} thumbColor="#fff" />}
            />
          </>
        ) : null}
      </Card>

      {session && !session.guest ? (
        <>
          <Section title={tr('Вход в приложение')} />
          <Card padding={6}>
            <ListRow
              icon="keypad-outline"
              title={tr('Код для входа')}
              subtitle={hasPin ? tr('Включён. Нажмите, чтобы сменить') : tr('Не задан: приложение открывается без кода')}
              onPress={() => setPinPrompt(hasPin ? 'change' : 'setup')}
              tint={[t.c.primaryTint, t.c.primaryInk]}
            />
            {hasPin ? (
              <ListRow
                icon="lock-open-outline"
                title={tr('Выключить код')}
                danger
                onPress={async () => {
                  if (!(await ask(tr('Выключить код для входа?'), tr('Приложение будет открываться без кода, пока вы не выйдете.'), tr('Выключить'), true))) return;
                  await setPin(null);
                  toast(tr('Код выключен'));
                }}
              />
            ) : null}
          </Card>
        </>
      ) : null}

      <Section title={tr('Помощь')} />
      <Card padding={6}>
        <ListRow icon="help-buoy-outline" title={tr('Частые вопросы')} onPress={() => router.push('/faq')} tint={[t.c.amberTint, t.c.amberInk]} />
        {session?.role === 'patient' || session?.role === 'guest' ? (
          <ListRow icon="navigate-outline" title={tr('Контакты и как добраться')} onPress={() => router.push('/contacts')} tint={[t.c.emeraldTint, t.c.emeraldInk]} />
        ) : null}
        <ListRow icon="log-out-outline" title={tr('Выйти')} danger onPress={() => void logout(!!session?.guest)} />
      </Card>
      <Txt v="small" center style={{ marginTop: 20 }}>
        MyDoc · MedTech Hackathon 2026
      </Txt>
    </Screen>
  );
}
