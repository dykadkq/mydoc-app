import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { errorText, idempotencyKey } from '@/api/client';
import type { Appointment, BookResult, Child } from '@/api/types';
import { tr } from '@/i18n';
import { clearCache } from '@/lib/cache';
import { getClinics } from '@/lib/catalog';
import { firstName, longDate, money, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Avatar, Button, Card, Chip, Divider, Icon, Row, Screen, Section, Txt, useToast } from '@/ui/kit';
import { SIGN_IN_HREF, useIsGuest } from '@/ui/signin';
import { useTheme } from '@/ui/theme';

type Params = {
  clinicId: string;
  branchId: string;
  doctorId: string;
  serviceId: string;
  date: string;
  time: string;
  doctorName: string;
  doctorPhoto?: string;
  serviceName: string;
  price?: string;
  branchName?: string;
  clinicName?: string;
  moveId?: string;
};

export default function Confirm() {
  const p = useLocalSearchParams<Params>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, signIn, bump } = useApp();
  const guest = useIsGuest();
  const [forWhom, setForWhom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(idempotencyKey());
  const moving = !!p.moveId;

  const extra = useLoad(
    async () => {
      const [children, clinics] = await Promise.all([moving ? [] : api.get<Child[]>('/patient/children').catch(() => [] as Child[]), getClinics(api).catch(() => [])]);
      return { children: children.filter((c) => c.clinicId === p.clinicId), clinic: clinics.find((c) => c.id === p.clinicId) };
    },
    [p.clinicId],
  );

  const submit = async () => {
    // A guest has picked the doctor and the time; the booking itself needs their card, so they sign in first.
    if (guest) {
      toast(tr('Чтобы записаться, войдите в аккаунт.'));
      router.push(SIGN_IN_HREF);
      return;
    }
    setBusy(true);
    try {
      let a: Appointment;
      if (moving) {
        a = await api.patch<Appointment>(`/patient/clinics/${p.clinicId}/appointments/${p.moveId}`, { date: p.date, time: p.time, doctorId: Number(p.doctorId) });
      } else {
        const r = await api.post<BookResult>(
          `/patient/clinics/${p.clinicId}/appointments`,
          { branchId: Number(p.branchId), serviceId: Number(p.serviceId), doctorId: Number(p.doctorId), date: p.date, time: p.time, ...(forWhom ? { patientId: forWhom } : {}) },
          { 'Idempotency-Key': key.current },
        );
        // A first visit to a new clinic creates a card there: the gateway sends a session that knows it.
        if (r.session) await signIn(r.session);
        a = r.appointment;
      }
      clearCache('slots:');
      clearCache('clinics');
      bump();
      router.replace({
        pathname: '/booked',
        params: {
          moved: moving ? '1' : '',
          clinicId: a.clinicId,
          doctorId: String(a.doctorId),
          doctorName: a.doctorName || p.doctorName,
          date: a.date,
          time: a.timeFrom,
          timeTo: a.timeTo,
          branchId: String(a.branchId),
          branchName: a.branchName || p.branchName || '',
          clinicName: a.clinicName || p.clinicName || '',
          services: a.services.map((s) => s.name).join(', ') || p.serviceName,
        },
      });
    } catch (e) {
      toast(errorText(e), { error: true });
      // The time may have just been taken: let the next try ask afresh.
      clearCache('slots:');
      key.current = idempotencyKey();
    } finally {
      setBusy(false);
    }
  };

  const noCard = extra.data?.clinic && extra.data.clinic.hasCard === false;

  return (
    <Screen title={moving ? tr('Перенос записи') : tr('Проверьте запись')} back footer={<Button title={moving ? tr('Перенести запись') : guest ? tr('Войти и записаться') : tr('Записаться')} onPress={submit} loading={busy} />}>
      <Card padding={18}>
        <Row gap={14}>
          <Avatar name={p.doctorName} photo={p.doctorPhoto || null} size={64} radius={20} />
          <View style={{ flex: 1 }}>
            <Txt v="heading">{p.doctorName}</Txt>
            <Txt v="caption">{p.serviceName}</Txt>
          </View>
        </Row>
        <Divider />
        <Line icon="calendar-outline" label={tr('Когда')} value={`${longDate(p.date)}, ${p.time}`} />
        <Line icon="location-outline" label={tr('Где')} value={[p.clinicName, p.branchName].filter(Boolean).join(', ')} />
        {p.price ? <Line icon="wallet-outline" label={tr('Стоимость')} value={money(Number(p.price))} /> : null}
      </Card>

      {moving ? (
        <Card tone="primary" style={{ marginTop: 12 }} padding={14}>
          <Txt v="caption" color={t.c.primaryInk}>
            {tr('Старое время освободится для других пациентов.')}
          </Txt>
        </Card>
      ) : null}

      {!moving && extra.data?.children.length ? (
        <>
          <Section title={tr('Для кого запись')} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label={tr('Для себя')} selected={forWhom === null} onPress={() => setForWhom(null)} />
            {extra.data.children.map((c) => (
              <Chip key={c.id} label={`${firstName(c.name)}${c.age !== null ? `, ${years(c.age)}` : ''}`} selected={forWhom === c.id} onPress={() => setForWhom(c.id)} />
            ))}
          </View>
        </>
      ) : null}

      {noCard ? (
        <Card tone="amber" style={{ marginTop: 14 }} padding={14}>
          <Row align="flex-start">
            <Icon name="id-card-outline" size={20} color={t.c.amberInk} />
            <Txt v="caption" color={t.c.amberInk} style={{ flex: 1 }}>
              {tr('В этой клинике у вас ещё нет карточки. Мы создадим её по данным вашей карточки из другой клиники. MyDoc сверяет ИИН, дубликата не будет.')}
            </Txt>
          </Row>
        </Card>
      ) : null}

      <Txt v="small" style={{ marginTop: 16 }}>
        {tr('Перенести или отменить запись можно в приложении не позднее чем за 2 часа до приёма.')}
      </Txt>
    </Screen>
  );
}

function Line({ icon, label, value }: { icon: 'calendar-outline' | 'location-outline' | 'wallet-outline'; label: string; value: string }) {
  const t = useTheme();
  return (
    <Row gap={12} style={{ paddingVertical: 7 }} align="flex-start">
      <Icon name={icon} size={19} color={t.c.primaryInk} />
      <View style={{ flex: 1 }}>
        <Txt v="small">{label}</Txt>
        <Txt v="bodyStrong">{value}</Txt>
      </View>
    </Row>
  );
}
