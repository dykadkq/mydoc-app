import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, errorText } from '@/api/client';
import type { Role, SessionDto } from '@/api/types';
import { tr } from '@/i18n';
import { useApp } from '@/state/app';
import { BrandMark } from '@/ui/brand';
import { Button, Icon, Segmented, Sheet, Txt, useToast, type IconName } from '@/ui/kit';
import { FadeIn, Tap } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

const FEATURES: { icon: IconName; text: string }[] = [
  { icon: 'calendar-outline', text: 'Запись к врачу за минуту' },
  { icon: 'document-text-outline', text: 'Заключения врачей в медкарте' },
  { icon: 'chatbubbles-outline', text: 'Чат с врачом и клиникой' },
];

const STAFF: { role: Role; icon: IconName; title: string; text: string }[] = [
  { role: 'doctor', icon: 'medkit', title: 'Войти как врач', text: 'Расписание, карточки пациентов, протоколы, чаты' },
  { role: 'manager', icon: 'stats-chart', title: 'Войти как руководитель', text: 'Загрузка врачей, выручка, отзывы, консьерж' },
];

/**
 * The first screen. «Войти в кабинет»: phone and a WhatsApp code; a number the app does not know goes on to the
 * registration form. «Посмотреть без входа» opens the catalogue with no account. Doctors and owners pick their role
 * and sign in with their own phone and code on the next screen.
 */
export default function Welcome() {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { api, prefs, setPrefs, meta, loadMeta, signIn } = useApp();
  const [busy, setBusy] = useState<Role | null>(null);
  const [staff, setStaff] = useState(false);

  useEffect(() => {
    if (!meta) void loadMeta();
  }, [meta, loadMeta]);

  const enter = async (role: Role) => {
    setBusy(role);
    try {
      const m = meta ?? (await loadMeta());
      const account = m?.demo ? m.demoAccounts.find((a) => a.role === role) : undefined;
      if (!account) {
        toast(tr('Быстрый вход сейчас выключен. Войдите по своему номеру.'), { error: true });
        setStaff(false);
        router.push('/login');
        return;
      }
      const s = await api.post<SessionDto>('/auth/login', { login: account.email ?? account.phone, password: account.password });
      await signIn({ ...s, guest: true });
      setStaff(false);
      router.replace('/');
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(null);
    }
  };

  /** «Войти»: straight into the app with no account at all, nobody else's name or records. */
  const enterAsGuest = async () => {
    setBusy('guest');
    try {
      const s = await api.post<SessionDto>('/auth/guest');
      await signIn({ ...s, guest: true });
      router.replace('/');
    } catch (e) {
      // A gateway from before guests (404) still lets people in with the test patient, as the app did before.
      if (e instanceof ApiError && e.status === 404) {
        setBusy(null);
        return enter('patient');
      }
      toast(errorText(e), { error: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 20 }} bounces={false}>
        <LinearGradient
          colors={[t.c.primary, t.c.primaryDeep]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ paddingTop: insets.top + 22, paddingHorizontal: 24, paddingBottom: 34, borderBottomLeftRadius: 36, borderBottomRightRadius: 36 }}
        >
          <FadeIn>
            <View style={{ width: 60, height: 60, borderRadius: 19, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
              <BrandMark size={50} onTile={false} />
            </View>
          </FadeIn>
          <FadeIn delay={30}>
            <Txt v="display" color="#FFFFFF" style={{ marginTop: 22, fontSize: 32, lineHeight: 38 }}>
              {tr('Запись к врачу\nбез очередей')}
            </Txt>
            <Txt v="body" color="#FFFFFFD9" style={{ marginTop: 10, fontSize: 15.5, lineHeight: 22 }}>
              {tr('Клиники MyDoc, ваши записи и заключения врачей в одном приложении.')}
            </Txt>
          </FadeIn>
          <View style={{ marginTop: 22, gap: 12 }}>
            {FEATURES.map((f, i) => (
              <FadeIn key={f.icon} index={i} delay={55}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: '#FFFFFF26', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={f.icon} size={19} color="#FFFFFF" />
                  </View>
                  <Txt v="bodyStrong" color="#FFFFFF" style={{ flex: 1 }}>
                    {tr(f.text)}
                  </Txt>
                </View>
              </FadeIn>
            ))}
          </View>
        </LinearGradient>

        {/* The way in sits low on the screen, where the thumb is. */}
        <View style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: 20, paddingTop: 28, gap: 12 }}>
          <FadeIn delay={120}>
            <Button title={tr('Войти в кабинет')} icon="arrow-forward" disabled={busy !== null} onPress={() => router.push('/login?as=patient')} />
          </FadeIn>
          <FadeIn delay={140}>
            <Txt v="caption" center>
              {tr('По номеру телефона, код придёт в WhatsApp. Номер новый? Сразу после кода предложим зарегистрироваться.')}
            </Txt>
          </FadeIn>
          {/* The two quieter ways in sit together as one group, not spread out like the main button. */}
          <FadeIn delay={160}>
            <View style={{ marginTop: 2 }}>
              <Button title={tr('Посмотреть без входа')} variant="ghost" size="sm" icon="eye-outline" loading={busy === 'guest' || busy === 'patient'} disabled={busy !== null} onPress={() => void enterAsGuest()} />
              <Button title={tr('Войти как врач или руководитель')} variant="ghost" size="sm" icon="medkit-outline" disabled={busy !== null} onPress={() => setStaff(true)} />
            </View>
          </FadeIn>
          <FadeIn delay={180}>
            <Segmented
              options={[
                { key: 'ru', label: 'Русский' },
                { key: 'kk', label: 'Қазақша' },
              ]}
              value={prefs.lang}
              onChange={(lang) => setPrefs({ lang })}
            />
          </FadeIn>
          <Tap onPress={() => router.push('/privacy')} accessibilityRole="link" style={{ paddingVertical: 4 }}>
            <Txt v="small" center color={t.c.slate}>
              {tr('Политика конфиденциальности')}
            </Txt>
          </Tap>
        </View>
      </ScrollView>

      <Sheet visible={staff} onClose={() => setStaff(false)} title={tr('Для сотрудников клиники')}>
        <Txt v="caption" style={{ marginBottom: 14 }}>
          {tr('Вход по номеру телефона, который указан в клинике. Код придёт в WhatsApp.')}
        </Txt>
        <View style={{ gap: 10 }}>
          {STAFF.map((r, i) => (
            <Tap
              key={r.role}
              onPress={() => {
                setStaff(false);
                router.push(`/login?as=${r.role}`);
              }}
              disabled={busy !== null}
              accessibilityRole="button"
              accessibilityLabel={tr(r.title)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: t.c.surfaceAlt, borderRadius: 22, padding: 16 }}
            >
              <View
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 17,
                  backgroundColor: i === 0 ? t.c.coralTint : t.c.emeraldTint,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name={r.icon} size={24} color={i === 0 ? t.c.coralInk : t.c.emeraldInk} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="bodyStrong" style={{ fontSize: 16.5 }}>
                  {tr(r.title)}
                </Txt>
                <Txt v="caption">{tr(r.text)}</Txt>
              </View>
              {busy === r.role ? <ActivityIndicator color={t.c.primary} /> : <Icon name="arrow-forward-circle" size={28} color={t.c.primary} />}
            </Tap>
          ))}
        </View>
      </Sheet>
    </View>
  );
}
