import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View, type TextInputInstance } from 'react-native';

import type { Doctor, Service, Slots } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, chipDay, longDate, money, plural, todayYmd } from '@/lib/format';
import { defaultPlace, getDoctors, getServices, getSlots, mainService, type Place } from '@/lib/catalog';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Card, CategoryArt, Chip, Empty, Icon, Row, Screen, Section, Skeleton, TimeChip, Txt } from '@/ui/kit';
import { confirmHref } from '@/ui/offers';
import { PlaceButton, PlaceSheet } from '@/ui/place';
import { FadeIn, Tap } from '@/ui/motion';
import { MAX_FONT_SCALE, useTheme } from '@/ui/theme';

/** Kept while the app runs, so the catalogue opens on the same clinic and branch next time. */
let lastPlace: Place | null = null;
export const currentPlace = () => lastPlace;

const NEAREST = 'nearest';

export default function Book() {
  const t = useTheme();
  const { api, tick } = useApp();
  const params = useLocalSearchParams<{ focus?: string }>();
  const search = useRef<TextInputInstance>(null);
  const [place, setPlace] = useState<Place | null>(lastPlace);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [day, setDay] = useState<string>(NEAREST);

  useEffect(() => {
    if (place) return;
    defaultPlace(api)
      .then((p) => {
        lastPlace = p;
        setPlace(p);
      })
      .catch(() => {});
  }, [api, place]);

  useEffect(() => {
    if (params.focus) setTimeout(() => search.current?.focus(), 350);
  }, [params.focus]);

  const pick = (p: Place) => {
    lastPlace = p;
    setPlace(p);
    setCategory(null);
    setServiceId(null);
  };

  const services = useLoad<Service[]>(
    async () => (place ? getServices(api, { clinicId: place.clinic.id, branchId: place.branch.id }) : []),
    [place?.clinic.id, place?.branch.id, tick],
  );

  const doctors = useLoad<Doctor[]>(
    async () => (place ? getDoctors(api, { clinicId: place.clinic.id, branchId: place.branch.id, serviceId: serviceId ?? undefined }) : []),
    [place?.clinic.id, place?.branch.id, serviceId, tick],
  );

  const categories = useMemo(() => [...new Set((services.data ?? []).map((s) => s.categoryName))], [services.data]);
  const inCategory = useMemo(() => (services.data ?? []).filter((s) => s.categoryName === category), [services.data, category]);
  const chosen = services.data?.find((s) => s.id === serviceId) ?? null;

  const q = query.trim().toLowerCase();
  const shownDoctors = (doctors.data ?? []).filter((d) => !q || d.name.toLowerCase().includes(q) || d.position.toLowerCase().includes(q));
  const serviceHits = q.length >= 2 ? (services.data ?? []).filter((s) => s.name.toLowerCase().includes(q) || s.categoryName.toLowerCase().includes(q)).slice(0, 6) : [];

  const chooseCategory = (c: string | null) => {
    setCategory(c);
    const first = c ? (services.data ?? []).find((s) => s.categoryName === c) : undefined;
    setServiceId(first?.id ?? null);
  };

  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(todayYmd(), i)), []);

  return (
    <Screen tabs onRefresh={() => void doctors.refresh()} refreshing={doctors.refreshing}>
      <Txt v="title" style={{ marginTop: 8, marginBottom: 14 }}>
        {tr('Запись к врачу')}
      </Txt>
      <PlaceButton place={place} onPress={() => setPicking(true)} />

      <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: t.c.surface, borderRadius: 18, paddingHorizontal: 16, height: 50 }}>
        <Icon name="search" size={20} color={t.c.mist} />
        <TextInput
          ref={search}
          value={query}
          onChangeText={setQuery}
          placeholder={tr('Врач, специальность или услуга')}
          placeholderTextColor={t.c.mist}
          selectionColor={t.c.primary}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          returnKeyType="search"
          style={{ flex: 1, fontFamily: t.font(600), fontSize: 15.5, color: t.c.graphite }}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10}>
            <Icon name="close-circle" size={20} color={t.c.mist} />
          </Pressable>
        ) : null}
      </View>

      {serviceHits.length ? (
        <Card padding={6} style={{ marginTop: 10 }}>
          {serviceHits.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => {
                setCategory(s.categoryName);
                setServiceId(s.id);
                setQuery('');
              }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, opacity: pressed ? 0.7 : 1 })}
            >
              <Icon name="medical-outline" size={18} color={t.c.primaryInk} />
              <View style={{ flex: 1 }}>
                <Txt v="body" lines={1}>
                  {s.name}
                </Txt>
                <Txt v="small">
                  {tr(s.categoryName)} · {money(s.price)}
                </Txt>
              </View>
            </Pressable>
          ))}
        </Card>
      ) : null}

      <Section title={tr('Направления')} style={{ marginTop: 22 }} />
      <Async state={services} compact skeleton={<Skeleton height={104} />}>
        {() =>
          categories.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
              <CategoryTile name={tr('Все врачи')} all selected={!category} index={0} onPress={() => chooseCategory(null)} />
              {categories.map((c, i) => (
                <FadeIn key={c} index={i + 1} lift={0}>
                  <CategoryTile name={c} index={i + 1} selected={category === c} onPress={() => chooseCategory(category === c ? null : c)} />
                </FadeIn>
              ))}
            </ScrollView>
          ) : (
            <Txt v="caption">{tr('Онлайн-запись в этом филиале пока закрыта.')}</Txt>
          )
        }
      </Async>

      {category && inCategory.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          {inCategory.map((s) => (
            <Chip key={s.id} label={s.name} selected={serviceId === s.id} onPress={() => setServiceId(s.id)} />
          ))}
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 16 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        <Chip label={tr('Ближайшее')} sub="⚡︎" selected={day === NEAREST} onPress={() => setDay(NEAREST)} />
        {days.map((d) => {
          const c = chipDay(d);
          return <Chip key={d} label={c.top} sub={c.bottom} selected={day === d} onPress={() => setDay(d)} />;
        })}
      </ScrollView>

      <Section
        title={chosen ? chosen.name : tr('Врачи')}
        style={{ marginTop: 22 }}
        action={doctors.data ? plural(shownDoctors.length, tr('врач'), tr('врача'), tr('врачей')) : undefined}
        onAction={() => {}}
      />
      <Async
        state={doctors}
        skeleton={
          <View style={{ gap: 12 }}>
            <Skeleton height={190} radius={22} />
            <Skeleton height={190} radius={22} />
          </View>
        }
      >
        {() =>
          shownDoctors.length ? (
            <View style={{ gap: 12 }}>
              {place
                ? shownDoctors.map((d, i) => (
                    <FadeIn key={`${place.clinic.id}:${place.branch.id}:${d.id}`} index={i}>
                      <DoctorSlotsCard place={place} doctor={d} service={chosen} day={day === NEAREST ? undefined : day} />
                    </FadeIn>
                  ))
                : null}
            </View>
          ) : (
            <Empty icon="person-outline" title={q ? tr('Никого не нашли') : tr('Свободного времени нет')} text={q ? tr('Проверьте написание или выберите направление.') : tr('Попробуйте другую услугу или филиал.')} />
          )
        }
      </Async>

      <PlaceSheet visible={picking} onClose={() => setPicking(false)} current={place} onPick={pick} />
    </Screen>
  );
}

