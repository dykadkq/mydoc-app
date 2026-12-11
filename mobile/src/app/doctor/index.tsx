import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import type { Appointment, DoctorClinic, Schedule } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, chipDay, firstName, greeting, longDate, plural, todayYmd, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Badge, Card, Chip, DemoBadge, Empty, Row, Screen, Skeleton, statusTone, Txt } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

let lastPick: { clinicId: string; branchId: number | null } | null = null;

/** The doctor's day: work hours and visits, with the patient's age and service. A tap opens the card. */
export default function DoctorSchedule() {
  const router = useRouter();
  const t = useTheme();
  const { api, session, tick } = useApp();
  const [clinicId, setClinicId] = useState<string | null>(lastPick?.clinicId ?? null);
  const [branchId, setBranchId] = useState<number | null>(lastPick?.branchId ?? null);
  const [date, setDate] = useState(todayYmd());

  const clinics = useLoad(() => api.get<DoctorClinic[]>('/doctor/clinics'), []);
  useEffect(() => {
    if (!clinicId && clinics.data?.length) setClinicId(clinics.data[0].id);
  }, [clinics.data, clinicId]);
  useEffect(() => {
    if (clinicId) lastPick = { clinicId, branchId };
  }, [clinicId, branchId]);

  const clinic = clinics.data?.find((c) => c.id === clinicId);
  const schedule = useLoad<Schedule | null>(
    async () => (clinicId ? api.get<Schedule>(`/doctor/clinics/${clinicId}/schedule`, { date, branchId }) : null),
    [clinicId, branchId, date, tick],
    { focus: true },
  );

  const days = useMemo(() => Array.from({ length: 17 }, (_, i) => addDays(todayYmd(), i - 3)), []);
  const active = (schedule.data?.appointments ?? []).filter((a) => a.status !== 'cancelled');

  return (
    <Screen tabs onRefresh={() => void schedule.refresh()} refreshing={schedule.refreshing}>
      <Txt v="caption" style={{ marginTop: 8 }}>
        {greeting()}
      </Txt>
      <Txt v="title">{firstName(session?.name ?? '')}</Txt>

      {clinics.data && clinics.data.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 14 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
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
            <Txt v="small" color={t.c.primaryInk}>
              {schedule.data?.workHours.length ? tr('Приём: {0}', schedule.data.workHours.map((w) => `${w.from}–${w.to}`).join(', ')) : tr('По графику приёма нет')}
            </Txt>
          </View>
          {clinic?.mode === 'demo' ? <DemoBadge /> : null}
          <Txt v="title" color={t.c.primaryInk}>
            {active.length}
          </Txt>
        </Row>
      </Card>

      <View style={{ marginTop: 14 }}>
        <Async
          state={schedule}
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
                  <FadeIn key={a.id} index={i}>
                  <VisitItem
                    a={a}
                    onPress={() =>
                      a.patient &&
                      router.push({ pathname: '/patient-card', params: { clinicId: a.clinicId, patientId: String(a.patient.id), appointmentId: a.status === 'cancelled' ? '' : String(a.id) } })
                    }
                  />
                  </FadeIn>
                ))}
                <Txt v="small" center style={{ marginTop: 6 }}>
                  {plural(active.length, tr('пациент'), tr('пациента'), tr('пациентов'))}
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

function VisitItem({ a, onPress }: { a: Appointment; onPress: () => void }) {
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
        <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: t.c.line }} />
        <View style={{ flex: 1, gap: 3 }}>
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
        </View>
      </Row>
    </Card>
  );
}
