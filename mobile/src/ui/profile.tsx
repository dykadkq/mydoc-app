/** The profile shared by every role: who is signed in, settings, help and sign-out. */
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { errorText } from '@/api/client';
import type { Me, SessionDto } from '@/api/types';
import { tr } from '@/i18n';
import { AvatarDenied, avatarKey, pickAvatar, removeAvatar, useAvatar } from '@/lib/avatar';
import { clearCache } from '@/lib/cache';
import { stash } from '@/lib/stash';
import { disableReminders } from '@/lib/reminders';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { ask, Avatar, Card, DemoBadge, Divider, Icon, ListRow, Row, Screen, Section, Sheet, Txt, useToast } from '@/ui/kit';
import { Tap } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

const ROLE: Record<string, string> = { patient: 'Пациент', doctor: 'Врач', manager: 'Руководитель клиники', guest: 'Без аккаунта' };

export function ProfileView({ children, tabs = true }: { children?: ReactNode; tabs?: boolean }) {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, session, signOut, signIn, hasPin, setPinPrompt } = useApp();
  const me = useLoad(() => api.get<Me>('/me'), []);
  const [switching, setSwitching] = useState(false);
  const photoKey = avatarKey(session);
  const photo = useAvatar(photoKey);
  const [photoMenu, setPhotoMenu] = useState(false);

  const changePhoto = async (from: 'library' | 'camera') => {
    setPhotoMenu(false);
    if (!photoKey) return;
    // iOS will not show the gallery while the sheet's window is still going away: it silently does nothing.
    await new Promise((r) => setTimeout(r, 650));
    try {
      if (await pickAvatar(photoKey, from)) toast(tr('Фото обновлено'));
    } catch (e) {
      toast(e instanceof AvatarDenied ? tr('Нет доступа к камере. Разрешите его в настройках телефона.') : tr('Не удалось сохранить фото.'), { error: true });
    }
  };

  const logout = async (quiet = false) => {
    if (!quiet && !(await ask(tr('Выйти из приложения?'), tr('Чтобы вернуться, понадобится пароль или код из WhatsApp.'), tr('Выйти'), true))) return;
    clearCache();
    await disableReminders();
    await signOut();
    router.replace('/');
  };

  /** Doctor or owner → patient with the same phone. No card or profile yet: the short registration form first. */
  const toPatient = async () => {
    setSwitching(true);
    try {
      const s = await api.post<SessionDto | { register: true; ticket: string; phone: string }>('/auth/switch-to-patient');
      if ('register' in s) {
        router.push({ pathname: '/register', params: { key: stash({ ticket: s.ticket, phone: s.phone }) } });
        return;
      }
      clearCache();
      await signIn({ ...s, guest: session?.guest });
      router.replace('/');
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setSwitching(false);
    }
  };

  /** Back to the doctor's or owner's screens: only a patient session that came from that role offers it. */
  const toStaff = async () => {
    setSwitching(true);
    try {
      const s = await api.post<SessionDto>('/auth/switch-to-staff');
      clearCache();
      await signIn({ ...s, guest: session?.guest });
      router.replace('/');
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setSwitching(false);
    }
  };

  return (
    <Screen tabs={tabs} back={tabs ? undefined : true}>
      <Txt v="title" style={{ marginTop: 8, marginBottom: 14 }}>
        {tr('Профиль')}
      </Txt>
      <Card padding={18}>
        <Row gap={14}>
          {photoKey ? (
            <Tap onPress={() => setPhotoMenu(true)} accessibilityRole="button" accessibilityLabel={tr('Сменить фото')}>
              <Avatar key={photo ?? 'none'} name={session?.name ?? '?'} photo={photo} size={62} radius={22} />
              <View
                style={{
                  position: 'absolute',
                  right: -4,
                  bottom: -4,
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: t.c.primary,
                  borderWidth: 2,
                  borderColor: t.c.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name="camera" size={13} color="#FFFFFF" />
              </View>
            </Tap>
          ) : (
            <Avatar name={session?.name ?? '?'} size={62} radius={22} />
          )}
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

      {/* Only someone browsing without an account is offered a sign-in; anyone signed in switches by «Выйти». */}
      {session?.role === 'guest' ? (
        <Card style={{ marginTop: 12 }} padding={6} tone="primary">
          <ListRow
            icon="log-in-outline"
            title={tr('Войти в кабинет')}
            subtitle={tr('Ваши записи и заключения из клиник MyDoc. Код придёт в WhatsApp.')}
            onPress={() => router.push('/login?as=patient')}
            tint={[t.c.surface, t.c.primaryInk]}
          />
        </Card>
      ) : null}

      {/* Only the manager looks at the app through other roles' eyes: a patient or a doctor has one role. */}
      {session?.role === 'manager' ? (
        <Card style={{ marginTop: 12 }} padding={6}>
          <ListRow
            icon="people-circle-outline"
            title={tr('Сменить роль')}
            subtitle={tr('Посмотреть приложение глазами пациента или врача')}
            onPress={() => void logout(true)}
          />
        </Card>
      ) : null}

      {me.data?.canSwitchToPatient ? (
        <Card style={{ marginTop: 12 }} padding={6}>
          <ListRow icon="swap-horizontal" title={switching ? tr('Переключаем…') : tr('Войти как пациент')} subtitle={tr('Записаться к врачу и открыть свою медкарту')} onPress={toPatient} />
        </Card>
      ) : null}
      {me.data?.canSwitchToStaff ? (
        <Card style={{ marginTop: 12 }} padding={6}>
          <ListRow
            icon="swap-horizontal"
            title={switching ? tr('Переключаем…') : me.data.canSwitchToStaff === 'manager' ? tr('Войти как руководитель') : tr('Войти как врач')}
            subtitle={me.data.canSwitchToStaff === 'manager' ? tr('Пульс клиники, загрузка врачей, отзывы') : tr('Расписание, пациенты, протоколы')}
            onPress={toStaff}
          />
        </Card>
      ) : null}

      <Section title={tr('Настройки')} />
      <Card padding={6}>
        <ListRow
          icon="options-outline"
          title={tr('Настройки')}
          subtitle={session?.role === 'patient' ? tr('Язык, тема, размер текста, напоминания') : tr('Язык, тема, размер текста')}
          onPress={() => router.push('/settings')}
          tint={[t.c.primaryTint, t.c.primaryInk]}
        />
        {session && session.role !== 'guest' ? (
          <ListRow
            icon="keypad-outline"
            title={tr('Код для входа')}
            subtitle={hasPin ? tr('Включён. Нажмите, чтобы сменить') : tr('Не задан: приложение открывается без кода')}
            onPress={() => setPinPrompt(hasPin ? 'change' : 'setup')}
            tint={[t.c.coralTint, t.c.coralInk]}
          />
        ) : null}
        <ListRow icon="shield-checkmark-outline" title={tr('Политика конфиденциальности')} onPress={() => router.push('/privacy')} tint={[t.c.emeraldTint, t.c.emeraldInk]} />
      </Card>

      <Section title={tr('Помощь')} />
      <Card padding={6}>
        <ListRow icon="help-buoy-outline" title={tr('Частые вопросы')} onPress={() => router.push('/faq')} tint={[t.c.amberTint, t.c.amberInk]} />
        {session?.role === 'patient' || session?.role === 'guest' ? (
          <ListRow icon="navigate-outline" title={tr('Контакты и как добраться')} onPress={() => router.push('/contacts')} tint={[t.c.emeraldTint, t.c.emeraldInk]} />
        ) : null}
        <ListRow icon="log-out-outline" title={tr('Выйти')} danger onPress={() => void logout(!!session?.guest)} />
      </Card>
      <Sheet visible={photoMenu} onClose={() => setPhotoMenu(false)} title={tr('Фото профиля')}>
        <Txt v="caption" style={{ marginBottom: 10 }}>
          {tr('Фото хранится только на этом телефоне и никуда не отправляется.')}
        </Txt>
        <ListRow icon="images-outline" title={tr('Выбрать из галереи')} onPress={() => void changePhoto('library')} tint={[t.c.primaryTint, t.c.primaryInk]} />
        <ListRow icon="camera-outline" title={tr('Сделать фото')} onPress={() => void changePhoto('camera')} tint={[t.c.emeraldTint, t.c.emeraldInk]} />
        {photo && photoKey ? (
          <ListRow
            icon="trash-outline"
            title={tr('Убрать фото')}
            danger
            onPress={() => {
              setPhotoMenu(false);
              removeAvatar(photoKey);
            }}
          />
        ) : null}
      </Sheet>

      <Txt v="small" center style={{ marginTop: 20 }}>
        MyDoc · {tr('версия {0}', Constants.expoConfig?.version ?? '')}
      </Txt>
    </Screen>
  );
}
