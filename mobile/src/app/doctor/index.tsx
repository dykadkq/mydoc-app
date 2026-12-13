import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import type { Appointment, DoctorClinic, Schedule } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, chipDay, firstName, greeting, longDate, plural, todayYmd, years } from '@/lib/format';
import { mergeSchedules, overlapText, visitKey, type Overlap } from '@/lib/schedule';
import { useLoad } from '@/lib/useLoad';
import { DoctorQueue } from '@/ui/doctorqueue';
import { DoctorToday } from '@/ui/doctortoday';
import { useApp } from '@/state/app';
import { Async, Avatar, Badge, Button, Card, Chip, DemoBadge, Empty, Icon, IconButton, Row, Screen, Skeleton, statusTone, Txt } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

/** The doctor's day: work hours and visits, with the patient's age and service. A tap opens the card. */
export default function DoctorSchedule() {
  const router = useRouter();
  const t = useTheme();
  const { api, session, tick } = useApp();
  const [clinicId, setClinicId] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<number | null>(null);
  const [date, setDate] = useState(todayYmd());

  const clinics = useLoad(() => api.get<DoctorClinic[]>('/doctor/clinics'), []);
  const all = clinics.data ?? [];
  const clinic = all.length === 1 ? all[0] : all.find((c) => c.id === clinicId);
  const selected = clinic ? [clinic] : all;
  const combined = selected.length > 1;
  const colors = [t.c.primaryInk, t.c.emeraldInk, t.c.coralInk, t.c.amberInk];
  const colorOf = (id: string) => colors[all.findIndex((c) => c.id === id) % colors.length];
  const filter = JSON.stringify([date, branchId, selected.map((c) => c.id)]);
  const schedule = useLoad(async () => {
    if (!clinics.data) return;
    const rows = await Promise.all(selected.map((c) =>
      api.get<Schedule>(`/doctor/clinics/${c.id}/schedule`, { date, branchId: combined ? null : branchId })));
    return { filter, ...mergeSchedules(rows), shifts: rows.map((s) => s.workHours.map((w) => `${w.from}–${w.to}`).join(', ')) };
  }, [filter, tick, clinics.data], { focus: true });
  const day = schedule.data?.filter === filter ? schedule.data : undefined;

  const days = useMemo(() => Array.from({ length: 17 }, (_, i) => addDays(todayYmd(), i - 3)), []);

  return (
    <Screen tabs onRefresh={() => void schedule.refresh()} refreshing={schedule.refreshing}>
      <Row style={{ marginTop: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <View>
          <Txt v="caption">{greeting()}</Txt>
          <Txt v="title">{firstName(session?.name ?? '')}</Txt>
        </View>
        <Row gap={8}>
          <IconButton icon="search" label={tr('Поиск пациента')} onPress={() => router.push('/doctor-search')} />
          <Button title={tr('Сообщить о поломке')} icon="construct-outline" variant="tint" size="sm"
            onPress={() => router.push({ pathname: '/outages', params: { clinicId: clinic?.id ?? '', branchId: branchId?.toString() ?? '' } })} />
        </Row>
      </Row>

      {clinics.data && clinics.data.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 14 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          <Chip label={tr('Все клиники')} icon="business-outline" selected={combined} onPress={() => { setClinicId(null); setBranchId(null); }} />
          {clinics.data.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={c.id === clinicId}
              onPress={() => {
                setClinicId(c.id);
                setBranchId(null);
              }}
            />
          ))}
        </ScrollView>
      ) : null}
      {clinic && clinic.branches.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 10 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          <Chip label={tr('Все филиалы')} icon="business-outline" selected={branchId === null} onPress={() => setBranchId(null)} />
          {clinic.branches.map((b) => (
            <Chip key={b.id} label={b.name} selected={b.id === branchId} onPress={() => setBranchId(b.id)} />
          ))}
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 14 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }} contentOffset={{ x: 3 * 66, y: 0 }}>
        {days.map((d) => {
          const c = chipDay(d);
          return <Chip key={d} label={c.top} sub={c.bottom} selected={d === date} onPress={() => setDate(d)} />;
        })}
      </ScrollView>

      <Card tone="primary" style={{ marginTop: 16 }} padding={14}>
        <Row>
          <View style={{ flex: 1 }}>
            <Txt v="bodyStrong" color={t.c.primaryInk}>
              {longDate(date)}
            </Txt>
            {day?.shifts.map((hours, i) => (
              <Txt key={selected[i].id} v="small" color={combined ? colorOf(selected[i].id) : t.c.primaryInk} style={{ marginTop: 3 }}>
                {combined ? `${selected[i].name} · ` : ''}
                {hours ? (combined ? hours : tr('Приём: {0}', hours)) : tr('По графику приёма нет')}
              </Txt>
            ))}
          </View>
          {selected.length && selected.every((c) => c.mode === 'demo') ? <DemoBadge /> : null}
          <Txt v="title" color={t.c.primaryInk}>
            {day?.count ?? '–'}
          </Txt>
        </Row>
      </Card>

      {day && <DoctorQueue visits={day.appointments} clinics={selected} />}

      {date === todayYmd() && day ? (
        <DoctorToday
          appointments={day.appointments}
          shifts={day.shifts}
          onOpen={(a) =>
            router.push({ pathname: '/patient-card', params: { clinicId: a.clinicId, patientId: String(a.patient?.id ?? ''), appointmentId: String(a.id) } })
          }
        />
      ) : null}

      <View style={{ marginTop: 14 }}>
        <Async
          state={{ ...schedule, data: day, error: clinics.error || schedule.error, reload: clinics.error ? clinics.reload : schedule.reload }}
          skeleton={
            <View style={{ gap: 10 }}>
              <Skeleton height={80} radius={22} />
              <Skeleton height={80} radius={22} />
            </View>
          }
        >
          {(s) =>
            s && s.appointments.length ? (
              <View style={{ gap: 10 }}>
                {s.appointments.map((a, i) => (
                  <FadeIn key={visitKey(a)} index={i}>
                  <VisitItem
                    a={a}
                    clinicColor={combined ? colorOf(a.clinicId) : undefined}
                    overlaps={s.conflicts.get(visitKey(a)) ?? []}
                    onPress={() =>
                      a.patient &&
                      router.push({ pathname: '/patient-card', params: { clinicId: a.clinicId, patientId: String(a.patient.id), appointmentId: a.status === 'cancelled' ? '' : String(a.id) } })
                    }
                  />
                  </FadeIn>
                ))}
                <Txt v="small" center style={{ marginTop: 6 }}>
                  {plural(s.count, tr('пациент'), tr('пациента'), tr('пациентов'))}
                </Txt>
              </View>
            ) : (
              <Empty icon="cafe-outline" title={tr('Записей нет')} text={tr('На этот день к вам никто не записан.')} />
            )
          }
        </Async>
      </View>
    </Screen>
  );
}

