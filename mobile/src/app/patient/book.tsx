import { useLocalSearchParams, useRouter } from 'expo-router';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View, type TextInputInstance } from 'react-native';

import type { Doctor, Service, Slots } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, longDate, money, plural, todayYmd } from '@/lib/format';
import { defaultPlace, getBranches, getDoctors, getServices, getSlots, mainService, type Place } from '@/lib/catalog';
import { useLoad } from '@/lib/useLoad';
import { favKey, toggleFavorite, useFavorites } from '@/lib/favorites';
import { useApp } from '@/state/app';
import { Async, Avatar, Button, Card, CategoryArt, Chip, DayChip, Empty, ErrorBox, Field, Icon, Row, Screen, Section, Sheet, Skeleton, TimeChip, TimePlaceholder, Txt } from '@/ui/kit';
import { confirmHref } from '@/ui/offers';
import { PlaceButton, PlaceSheet } from '@/ui/place';
import { FadeIn, SelectionPop, Tap } from '@/ui/motion';
import { MAX_FONT_SCALE, useTheme } from '@/ui/theme';

/** Kept while the app runs, so the catalogue opens on the same clinic and branch next time. */
let lastPlace: Place | null = null;
export const currentPlace = () => lastPlace;

const NEAREST = 'nearest';

export default function Book() {
  const t = useTheme();
  const { api, tick } = useApp();
  // q: opened from a relative's screening invitation or another screen with a search already in mind.
  const params = useLocalSearchParams<{ focus?: string; q?: string }>();
  const search = useRef<TextInputInstance>(null);
  const [picked, setPicked] = useState<Place | null>(lastPlace);
  const initialPlace = useLoad(async () => lastPlace ?? defaultPlace(api), [api]);
  const place = picked ?? initialPlace.data ?? null;
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [specialty, setSpecialty] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [day, setDay] = useState<string>(NEAREST);
  const [onlyFav, setOnlyFav] = useState(false);
  const [symptoms, setSymptoms] = useState(false);
  const favorites = useFavorites();

  useEffect(() => {
    if (place) lastPlace = place;
  }, [place]);

  useEffect(() => {
    if (params.focus) setTimeout(() => search.current?.focus(), 350);
  }, [params.focus]);

  useEffect(() => {
    if (params.q) {
      setSpecialty(null);
      setCategory(null);
      setServiceId(null);
      setQuery(params.q);
    }
  }, [params.q]);

  const pick = (p: Place) => {
    setPicked(p);
    setQuery('');
    setDay(NEAREST);
    setSpecialty(null);
    setCategory(null);
    setServiceId(null);
    // Favourites belong to a clinic: the filter left on would show an empty list in the next one.
    setOnlyFav(false);
  };

  // Keep the placeholders until the first branch is known. An empty list means the server returned no results.
  const placeKey = place ? `${place.clinic.id}:${place.branch.id}` : '';
  const clinic = place?.clinic;
  const branches = useLoad(
    async () => clinic ? getBranches(api, clinic.id) : [],
    [tick], { key: clinic?.id ?? '' },
  );
  const services = useLoad<Service[] | undefined>(
    async () => (place ? getServices(api, { clinicId: place.clinic.id, branchId: place.branch.id }) : undefined),
    [tick], { key: placeKey },
  );

  const doctors = useLoad<Doctor[] | undefined>(
    async () => (place ? getDoctors(api, { clinicId: place.clinic.id, branchId: place.branch.id, serviceId: serviceId ?? undefined }) : undefined),
    [tick], { key: `${placeKey}:${serviceId}` },
  );

  const categories = useMemo(() => [...new Set((services.data ?? []).map((s) => s.categoryName))], [services.data]);
  const inCategory = useMemo(() => (services.data ?? []).filter((s) => s.categoryName === category), [services.data, category]);
  const chosen = services.data?.find((s) => s.id === serviceId) ?? null;
  const specialties = useMemo(() => [...new Set((doctors.data ?? []).map((d) => d.position.trim()).filter(Boolean))], [doctors.data]);

  const q = query.trim().toLowerCase();
  const favCount = place ? (doctors.data ?? []).filter((d) => favorites.has(favKey(place.clinic.id, d.id))).length : 0;
  const shownDoctors = (doctors.data ?? [])
    .filter((d) => !specialty || d.position.trim() === specialty)
    .filter((d) => !q || d.name.toLowerCase().includes(q) || d.position.toLowerCase().includes(q))
    .filter((d) => !onlyFav || (place && favorites.has(favKey(place.clinic.id, d.id))))
    // Favourites first even without the filter: the doctors a patient goes back to are at the top.
    .sort((a, b) => (place ? Number(favorites.has(favKey(place.clinic.id, b.id))) - Number(favorites.has(favKey(place.clinic.id, a.id))) : 0));
  const serviceHits = q.length >= 2 ? (services.data ?? []).filter((s) => s.name.toLowerCase().includes(q) || s.categoryName.toLowerCase().includes(q)).slice(0, 6) : [];

  const chooseCategory = (c: string | null) => {
    setSpecialty(null);
    setCategory(c);
    const first = c ? (services.data ?? []).find((s) => s.categoryName === c) : undefined;
    setServiceId(first?.id ?? null);
  };

  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(todayYmd(), i)), []);

  if (!place && initialPlace.error) {
    return (
      <Screen tabs>
        <Txt v="title" style={{ marginTop: 8, marginBottom: 14 }}>{tr('Запись к врачу')}</Txt>
        <ErrorBox error={initialPlace.error} onRetry={() => void initialPlace.reload()} />
      </Screen>
    );
  }

  return (
    <Screen tabs onRefresh={() => void doctors.refresh()} refreshing={doctors.refreshing}>
      <Txt v="title" style={{ marginTop: 8, marginBottom: 14 }}>
        {tr('Запись к врачу')}
      </Txt>
      <PlaceButton place={place} onPress={() => setPicking(true)} />
      {clinic && branches.data && branches.data.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 8 }}>
          {branches.data.map((branch) => (
            <Chip key={branch.id} icon="location-outline" label={branch.name} selected={branch.id === place?.branch.id}
              onPress={() => { if (branch.id !== place?.branch.id) pick({ clinic, branch }); }} />
          ))}
        </ScrollView>
      )}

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
                setSpecialty(null);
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

      {specialties.length > 0 && (
        <>
          <Section title={tr('Специальности')} style={{ marginTop: 18 }} />
          <ScrollView key={placeKey} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            <Chip label={tr('Все врачи')} selected={!specialty} onPress={() => setSpecialty(null)} />
            {specialties.map((position) => (
              <Chip key={position} label={tr(position)} selected={specialty === position}
                onPress={() => setSpecialty(specialty === position ? null : position)} />
            ))}
          </ScrollView>
        </>
      )}
      <Card padding={14} style={{ marginTop: 12 }} onPress={() => setSymptoms(true)}>
        <Row gap={12}>
          <Icon name="chatbubble-ellipses-outline" size={22} color={t.c.primaryInk} />
          <View style={{ flex: 1 }}>
            <Txt v="bodyStrong">{tr('Не знаете, к какому врачу?')}</Txt>
            <Txt v="small">{tr('Опишите, что беспокоит, и мы подскажем специалиста')}</Txt>
          </View>
          <Icon name="chevron-forward" size={18} color={t.c.mist} />
        </Row>
      </Card>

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
            <Chip key={s.id} label={s.name} selected={serviceId === s.id} onPress={() => { setSpecialty(null); setServiceId(s.id); }} />
          ))}
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 16 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        <Chip label={favCount ? tr('Избранные ({0})', String(favCount)) : tr('Избранные')} icon={onlyFav ? 'heart' : 'heart-outline'} selected={onlyFav} onPress={() => setOnlyFav(!onlyFav)} />
        <Chip label={tr('Ближайшее')} selected={day === NEAREST} onPress={() => setDay(NEAREST)} />
        {days.map((d) => <DayChip key={d} day={d} selected={day === d} onSelect={setDay} />)}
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
            onlyFav ? (
              <Empty icon="heart-outline" title={tr('Избранных врачей пока нет')} text={tr('Нажмите на сердечко в карточке врача, и он появится здесь.')} />
            ) : <Empty icon="person-outline" title={q ? tr('Никого не нашли') : tr('Свободного времени нет')} text={q ? tr('Проверьте написание или выберите направление.') : tr('Попробуйте другую услугу или филиал.')} />
          )
        }
      </Async>

      <PlaceSheet visible={picking} onClose={() => setPicking(false)} current={place} onPick={pick} />
      <SymptomSheet
        visible={symptoms}
        onClose={() => setSymptoms(false)}
        onPick={(search) => {
          setSymptoms(false);
          setSpecialty(null);
          setOnlyFav(false);
          setCategory(null);
          setServiceId(null);
          setQuery(search);
        }}
      />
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
const DoctorSlotsCard = memo(function DoctorSlotsCard({ place, doctor, service, day }: { place: Place; doctor: Doctor; service: Service | null; day?: string }) {
  const router = useRouter();
  const t = useTheme();
  const { api } = useApp();
  const slotKey = [place.clinic.id, place.branch.id, doctor.id, service?.id, day].join(':');
  const [expandedKey, setExpandedKey] = useState('');
  const expanded = expandedKey === slotKey;
  const fav = favKey(place.clinic.id, doctor.id);
  const isFav = useFavorites().has(fav);

  const data = useLoad<{ service: Service | undefined; slots: Slots | null }>(
    async () => {
      const own = await getServices(api, { clinicId: place.clinic.id, branchId: place.branch.id, doctorId: doctor.id });
      const svc = service ? own.find((s) => s.id === service.id) : mainService(own);
      if (!svc) return { service: undefined, slots: null };
      const slots = await getSlots(api, { clinicId: place.clinic.id, branchId: place.branch.id, serviceId: svc.id, doctorId: doctor.id, date: day });
      return { service: svc, slots };
    },
    [], { key: slotKey },
  );

  const svc = data.data?.service ?? service;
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
      <Pressable
        onPress={() => toggleFavorite(fav)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={isFav ? tr('Убрать из избранных') : tr('В избранные')}
        style={{ position: 'absolute', top: 12, right: 12, zIndex: 2 }}
      >
        <SelectionPop selected={isFav}>
          <Icon name={isFav ? 'heart' : 'heart-outline'} size={22} color={isFav ? t.c.coral : t.c.mist} />
        </SelectionPop>
      </Pressable>
      <Pressable onPress={openDoctor} style={{ flexDirection: 'row', gap: 12, paddingRight: 24 }}>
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
        <View style={{ gap: 10 }}>
          <Skeleton height={16} width="65%" />
          <TimePlaceholder count={Math.min(data.previous?.slots?.times.length ?? 0, 9)} />
          <Skeleton height={18} width={90} />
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
          <FadeIn key={slotKey} lift={6} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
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
              <Tap onPress={() => setExpandedKey(slotKey)} accessibilityRole="button" style={{ height: 38, paddingHorizontal: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surfaceAlt }}>
                <Txt v="label" color={t.c.slate}>
                  {tr('Ещё {0}', times.length - 8)}
                </Txt>
              </Tap>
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
});

type TriageAnswer = { urgent: string | null; matches: { specialty: string; search: string; because: string[] }[] };

/** «Что беспокоит?»: the gateway matches the words with specialties; a hint, not a diagnosis. */
function SymptomSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (search: string) => void }) {
  const t = useTheme();
  const { api } = useApp();
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<TriageAnswer | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = async () => {
    if (text.trim().length < 3) return;
    setBusy(true);
    try {
      setAnswer(await api.post<TriageAnswer>('/triage', { text: text.trim() }));
    } catch {
      setAnswer(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={tr('Что беспокоит?')}>
      <Field
        value={text}
        onChangeText={(s) => {
          setText(s);
          setAnswer(null);
        }}
        multiline
        placeholder={tr('Например: третий день температура и кашель')}
        accessibilityLabel={tr('Что беспокоит')}
      />
      <Button title={tr('Подобрать врача')} onPress={ask} loading={busy} style={{ marginTop: 12 }} />
      {answer?.urgent ? (
        <Card tone="coral" padding={14} style={{ marginTop: 12 }}>
          <Txt v="bodyStrong" color={t.c.coralInk}>
            {tr(answer.urgent)}
          </Txt>
        </Card>
      ) : null}
      {answer?.matches.length ? (
        <View style={{ marginTop: 12, gap: 8 }}>
          {answer.matches.map((m) => (
            <Card key={m.specialty} padding={14} onPress={() => onPick(m.search)}>
              <Row gap={12}>
                <View style={{ flex: 1 }}>
                  <Txt v="bodyStrong">{tr(m.specialty)}</Txt>
                  <Txt v="small">{m.because.length ? tr('Потому что: {0}', m.because.join(', ')) : tr('Начните с терапевта: он посмотрит и направит дальше')}</Txt>
                </View>
                <Icon name="chevron-forward" size={18} color={t.c.mist} />
              </Row>
            </Card>
          ))}
          <Txt v="small" style={{ marginTop: 4 }}>
            {tr('Это подсказка по словам, а не диагноз. Диагноз ставит врач.')}
          </Txt>
        </View>
      ) : null}
    </Sheet>
  );
}
