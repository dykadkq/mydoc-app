/** What someone who came in with «Войти» and no account sees where their own records would be. */
import { useRouter } from 'expo-router';
import type { StyleProp, ViewStyle } from 'react-native';

import { tr } from '@/i18n';
import { useApp } from '@/state/app';
import { Card, Empty, type IconName } from '@/ui/kit';

/** True for the account-less guest: no phone, no cards, the catalogue only. */
export function useIsGuest(): boolean {
  return useApp().session?.role === 'guest';
}

/** Sign-in opens on the WhatsApp code: patients rarely have a password here. */
export const SIGN_IN_HREF = '/login?as=patient' as const;

export function SignInCard({ icon = 'lock-closed-outline', title, text, style }: { icon?: IconName; title: string; text: string; style?: StyleProp<ViewStyle> }) {
  const router = useRouter();
  return (
    <Card style={style}>
      <Empty icon={icon} title={title} text={text} action={{ title: tr('Войти в кабинет'), onPress: () => router.push(SIGN_IN_HREF) }} />
    </Card>
  );
}
