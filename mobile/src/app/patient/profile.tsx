import { useRouter } from 'expo-router';

import { tr } from '@/i18n';
import { Card, ListRow } from '@/ui/kit';
import { ProfileView } from '@/ui/profile';
import { useIsGuest } from '@/ui/signin';
import { useTheme } from '@/ui/theme';

export default function PatientProfile() {
  const router = useRouter();
  const t = useTheme();
  const guest = useIsGuest();
  // A guest has no records, children or notices of their own yet: the sign-in card says where they come from.
  if (guest) return <ProfileView />;
  return (
    <ProfileView>
      <Card style={{ marginTop: 12 }} padding={6}>
        <ListRow icon="calendar-outline" title={tr('Мои записи')} subtitle={tr('Предстоящие и история')} onPress={() => router.push('/appointments')} />
        <ListRow icon="people-outline" title={tr('Семья')} subtitle={tr('Дети и родители: запись и медкарта')} onPress={() => router.push('/children')} tint={[t.c.coralTint, t.c.coralInk]} />
        <ListRow icon="notifications-outline" title={tr('Уведомления')} onPress={() => router.push('/notifications')} tint={[t.c.emeraldTint, t.c.emeraldInk]} />
      </Card>
    </ProfileView>
  );
}
