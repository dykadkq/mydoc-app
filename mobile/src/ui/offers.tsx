/** Cards that book in one tap: a repeat visit the doctor asked for, and time that freed up on the waiting list. */
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';

import type { FollowUp, WaitEntry } from '@/api/types';
import { tr } from '@/i18n';
import { dayMonth, money, relativeDay, shortFio } from '@/lib/format';
import { Avatar, Badge, Button, Card, Row, TimeChip, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

type BookParams = {
  clinicId: string;
  branchId: number;
  doctorId: number;
  serviceId: number;
  date: string;
  time: string;
  doctorName: string;
  doctorPhoto?: string | null;
  serviceName: string;
  price?: number | null;
  branchName?: string;
  clinicName: string;
};

export function confirmHref(p: BookParams) {
  return {
    pathname: '/confirm' as const,
    params: {
      clinicId: p.clinicId,
      branchId: String(p.branchId),
      doctorId: String(p.doctorId),
      serviceId: String(p.serviceId),
      date: p.date,
      time: p.time,
      doctorName: p.doctorName,
      doctorPhoto: p.doctorPhoto ?? '',
      serviceName: p.serviceName,
      price: p.price == null ? '' : String(p.price),
      branchName: p.branchName ?? '',
      clinicName: p.clinicName,
    },
  };
}

export function FollowUpCard({ f }: { f: FollowUp }) {
  const router = useRouter();
  const t = useTheme();
  return (
    <Card tone="primary" padding={16}>
      <Row align="flex-start" gap={12}>
        <Avatar name={f.doctorName} photo={f.doctorPhoto} size={48} radius={16} tint={[t.c.surface, t.c.primaryInk]} />
        <View style={{ flex: 1 }}>
          <Badge label={f.overdue ? tr('Повторный приём просрочен') : tr('Повторный приём')} tone={f.overdue ? 'coral' : 'primary'} />
          <Txt v="bodyStrong" style={{ marginTop: 6 }}>
            {shortFio(f.doctorName)} · {f.serviceName}
          </Txt>
          <Txt v="caption">
            {tr('Врач рекомендовал прийти {0}', dayMonth(f.recommendedDate))}
            {f.price ? ` · ${money(f.price)}` : ''}
          </Txt>
        </View>
      </Row>
      {f.times.length ? (
        <>
          <Txt v="small" color={t.c.primaryInk} style={{ marginTop: 12, marginBottom: 8 }}>
            {tr('Свободно {0}', relativeDay(f.slotDate).toLowerCase())}
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {f.times.slice(0, 8).map((time) => (
              <TimeChip
                key={time}
                time={time}
                onTint
                onPress={() =>
                  router.push(
                    confirmHref({
                      clinicId: f.clinicId,
                      branchId: f.branchId,
                      doctorId: f.doctorId,
                      serviceId: f.serviceId,
                      date: f.slotDate,
                      time,
                      doctorName: f.doctorName,
                      doctorPhoto: f.doctorPhoto,
                      serviceName: f.serviceName,
                      price: f.price,
                      branchName: f.branchName,
                      clinicName: f.clinicName,
                    }),
                  )
                }
              />
            ))}
          </ScrollView>
        </>
      ) : null}
      <Button
        title={tr('Другое время')}
        variant="ghost"
        size="sm"
        style={{ alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 0 }}
        onPress={() =>
          router.push({
            pathname: '/doctor-page',
            params: { clinicId: f.clinicId, branchId: String(f.branchId), doctorId: String(f.doctorId), serviceId: String(f.serviceId), date: f.slotDate },
          })
        }
      />
    </Card>
  );
}

export function WaitCard({ w, onLeave }: { w: WaitEntry; onLeave: () => void }) {
  const router = useRouter();
  const t = useTheme();
  const offered = w.status === 'offered' && w.times.length > 0;
  return (
    <Card tone={offered ? 'emerald' : undefined} padding={16}>
      <Row align="flex-start" gap={12}>
        <Avatar name={w.doctorName} photo={w.doctorPhoto} size={44} radius={15} />
        <View style={{ flex: 1 }}>
          <Badge label={offered ? tr('Освободилось время') : tr('Лист ожидания')} tone={offered ? 'emerald' : 'muted'} icon={offered ? 'sparkles-outline' : 'hourglass-outline'} />
          <Txt v="bodyStrong" style={{ marginTop: 6 }}>
            {shortFio(w.doctorName)}, {relativeDay(w.date).toLowerCase()}
          </Txt>
          <Txt v="caption">{offered ? tr('Запишитесь, пока окно свободно: время получит тот, кто успеет первым.') : tr('Сообщим в WhatsApp, если кто-то отменит запись.')}</Txt>
        </View>
      </Row>
      {offered ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 12 }}>
          {w.times.map((time) => (
            <TimeChip
              key={time}
              time={time}
              onTint
              onPress={() =>
                router.push(
                  confirmHref({
                    clinicId: w.clinicId,
                    branchId: w.branchId,
                    doctorId: w.doctorId,
                    serviceId: w.serviceId,
                    date: w.date,
                    time,
                    doctorName: w.doctorName,
                    doctorPhoto: w.doctorPhoto,
                    serviceName: w.serviceName,
                    price: w.price,
                    clinicName: w.clinicName,
                  }),
                )
              }
            />
          ))}
        </ScrollView>
      ) : null}
      <Button title={tr('Выйти из листа ожидания')} variant="ghost" size="sm" onPress={onLeave} style={{ alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 0 }} />
      {!offered ? (
        <Txt v="small" color={t.c.mist}>
          {w.clinicName}
        </Txt>
      ) : null}
    </Card>
  );
}
