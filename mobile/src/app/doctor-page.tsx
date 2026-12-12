import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { errorText } from '@/api/client';
import type { Doctor, Service, Slots } from '@/api/types';
import { tr } from '@/i18n';
import { chipDay, duration, longDate, money, shortFio } from '@/lib/format';
import { getBranches, getClinics, getDoctors, getServices, getSlots, mainService } from '@/lib/catalog';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Button, Card, Chip, Empty, Icon, Loading, Row, Screen, Section, Skeleton, TimeChip, Txt, useToast } from '@/ui/kit';
import { confirmHref } from '@/ui/offers';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

type Params = { clinicId: string; branchId: string; doctorId: string; serviceId?: string; date?: string; moveId?: string };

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
  const [serviceId, setServiceId] = useState<number | null>(p.serviceId ? Number(p.serviceId) : null);
  const [date, setDate] = useState<string | undefined>(p.date || undefined);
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

  useEffect(() => {
    if (!info.data || serviceId) return;
    const s = mainService(info.data.services);
    if (s) setServiceId(s.id);
  }, [info.data, serviceId]);

  const slots = useLoad<Slots | null>(
    async () => (serviceId ? getSlots(api, { clinicId, branchId, serviceId, doctorId, date }) : null),
    [serviceId, date],
  );

  // The gateway answers with the nearest day when the asked one is empty: follow it.
  useEffect(() => {
    if (slots.data?.date && !date) setDate(slots.data.date);
  }, [slots.data, date]);

  const service: Service | undefined = info.data?.services.find((s) => s.id === serviceId);
  const days = slots.data ? [...new Set([...(slots.data.availableDates ?? []), ...(slots.data.date ? [slots.data.date] : [])])].sort().slice(0, 30) : [];
  const times = slots.data?.date === date ? (slots.data?.times ?? []) : [];

  const next = () => {
    if (!info.data || !service || !date || !time) return;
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
    router.push({ ...href, params: { ...href.params, moveId: p.moveId ?? '' } });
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
        time && date ? (
          <Button title={moving ? tr('Перенести на {0}, {1}', chipDay(date).top.toLowerCase(), time) : tr('Записаться на {0}', time)} onPress={next} />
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
                      <Pressable
                        key={s.id}
                        onPress={() => {
                          setServiceId(s.id);
                          setTime(null);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: on ? t.c.primaryTint : t.c.surface, borderWidth: 1.6, borderColor: on ? t.c.primary : 'transparent' }}
                      >
                        <Icon name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? t.c.primary : t.c.mist} />
                        <View style={{ flex: 1 }}>
                          <Txt v="bodyStrong">{s.name}</Txt>
                          <Txt v="small">
                            {duration(s.durationMin)} · {tr(s.categoryName)}
                          </Txt>
                        </View>
                        <Txt v="bodyStrong">{money(s.price)}</Txt>
                      </Pressable>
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
                {days.map((d2) => {
                  const c = chipDay(d2);
                  return (
                    <Chip
                      key={d2}
                      label={c.top}
                      sub={c.bottom}
                      selected={d2 === date}
                      onPress={() => {
                        setDate(d2);
                        setTime(null);
                      }}
                    />
                  );
                })}
              </ScrollView>
            ) : null}

            <Section title={date ? longDate(date) : tr('Время')} style={{ marginTop: 22 }} />
            {slots.loading ? (
              <Loading compact />
            ) : times.length ? (
              <>
                <FadeIn key={date} lift={8} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {times.map((x) => (
                    <TimeChip key={x} time={x} selected={x === time} onPress={() => setTime(x)} />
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
