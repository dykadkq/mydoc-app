import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorText } from '@/api/client';
import type { Role, SessionDto } from '@/api/types';
import { tr } from '@/i18n';
import { useApp } from '@/state/app';
import { BrandMark } from '@/ui/brand';
import { Button, Icon, Segmented, Txt, useToast, type IconName } from '@/ui/kit';
import { FadeIn, Tap } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

const ROLES: { role: Role; icon: IconName; title: string; text: string }[] = [
  { role: 'patient', icon: 'person', title: 'Я пациент', text: 'Запись к врачу, медкарта, чат с врачом и клиникой' },
  { role: 'doctor', icon: 'medkit', title: 'Я врач', text: 'Расписание, карточки пациентов, протоколы, чаты' },
  { role: 'manager', icon: 'stats-chart', title: 'Руководитель клиники', text: 'Загрузка врачей, выручка, отзывы, консьерж' },
];

/**
 * The first screen. No sign-up: a tap on a role opens the app right away with a test account of that role
 * (fictional demo clinics plus the organizers' test clinic). Real users sign in with their own number below.
 */
export default function Welcome() {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { api, prefs, setPrefs, meta, loadMeta, signIn } = useApp();
  const [busy, setBusy] = useState<Role | null>(null);

  useEffect(() => {
    if (!meta) void loadMeta();
  }, [meta, loadMeta]);

  const enter = async (role: Role) => {
    setBusy(role);
    try {
      const m = meta ?? (await loadMeta());
      const account = m?.demo ? m.demoAccounts.find((a) => a.role === role) : undefined;
      if (!account) {
        toast(tr('Тестовые входы сейчас выключены. Войдите по своему номеру.'), { error: true });
        router.push('/login');
        return;
      }
      const s = await api.post<SessionDto>('/auth/login', { login: account.email ?? account.phone, password: account.password });
      await signIn({ ...s, guest: true });
      router.replace('/');
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} bounces={false}>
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
          <FadeIn delay={80}>
            <Txt v="display" color="#FFFFFF" style={{ marginTop: 22, fontSize: 32, lineHeight: 38 }}>
              {tr('Запись к врачу\nбез очередей')}
            </Txt>
            <Txt v="body" color="#FFFFFFD9" style={{ marginTop: 10, fontSize: 15.5, lineHeight: 22 }}>
              {tr('Клиники MyDoc, ваши записи и заключения врачей в одном приложении.')}
            </Txt>
          </FadeIn>
        </LinearGradient>

        <View style={{ paddingHorizontal: 20, paddingTop: 22, gap: 12 }}>
          <FadeIn delay={140}>
            <Txt v="heading">{tr('Войти без регистрации')}</Txt>
            <Txt v="caption" style={{ marginTop: 2 }}>
              {tr('Выберите, кем войти. Пароль не нужен: откроется тестовый вход с вымышленными данными.')}
            </Txt>
          </FadeIn>
          {ROLES.map((r, i) => (
            <FadeIn key={r.role} index={i} delay={200}>
              <Tap
                onPress={() => void enter(r.role)}
                disabled={busy !== null}
                scaleTo={0.97}
                accessibilityRole="button"
                accessibilityLabel={tr(r.title)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: t.c.surface, borderRadius: 22, padding: 16 }}
              >
                <View
                  style={{
                    width: 50,
                    height: 50,
                    borderRadius: 17,
                    backgroundColor: i === 0 ? t.c.primary : i === 1 ? t.c.coralTint : t.c.emeraldTint,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name={r.icon} size={24} color={i === 0 ? '#FFFFFF' : i === 1 ? t.c.coralInk : t.c.emeraldInk} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt v="bodyStrong" style={{ fontSize: 16.5 }}>
                    {tr(r.title)}
                  </Txt>
                  <Txt v="caption">{tr(r.text)}</Txt>
                </View>
                {busy === r.role ? <ActivityIndicator color={t.c.primary} /> : <Icon name="arrow-forward-circle" size={28} color={t.c.primary} />}
              </Tap>
            </FadeIn>
          ))}

          <FadeIn delay={380}>
            <Button title={tr('Войти по своему номеру')} variant="ghost" size="md" icon="call-outline" onPress={() => router.push('/login')} />
          </FadeIn>
          <FadeIn delay={420}>
            <Segmented
              options={[
                { key: 'ru', label: 'Русский' },
                { key: 'kk', label: 'Қазақша' },
              ]}
              value={prefs.lang}
              onChange={(lang) => setPrefs({ lang })}
            />
          </FadeIn>
        </View>
      </ScrollView>
    </View>
  );
}
