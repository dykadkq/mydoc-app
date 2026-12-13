import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { ApiError, errorText, idempotencyKey } from '@/api/client';
import type { Appointment, BookResult, Child } from '@/api/types';
import { tr } from '@/i18n';
import { clearCache } from '@/lib/cache';
import { getClinics } from '@/lib/catalog';
import { firstName, longDate, money, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Avatar, Button, Card, Chip, Divider, Icon, Row, Screen, Section, TimeChip, Txt, useToast } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { SIGN_IN_HREF, useIsGuest } from '@/ui/signin';
import { useTheme } from '@/ui/theme';
import { VisitPrep } from '@/ui/visit-prep';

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
  moveChild?: string;
};

export default function Confirm() {
  const p = useLocalSearchParams<Params>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, signIn, bump, session } = useApp();
  const guest = useIsGuest();
  const [forWhom, setForWhom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(idempotencyKey());
  const moving = !!p.moveId;
  const [{ date, time }, setSlot] = useState({ date: p.date, time: p.time });
  const [travelMin, setTravelMin] = useState(0);
  const [retry, setRetry] = useState(0);
  const path = `/patient/clinics/${p.clinicId}/appointments`;
  const choice = useMemo(() => ({
    date, time, travelMin, doctorId: Number(p.doctorId),
    ...(p.moveId ? { moveId: Number(p.moveId) } : {
      branchId: Number(p.branchId), serviceId: Number(p.serviceId), ...(forWhom ? { patientId: forWhom } : {}),
    }),
  }), [date, time, travelMin, p.doctorId, p.moveId, p.branchId, p.serviceId, forWhom]);
  const [check, setCheck] = useState<{ choice: typeof choice; error?: unknown }>();
  const checked = check?.choice === choice ? check : undefined;
  const overlap = checked?.error instanceof ApiError ? checked.error.overlap : undefined;
  const suggestions = overlap?.alternatives ?? [];

  useEffect(() => {
    key.current = idempotencyKey();
  }, [choice, path]);

  useEffect(() => {
    if (guest) return;
    let current = true;
    setCheck(undefined);
    api.post(`${path}/check`, choice).then(
      () => { if (current) setCheck({ choice }); },
      (error) => { if (current) setCheck({ choice, error }); },
    );
    return () => { current = false; };
  }, [api, path, guest, choice, session?.token, retry]);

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
    if (busy || !checked || checked.error) return;
    setBusy(true);
    try {
      let a: Appointment;
      if (moving) {
        a = await api.patch<Appointment>(`${path}/${p.moveId}`, { date, time, travelMin, doctorId: Number(p.doctorId) });
      } else {
        const r = await api.post<BookResult>(
          path, choice,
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
      if (e instanceof ApiError && e.overlap) setCheck({ choice, error: e });
      else toast(errorText(e), { error: true });
      // The time may have just been taken: let the next try ask afresh.
      clearCache('slots:');
      if (e instanceof ApiError && !e.isNetwork) key.current = idempotencyKey();
    } finally {
      setBusy(false);
    }
  };

  const recipient = extra.data?.children.find((c) => c.id === forWhom);
  const child = moving ? p.moveChild === '1' : recipient?.age != null ? recipient.age < 18 : recipient?.relation === 'child';
  const noCard = extra.data?.clinic && extra.data.clinic.hasCard === false;
  const anotherTime = () => {
    clearCache('slots:');
    router.replace({ pathname: '/doctor-page', params: {
      clinicId: p.clinicId, branchId: p.branchId, doctorId: p.doctorId, serviceId: p.serviceId, date, moveId: p.moveId ?? '', moveChild: p.moveChild ?? '',
    } });
  };
  const footer = overlap ? (
    <Button title={tr('Выбрать другое время')} variant="tint" onPress={anotherTime} />
  ) : checked?.error ? (
    <Button title={tr('Проверить ещё раз')} onPress={() => setRetry((n) => n + 1)} />
  ) : (
    <Button title={!guest && !checked ? tr('Проверяем расписание…') : moving ? tr('Перенести запись') : guest ? tr('Войти и записаться') : tr('Записаться')}
      onPress={submit} loading={busy} disabled={!guest && !checked} />
  );

  return (
    <Screen title={moving ? tr('Перенос записи') : tr('Проверьте запись')} back footer={footer}>
      <Card padding={18}>
        <Row gap={14}>
          <Avatar name={p.doctorName} photo={p.doctorPhoto || null} size={64} radius={20} />
          <View style={{ flex: 1 }}>
            <Txt v="heading">{p.doctorName}</Txt>
            <Txt v="caption">{p.serviceName}</Txt>
          </View>
        </Row>
        <Divider />
        <Line icon="calendar-outline" label={tr('Когда')} value={`${longDate(date)}, ${time}`} />
        <Line icon="location-outline" label={tr('Где')} value={[p.clinicName, p.branchName].filter(Boolean).join(', ')} />
        {p.price ? <Line icon="wallet-outline" label={tr('Стоимость')} value={money(Number(p.price))} /> : null}
      </Card>

      {checked?.error ? (
        <FadeIn lift={5}>
          <Card tone="amber" style={{ marginTop: 12, gap: 9 }} padding={14}>
            <Row align="flex-start">
              <Icon name="alert-circle-outline" size={21} color={t.c.amberInk} />
              <Txt v="bodyStrong" color={t.c.amberInk} style={{ flex: 1 }}>{errorText(checked.error)}</Txt>
            </Row>
            {overlap?.clinicName ? (
              <Txt v="caption" color={t.c.amberInk}>{overlap.clinicName} · {overlap.from}–{overlap.to}</Txt>
            ) : null}
            {suggestions.length ? (
              <>
                <Txt v="caption" color={t.c.amberInk}>{tr('Свободно у этого врача')} · {longDate(suggestions[0].date)}</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {suggestions.map((slot) => <TimeChip key={slot.date + slot.time} onTint time={slot.time} onPress={() => setSlot(slot)} />)}
                </View>
              </>
            ) : null}
          </Card>
        </FadeIn>
      ) : null}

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
            <Chip label={tr('Для себя')} selected={forWhom === null} onPress={() => !busy && setForWhom(null)} />
            {extra.data.children.map((c) => (
              <Chip key={c.id} label={`${firstName(c.name)}${c.age !== null ? `, ${years(c.age)}` : ''}`} selected={forWhom === c.id} onPress={() => !busy && setForWhom(c.id)} />
            ))}
          </View>
        </>
      ) : null}

      <VisitPrep services={[p.serviceName]} child={child} />

      {!guest ? (
        <>
          <Section title={tr('Дорога между филиалами')} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[0, 15, 30].map((min) => (
              <Chip key={min} label={min ? tr('{0} мин', min) : tr('Без запаса')} selected={travelMin === min} onPress={() => !busy && setTravelMin(min)} />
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