function CategoryTile({ name, index, selected, onPress, all }: { name: string; index: number; selected: boolean; onPress: () => void; all?: boolean }) {
  const t = useTheme();
  return (
    <Tap
      onPress={onPress}
      scaleTo={0.95}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={{
        width: 112,
        padding: 10,
        borderRadius: 20,
        backgroundColor: selected ? t.c.primaryTint : t.c.surface,
        borderWidth: 1.6,
        borderColor: selected ? t.c.primary : 'transparent',
      }}
    >
      {all ? (
        <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: t.c.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="people" size={24} color="#fff" />
        </View>
      ) : (
        <CategoryArt name={name} index={index} size={48} />
      )}
      <Txt v="label" lines={2} style={{ marginTop: 8, fontSize: 13 }}>
        {all ? name : tr(name)}
      </Txt>
    </Tap>
  );
}

/**
 * A doctor with free times right in the card, as in the reference: the nearest day (or the chosen one),
 * its times as chips, a tap on a time goes straight to the confirmation.
 */
function DoctorSlotsCard({ place, doctor, service, day }: { place: Place; doctor: Doctor; service: Service | null; day?: string }) {
  const router = useRouter();
  const t = useTheme();
  const { api } = useApp();
  const [expanded, setExpanded] = useState(false);

  const data = useLoad<{ service: Service | undefined; slots: Slots | null }>(
    async () => {
      const own = await getServices(api, { clinicId: place.clinic.id, branchId: place.branch.id, doctorId: doctor.id });
      const svc = (service && own.find((s) => s.id === service.id)) || mainService(own);
      if (!svc) return { service: undefined, slots: null };
      const slots = await getSlots(api, { clinicId: place.clinic.id, branchId: place.branch.id, serviceId: svc.id, doctorId: doctor.id, date: day });
      return { service: svc, slots };
    },
    [place.clinic.id, place.branch.id, doctor.id, service?.id, day],
  );

  const svc = data.data?.service;
  const slots = data.data?.slots;
  const times = slots?.date && (!day || slots.date === day) ? slots.times : [];
  const shown = expanded ? times : times.slice(0, 8);

  const openDoctor = () =>
    router.push({
      pathname: '/doctor-page',
      params: { clinicId: place.clinic.id, branchId: String(place.branch.id), doctorId: String(doctor.id), serviceId: svc ? String(svc.id) : '', date: slots?.date ?? day ?? '' },
    });

  return (
    <Card padding={14}>
      <Pressable onPress={openDoctor} style={{ flexDirection: 'row', gap: 12 }}>
        <Avatar name={doctor.name} photo={doctor.photo} size={72} radius={22} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="bodyStrong" lines={2} style={{ fontSize: 16 }}>
            {doctor.name}
          </Txt>
          <Row gap={6}>
            <Txt v="caption" lines={1} style={{ flexShrink: 1 }}>
              {tr(doctor.position) || tr('Врач')}
            </Txt>
            {doctor.rating ? (
              <Row gap={2}>
                <Icon name="star" size={13} color="#F5B301" />
                <Txt v="small" color={t.c.graphite}>
                  {doctor.rating}
                  {doctor.reviewsCount ? ` (${doctor.reviewsCount})` : ''}
                </Txt>
              </Row>
            ) : null}
          </Row>
          {svc ? (
            <Txt v="small" lines={1} color={t.c.primaryInk}>
              {svc.name} · {money(svc.price || doctor.price || 0)}
            </Txt>
          ) : data.loading ? (
            <Skeleton height={12} width="70%" style={{ marginTop: 4 }} />
          ) : null}
        </View>
      </Pressable>

      <View style={{ height: 1, backgroundColor: t.c.line, marginVertical: 12 }} />

      {data.loading ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Skeleton height={38} width={70} radius={14} />
          <Skeleton height={38} width={70} radius={14} />
          <Skeleton height={38} width={70} radius={14} />
        </View>
      ) : data.error ? (
        <Pressable onPress={() => void data.reload()}>
          <Txt v="caption" color={t.c.coralInk}>
            {tr('Не удалось загрузить время. Нажмите, чтобы повторить.')}
          </Txt>
        </Pressable>
      ) : times.length ? (
        <>
          <Row gap={6} style={{ marginBottom: 10 }}>
            <Icon name="calendar-outline" size={15} color={t.c.slate} />
            <Txt v="small" color={t.c.slate} style={{ flex: 1 }} lines={1}>
              {longDate(slots!.date!)} · {place.branch.address ?? place.branch.name}
            </Txt>
          </Row>
          <FadeIn lift={6} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {shown.map((time) => (
              <TimeChip
                key={time}
                time={time}
                onPress={() =>
                  router.push(
                    confirmHref({
                      clinicId: place.clinic.id,
                      branchId: place.branch.id,
                      doctorId: doctor.id,
                      serviceId: svc!.id,
                      date: slots!.date!,
                      time,
                      doctorName: doctor.name,
                      doctorPhoto: doctor.photo,
                      serviceName: svc!.name,
                      price: svc!.price || doctor.price,
                      branchName: place.branch.name,
                      clinicName: place.clinic.name,
                    }),
                  )
                }
              />
            ))}
            {times.length > 8 && !expanded ? (
              <Pressable onPress={() => setExpanded(true)} style={{ height: 38, paddingHorizontal: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surfaceAlt }}>
                <Txt v="label" color={t.c.slate}>
                  {tr('Ещё {0}', times.length - 8)}
                </Txt>
              </Pressable>
            ) : null}
          </FadeIn>
          <Pressable onPress={openDoctor} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 12 }} hitSlop={6}>
            <Txt v="label" color={t.c.primaryInk}>
              {tr('Другие дни')}
            </Txt>
            <Icon name="chevron-forward" size={16} color={t.c.primaryInk} />
          </Pressable>
        </>
      ) : (
        <Pressable onPress={openDoctor} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="time-outline" size={17} color={t.c.slate} />
          <Txt v="caption" style={{ flex: 1 }}>
            {day
              ? slots?.availableDates.length
                ? tr('В этот день записи нет. Ближайшее: {0}', longDate(slots.availableDates.find((d) => d > day) ?? slots.availableDates[0]))
                : tr('В этот день записи нет.')
              : tr('Свободного времени нет. Можно встать в лист ожидания.')}
          </Txt>
          <Icon name="chevron-forward" size={16} color={t.c.mist} />
        </Pressable>
      )}
    </Card>
  );
}
