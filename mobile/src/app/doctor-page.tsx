import { useLocalSearchParams, useRouter } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { errorText } from '@/api/client';
import type { Doctor, Slots } from '@/api/types';
import { tr } from '@/i18n';
import { chipDay, duration, longDate, money, shortFio } from '@/lib/format';
import { getBranches, getClinics, getDoctors, getServices, getSlots, mainService } from '@/lib/catalog';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Button, Card, DayChip, Empty, ErrorBox, Icon, Row, Screen, Section, Skeleton, TimeChip, TimePlaceholder, Txt, useToast } from '@/ui/kit';
import { confirmHref } from '@/ui/offers';
import { FadeIn, SelectionPop, Tap } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

type Params = { clinicId: string; branchId: string; doctorId: string; serviceId?: string; date?: string; moveId?: string; moveChild?: string };

/** One doctor: services, days with free time and the times of the chosen day. Also used to move a visit. */
export default function DoctorPage() {
  const p = useLocalSearchParams<Params>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api } = useApp();
  const clinicId = p.clinicId;
  const branchId = Number(p.branchId);
  const doctorId = Number(p.doctorId);
  const moving = !!p.moveId;
  const [pickedService, setPickedService] = useState<number | null>(p.serviceId ? Number(p.serviceId) : null);
  const [requestedDate, setDate] = useState<string | undefined>(p.date || undefined);
  const [time, setTime] = useState<string | null>(null);
  const [waitBusy, setWaitBusy] = useState(false);

  const info = useLoad(
    async () => {
      const [doctors, services, clinics, branches] = await Promise.all([
        getDoctors(api, { clinicId, branchId }),
        getServices(api, { clinicId, branchId, doctorId }),
        getClinics(api).catch(() => []),
        getBranches(api, clinicId).catch(() => []),
      ]);
      const doctor: Doctor = doctors.find((d) => d.id === doctorId) ?? { id: doctorId, name: tr('Врач'), position: '' };
      return { doctor, services, clinic: clinics.find((c) => c.id === clinicId), branch: branches.find((b) => b.id === branchId) };
    },
    [clinicId, branchId, doctorId],
  );

  const services = info.data?.services ?? [];
  const service = pickedService ? services.find((s) => s.id === pickedService) : mainService(services);
  const serviceId = service?.id;
  // Keep "nearest" as one request. Echoing its date back to the API used to load the same grid twice.
  const slotKey = [clinicId, branchId, doctorId, serviceId, requestedDate].join(':');
  const slots = useLoad<Slots | null>(
    async () => serviceId ? getSlots(api, { clinicId, branchId, serviceId, doctorId, date: requestedDate }) : null,
    [], { key: slotKey },
  );
  const date = requestedDate ?? slots.data?.date ?? undefined;
  const days = useMemo(() => {
    const last = slots.previous;
    if (!last) return [];
    const dates = new Set(last.availableDates);
    if (last.date) dates.add(last.date);
    return [...dates].sort().slice(0, 30);
  }, [slots.previous]);
  const times = slots.data?.date === date ? (slots.data?.times ?? []) : [];

  const pickDate = useCallback((day: string) => {
    setDate(day);
    setTime(null);
  }, []);

  const next = () => {
    if (!info.data || !service || !date || !time || !times.includes(time)) return;
    const href = confirmHref({
      clinicId,
      branchId,
      doctorId,
      serviceId: service.id,
      date,
      time,
      doctorName: info.data.doctor.name,
      doctorPhoto: info.data.doctor.photo,
      serviceName: service.name,
      price: service.price || info.data.doctor.price,
      branchName: info.data.branch?.name,
      clinicName: info.data.clinic?.name ?? '',
    });
    router.push({ ...href, params: { ...href.params, moveId: p.moveId ?? '', moveChild: p.moveChild ?? '' } });
  };

  const joinWaitlist = async () => {
    if (!service || !date) return;
    setWaitBusy(true);
    try {
      await api.post('/patient/waitlist', { clinicId, branchId, doctorId, serviceId: service.id, date });
      toast(tr('Готово: сообщим в WhatsApp, если время освободится'));
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setWaitBusy(false);
    }
  };

  return (
    <Screen
      title={moving ? tr('Перенос записи') : undefined}
      back
      footer={
        time && date && times.includes(time) ? (
          <FadeIn lift={12}>
            <Button title={moving ? tr('Перенести на {0}, {1}', chipDay(date).top.toLowerCase(), time) : tr('Записаться на {0}', time)} onPress={next} />
          </FadeIn>
        ) : undefined
      }
    >
      <Async state={info}>
        {(d) => (
          <>
            <Row gap={14} align="flex-start">
              <Avatar name={d.doctor.name} photo={d.doctor.photo} size={92} radius={28} />
              <View style={{ flex: 1, gap: 3 }}>
                <Txt v="heading">{d.doctor.name}</Txt>
                <Txt v="caption">{tr(d.doctor.position) || tr('Врач')}</Txt>
                <Row gap={8} style={{ marginTop: 4, flexWrap: 'wrap' }}>
                  {d.doctor.rating ? (
                    <Row gap={3}>
                      <Icon name="star" size={14} color="#F5B301" />
                      <Txt v="label">{d.doctor.rating}</Txt>
                      {d.doctor.reviewsCount ? <Txt v="small">· {d.doctor.reviewsCount}</Txt> : null}
                    </Row>
                  ) : null}
                  {d.branch ? (
                    <Txt v="small" lines={1}>
                      {d.branch.name}
                    </Txt>
                  ) : null}
                </Row>
              </View>
            </Row>

            {!moving && d.services.length > 1 ? (
              <>
                <Section title={tr('Услуга')} style={{ marginTop: 22 }} />
                <View style={{ gap: 8 }}>
                  {d.services.map((s) => {
                    const on = s.id === serviceId;
                    return (
                      <Tap
                        key={s.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        scaleTo={0.985}
                        onPress={() => {
                          if (on) return;
                          setPickedService(s.id);
                          setTime(null);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: on ? t.c.primaryTint : t.c.surface, borderWidth: 1.6, borderColor: on ? t.c.primary : 'transparent' }}
                      >
                        <SelectionPop selected={on}>
                          <Icon name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? t.c.primary : t.c.mist} />
                        </SelectionPop>
                        <View style={{ flex: 1 }}>
                          <Txt v="bodyStrong">{s.name}</Txt>
                          <Txt v="small">
                            {duration(s.durationMin)} · {tr(s.categoryName)}
                          </Txt>
                        </View>
                        <Txt v="bodyStrong">{money(s.price)}</Txt>
                      </Tap>
                    );
                  })}
                </View>
              </>
            ) : service ? (
              <Card style={{ marginTop: 18 }} padding={14}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyStrong">{service.name}</Txt>
                    <Txt v="small">{duration(service.durationMin)}</Txt>
                  </View>
                  <Txt v="bodyStrong">{money(service.price)}</Txt>
                </Row>
              </Card>
            ) : null}

            <Section title={tr('Дата')} style={{ marginTop: 22 }} />
            {slots.loading && !days.length ? (
              <Skeleton height={64} />
            ) : days.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
                {days.map((day) => <DayChip key={day} day={day} selected={day === date} onSelect={pickDate} />)}
              </ScrollView>
            ) : null}

            <Section title={date ? longDate(date) : tr('Время')} style={{ marginTop: 22 }} />
            {slots.loading ? (
              <TimePlaceholder count={slots.previous?.times.length ?? 0} />
            ) : slots.error ? (
              <ErrorBox error={slots.error} onRetry={slots.reload} compact />
            ) : times.length ? (
              <>
                <FadeIn key={slotKey} lift={6} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {times.map((x) => (
                    <Slot key={x} time={x} selected={x === time} onSelect={setTime} />
                  ))}
                </FadeIn>
                {/* The wanted time is taken: wait for it, the patient hears in WhatsApp when someone cancels. */}
                {!moving ? (
                  <Button title={tr('Нужное время занято? Сообщим, если освободится')} variant="ghost" size="sm" icon="notifications-outline" onPress={joinWaitlist} loading={waitBusy} style={{ marginTop: 10 }} />
                ) : null}
              </>
            ) : slots.data?.full && !moving ? (
              <Card tone="amber">
                <Txt v="bodyStrong" color={t.c.amberInk}>
                  {tr('{0} всё занято', date ? chipDay(date).top : '')}
                </Txt>
                <Txt v="caption" color={t.c.amberInk} style={{ marginTop: 4 }}>
                  {tr('Если кто-то отменит запись к {0}, пришлём сообщение в WhatsApp. Окно получит тот, кто запишется первым.', shortFio(d.doctor.name))}
                </Txt>
                <Button title={tr('Сообщить, если освободится')} variant="secondary" size="md" icon="notifications-outline" onPress={joinWaitlist} loading={waitBusy} style={{ marginTop: 12 }} />
              </Card>
            ) : (
              <Empty icon="time-outline" title={tr('Свободного времени нет')} text={tr('Выберите другой день или другого врача.')} />
            )}
          </>
        )}
      </Async>
    </Screen>
  );
}

// Tapping a time only updates the two affected chips, leaving the calendar in place.
const Slot = memo(function Slot({ time, selected, onSelect }: { time: string; selected: boolean; onSelect: (time: string) => void }) {
  return <TimeChip time={time} selected={selected} onPress={() => onSelect(time)} />;
});
