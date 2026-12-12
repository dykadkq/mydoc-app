import { useRouter } from 'expo-router';

import { tr } from '@/i18n';
import { useManagerPlace } from '@/lib/managerClinic';
import { Card, ListRow } from '@/ui/kit';
import { ProfileView } from '@/ui/profile';
import { useTheme } from '@/ui/theme';

export default function ManagerMore() {
  const router = useRouter();
  const t = useTheme();
  const place = useManagerPlace();
  const open = (pathname: '/reviews' | '/audit' | '/news' | '/guardians' | '/outages') => place.clinicId && router.push({ pathname, params: { clinicId: place.clinicId } });
  return (
    <ProfileView>
      <Card style={{ marginTop: 12 }} padding={6}>
        <ListRow icon="star-outline" title={tr('Отзывы')} subtitle={tr('Оценки за 30 дней, без имён авторов')} onPress={() => open('/reviews')} tint={[t.c.amberTint, t.c.amberInk]} />
        <ListRow icon="construct-outline" title={tr('Поломка оборудования')} subtitle={tr('Предупредить записанных и закрыть запись')} onPress={() => open('/outages')} tint={[t.c.coralTint, t.c.coralInk]} />
        <ListRow icon="newspaper-outline" title={tr('Новости клиники')} subtitle={tr('Пациенты видят их на главной')} onPress={() => open('/news')} />
        <ListRow icon="people-outline" title={tr('Представители детей')} subtitle={tr('Подтвердить доступ к медкарте ребёнка')} onPress={() => open('/guardians')} tint={[t.c.coralTint, t.c.coralInk]} />
        <ListRow icon="shield-checkmark-outline" title={tr('Журнал действий')} subtitle={tr('Кто открывал карточки и сохранял протоколы')} onPress={() => open('/audit')} tint={[t.c.emeraldTint, t.c.emeraldInk]} />
      </Card>
    </ProfileView>
  );
}