function VisitItem({ a, clinicColor, overlaps, onPress }: { a: Appointment; clinicColor?: string; overlaps: Overlap[]; onPress: () => void }) {
  const t = useTheme();
  const cancelled = a.status === 'cancelled';
  return (
    <Card onPress={onPress} padding={12} style={cancelled ? { opacity: 0.55 } : undefined}>
      <Row gap={12} align="flex-start">
        <View style={{ width: 58, alignItems: 'center', paddingTop: 2 }}>
          <Txt v="heading" color={t.c.primaryInk}>
            {a.timeFrom}
          </Txt>
          <Txt v="small">{a.timeTo}</Txt>
        </View>
        <View style={{ width: clinicColor ? 3 : 1, borderRadius: 2, alignSelf: 'stretch', backgroundColor: clinicColor ?? t.c.line }} />
        <View style={{ flex: 1, gap: 3 }}>
          {clinicColor ? <Txt v="label" color={clinicColor}>{a.clinicName}</Txt> : null}
          <Row gap={8}>
            <Avatar name={a.patient?.fio ?? '?'} size={30} radius={10} tint={[t.c.coralTint, t.c.coralInk]} />
            <Txt v="bodyStrong" lines={1} style={{ flex: 1 }}>
              {a.patient?.fio ?? tr('Пациент')}
            </Txt>
          </Row>
          <Txt v="small" lines={1}>
            {a.patient?.age != null ? `${years(a.patient.age)} · ` : ''}
            {a.services.map((s) => s.name).join(', ')}
          </Txt>
          <Row gap={6} style={{ marginTop: 2 }}>
            <Badge label={tr(a.statusLabel)} tone={statusTone(a.status)} />
            <Txt v="small" lines={1} style={{ flexShrink: 1 }}>
              {a.branchName}
            </Txt>
          </Row>
          {overlaps.length ? (
            // With what and when: the doctor sees at once which clinic to call to move one of the two.
            <Row gap={6} align="flex-start" style={{ marginTop: 4, backgroundColor: t.c.amberTint, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5 }}>
              <Icon name="alert-circle-outline" size={15} color={t.c.amberInk} />
              <Txt v="small" color={t.c.amberInk} style={{ flex: 1 }}>
                {tr('Наложение: {0}', overlaps.map(overlapText).join('; '))}
              </Txt>
            </Row>
          ) : null}
        </View>
      </Row>
    </Card>
  );
}
