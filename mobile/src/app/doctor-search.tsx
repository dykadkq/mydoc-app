import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { errorText } from '@/api/client';
import type { DoctorClinic, DoctorPatientItem, DoctorPatientsResponse } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate, plural, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Button, Card, Chip, Empty, Field, Loading, Row, Screen, Section, Skeleton, Txt } from '@/ui/kit';

type Found = { id: number; fio: string; age: number | null; phone: string | null; iin: string | null };

const PAGE = 12;

/** Shows the doctor's real patients right away (1 tap opens the card) and filters by IIN, phone or surname. */
export default function DoctorSearch() {
  const router = useRouter();
  const { api } = useApp();
  const clinics = useLoad(() => api.get<DoctorClinic[]>('/doctor/clinics'), []);
  const [clinicId, setClinicId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState<DoctorPatientItem[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalOverride, setTotalOverride] = useState<number | null>(null);
  const [moreLeft, setMoreLeft] = useState<boolean | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clinic = clinicId ?? clinics.data?.[0]?.id ?? null;

  const mine = useLoad<DoctorPatientsResponse | null>(
    async () => (clinic ? api.get<DoctorPatientsResponse>(`/doctor/clinics/${clinic}/patients`, { limit: PAGE }) : null),
    [clinic],
  );

  useEffect(() => {
    setExtra([]);
    setTotalOverride(null);
    setMoreLeft(null);
  }, [clinic]);

  const searching = q.trim().length >= 3;

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    setError(null);
    const text = q.trim();
    if (!clinic || text.length < 3) {
      setFound(null);
      return;
    }
    // Waits until the doctor stops typing: a live clinic allows one request every two seconds.
    timer.current = setTimeout(async () => {
      setBusy(true);
      try {
        setFound(await api.get<Found[]>(`/doctor/clinics/${clinic}/patients/search`, { q: text }));
      } catch (e) {
        setFound(null);
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    }, 600);
  }, [q, clinic, api]);

  const list = [...(mine.data?.patients ?? []), ...extra];
  const total = totalOverride ?? mine.data?.total ?? 0;
  const hasMore = moreLeft ?? mine.data?.truncated ?? false;

  const loadMore = async () => {
    if (!clinic || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await api.get<DoctorPatientsResponse>(`/doctor/clinics/${clinic}/patients`, { limit: PAGE, offset: list.length });
      setExtra((prev) => {
        const seen = new Set([...(mine.data?.patients ?? []).map((p) => p.id), ...prev.map((p) => p.id)]);
        return [...prev, ...next.patients.filter((p) => !seen.has(p.id))];
      });
      setTotalOverride(next.total);
      setMoreLeft(next.truncated);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoadingMore(false);
    }
  };

  const openCard = (patientId: number) =>
    router.push({ pathname: '/patient-card', params: { clinicId: clinic ?? '', patientId: String(patientId), appointmentId: '' } });

  return (
    <Screen
      title={tr('Мои пациенты')}
      back
      keyboard
      onRefresh={() => {
        setExtra([]);
        setMoreLeft(null);
        void mine.refresh();
      }}
      refreshing={mine.refreshing}
    >
      {clinics.data && clinics.data.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginBottom: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          {clinics.data.map((c) => (
            <Chip key={c.id} label={c.name} selected={c.id === clinic} onPress={() => setClinicId(c.id)} />
          ))}
        </ScrollView>
      ) : null}
      <Field value={q} onChangeText={setQ} placeholder={tr('ИИН, телефон или фамилия')} autoCorrect={false} accessibilityLabel={tr('Поиск пациента')} />
      <Txt v="small" style={{ marginTop: 8, marginLeft: 4 }}>
        {tr('Только ваши пациенты: те, кто хоть раз был к вам записан.')}
      </Txt>

      {searching ? (
        <View style={{ marginTop: 14, gap: 10 }}>
          {busy ? <Loading compact /> : null}
          {error ? <Txt v="caption">{error}</Txt> : null}
          {found && !found.length && !busy ? <Empty icon="search-outline" title={tr('Никого не нашли')} text={tr('Проверьте ИИН или фамилию.')} /> : null}
          {found?.map((p) => (
            <Card key={p.id} padding={14} onPress={() => openCard(p.id)}>
              <Row gap={12}>
                <Avatar name={p.fio} size={44} radius={14} />
                <View style={{ flex: 1 }}>
                  <Txt v="bodyStrong">{p.fio}</Txt>
                  <Txt v="small">{[p.age !== null ? years(p.age) : null, p.iin ? tr('ИИН {0}', p.iin) : null, p.phone].filter(Boolean).join(' · ')}</Txt>
                </View>
              </Row>
            </Card>
          ))}
        </View>
      ) : (
        <>
          <Section title={total ? tr('Мои пациенты ({0})', total) : tr('Мои пациенты')} style={{ marginTop: 16 }} />
          <Async
            state={mine}
            skeleton={
              <View style={{ gap: 10 }}>
                <Skeleton height={76} radius={20} />
                <Skeleton height={76} radius={20} />
                <Skeleton height={76} radius={20} />
              </View>
            }
          >
            {() =>
              list.length ? (
                <View style={{ gap: 10 }}>
                  {list.map((p) => (
                    <Card key={p.id} padding={14} onPress={() => openCard(p.id)}>
                      <Row gap={12} align="flex-start">
                        <Avatar name={p.fio} size={44} radius={14} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Txt v="bodyStrong">{p.fio}</Txt>
                          <Txt v="small">
                            {[p.age !== null ? years(p.age) : null, p.iin ? tr('ИИН {0}', p.iin) : null, p.phone].filter(Boolean).join(' · ')}
                          </Txt>
                          <Txt v="small">
                            {p.visitCount > 0
                              ? tr('{0} · {1}, {2}', plural(p.visitCount, tr('визит'), tr('визита'), tr('визитов')), fullDate(p.lastDate), p.lastTime)
                              : tr('Только отмена ({0}) · {1}', p.cancelledCount, fullDate(p.lastDate))}
                          </Txt>
                          {p.lastServices.length || p.lastBranchName ? (
                            <Txt v="small" lines={1}>
                              {[p.lastBranchName, p.lastServices.join(', ')].filter(Boolean).join(' · ')}
                            </Txt>
                          ) : null}
                        </View>
                      </Row>
                    </Card>
                  ))}
                  {hasMore ? (
                    <Button
                      variant="tint"
                      size="md"
                      title={tr('Показать ещё ({0})', Math.max(0, total - list.length))}
                      onPress={loadMore}
                      loading={loadingMore}
                    />
                  ) : null}
                </View>
              ) : (
                <Empty icon="people-outline" title={tr('Пациентов пока нет')} text={tr('Здесь появятся пациенты, записанные к вам в MyDoc.')} />
              )
            }
          </Async>
          {error ? <Txt v="caption" style={{ marginTop: 8 }}>{error}</Txt> : null}
        </>
      )}
    </Screen>
  );
}
