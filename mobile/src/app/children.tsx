import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { errorText } from '@/api/client';
import type { Appointment, Child, Visit } from '@/api/types';
import { tr } from '@/i18n';
import { firstName, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { AppointmentCard } from '@/ui/appointments';
import { Async, Avatar, Badge, Button, Card, Empty, Loading, Row, Screen, Section, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';
import { VisitRow } from '@/ui/visits';

const ACCESS: Record<Child['access'], { label: string; tone: 'muted' | 'amber' | 'emerald' | 'coral' }> = {
  none: { label: 'Медкарта закрыта', tone: 'muted' },
  pending: { label: 'Ждёт подтверждения клиники', tone: 'amber' },
  confirmed: { label: 'Медкарта открыта', tone: 'emerald' },
  rejected: { label: 'Клиника отклонила заявку', tone: 'coral' },
};

/**
 * Children whose card carries the parent's number. Booking works at once; the medical records open only
 * after the clinic confirms the legal guardian, so a stranger with someone else's number sees no diagnoses.
 */
export default function Children() {
  const router = useRouter();
  const { api } = useApp();
  const list = useLoad(() => api.get<Child[]>('/patient/children'), []);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <Screen title={tr('Дети')} back onRefresh={() => void list.refresh()} refreshing={list.refreshing}>
      <Txt v="caption" style={{ marginBottom: 12 }}>
        {tr('Здесь дети, в карте которых клиника указала ваш номер. Записать ребёнка можно сразу: при записи выберите «Для кого».')}
      </Txt>
      <Async state={list}>
        {(kids) =>
          kids.length ? (
            <View style={{ gap: 12 }}>
              {kids.map((c) => (
                <ChildCard key={`${c.clinicId}${c.id}`} c={c} open={open === `${c.clinicId}${c.id}`} onToggle={() => setOpen(open === `${c.clinicId}${c.id}` ? null : `${c.clinicId}${c.id}`)} onChanged={() => void list.reload()} />
              ))}
            </View>
          ) : (
            <Empty icon="people-outline" title={tr('Детей не нашли')} text={tr('Попросите регистратуру указать ваш номер телефона в карте ребёнка.')} action={{ title: tr('Записаться'), onPress: () => router.push('/patient/book') }} />
          )
        }
      </Async>
    </Screen>
  );
}

function ChildCard({ c, open, onToggle, onChanged }: { c: Child; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const { api } = useApp();
  const [busy, setBusy] = useState(false);
  const a = ACCESS[c.access] ?? ACCESS.none;

  const request = async () => {
    setBusy(true);
    try {
      await api.post(`/patient/children/${c.clinicId}/${c.id}/access`);
      toast(tr('Заявка отправлена. Регистратура проверит свидетельство о рождении.'));
      onChanged();
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card onPress={c.access === 'confirmed' ? onToggle : undefined}>
      <Row gap={12}>
        <Avatar name={c.name} size={52} radius={18} tint={[t.c.coralTint, t.c.coralInk]} />
        <View style={{ flex: 1 }}>
          <Txt v="bodyStrong">{c.name}</Txt>
          <Txt v="small">
            {c.age !== null ? `${years(c.age)} · ` : ''}
            {c.clinicName}
          </Txt>
          <View style={{ marginTop: 6 }}>
            <Badge label={tr(a.label)} tone={a.tone} />
          </View>
        </View>
      </Row>
      {c.access === 'none' || c.access === 'rejected' ? (
        <>
          <Txt v="caption" style={{ marginTop: 12 }}>
            {tr('{0} не увидит медкарту ребёнка.', tr('Без подтверждения клиники никто'))}
          </Txt>
          <Button title={tr('Открыть медкарту {0}', firstName(c.name))} variant="tint" size="md" onPress={request} loading={busy} style={{ marginTop: 10 }} />
        </>
      ) : null}
      {open && c.access === 'confirmed' ? <ChildRecords c={c} /> : null}
    </Card>
  );
}

function ChildRecords({ c }: { c: Child }) {
  const { api } = useApp();
  const data = useLoad(async () => {
    const [visits, upcoming] = await Promise.all([
      api.get<Visit[]>(`/patient/children/${c.clinicId}/${c.id}/visits`),
      api.get<Appointment[]>('/patient/appointments', { scope: 'upcoming' }).catch(() => [] as Appointment[]),
    ]);
    return { visits, upcoming: upcoming.filter((a) => a.patient?.id === c.id && a.clinicId === c.clinicId) };
  }, [c.clinicId, c.id]);
  return (
    <Async state={data} skeleton={<Loading compact />} compact>
      {(d) => (
        <View style={{ marginTop: 6 }}>
          {d.upcoming.length ? (
            <>
              <Section title={tr('Записи')} style={{ marginTop: 14 }} />
              <View style={{ gap: 8 }}>
                {d.upcoming.map((a) => (
                  <AppointmentCard key={a.id} a={a} />
                ))}
              </View>
            </>
          ) : null}
          <Section title={tr('Заключения')} style={{ marginTop: 14 }} />
          {d.visits.length ? (
            <View style={{ gap: 8 }}>
              {d.visits.map((v) => (
                <VisitRow key={v.id} v={v} owner={c.name} />
              ))}
            </View>
          ) : (
            <Txt v="caption">{tr('Заключений пока нет')}</Txt>
          )}
        </View>
      )}
    </Async>
  );
}
