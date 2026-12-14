import { useMemo } from 'react';
import { Animated, View } from 'react-native';

import type { WeekPulse } from '@/api/types';
import { tr } from '@/i18n';
import { dayMonth, money, plural, shortFio, weekdayShort } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Card, Icon, Loading, Row, Screen, Section, Stat, Txt } from '@/ui/kit';
import { ManagerBar, useManagerClinics } from '@/ui/managerbar';
import { useMotionTarget } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

const visits = (n: number) => plural(n, tr('приём'), tr('приёма'), tr('приёмов'));

/** Seven days: revenue, visits by day, no-shows, popular services, busiest doctors and tips in plain words. */
export default function Week() {
  const t = useTheme();
  const { api } = useApp();
  const { list, clinic, branchId } = useManagerClinics();
  const week = useLoad<WeekPulse | null>(async () => (clinic ? api.get<WeekPulse>(`/manager/clinics/${clinic.id}/week`, { branchId }) : null), [clinic?.id, branchId], { focus: true });

  return (
    <Screen tabs onRefresh={() => void week.refresh()} refreshing={week.refreshing}>
      <Txt v="title" style={{ marginTop: 8 }}>
        {tr('7 дней')}
      </Txt>
      <Txt v="caption">{clinic?.name ?? ''}</Txt>
      {list.data ? <ManagerBar clinics={list.data} clinic={clinic} branchId={branchId} /> : null}
      <Async state={week} skeleton={<WeekLoading />}>
        {(w) => {
          if (!w) return <WeekLoading />;
          const max = Math.max(1, ...w.days.map((d) => d.visits));
          return (
            <>
              <Card style={{ marginTop: 16, backgroundColor: t.c.primary }} padding={18}>
                <Txt v="small" color="#FFFFFFB3">
                  {tr('Выручка за 7 дней')}
                </Txt>
                <Txt v="display" color="#FFFFFF">
                  {money(w.totals.revenue)}
                </Txt>
                <Txt v="small" color="#FFFFFFCC">
                  {tr('{0} – {1}, средний чек {2}', dayMonth(w.from), dayMonth(w.to), money(w.totals.avgCheck))}
                </Txt>
              </Card>
              <Row gap={10} style={{ marginTop: 10 }} align="stretch">
                <Stat label={tr('Приёмов')} value={String(w.totals.visits)} icon="people-outline" />
                <Stat label={tr('Неявки')} value={`${Math.round(w.totals.noShowRate * 100)}%`} icon="alert-circle-outline" tone="amber" />
                <Stat label={tr('Отмены')} value={String(w.totals.cancelled)} icon="close-circle-outline" tone="coral" />
              </Row>

              <Section title={tr('Приёмы по дням')} />
              <Card padding={16}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 150 }}>
                  {w.days.map((d, i) => (
                    <DayBar key={d.date} day={d} index={i} max={max} />
                  ))}
                </View>
                <Row gap={14} style={{ marginTop: 12 }}>
                  <Legend color={t.c.primary} label={tr('Приёмов')} />
                  <Legend color={t.c.coral} label={tr('Неявки')} />
                </Row>
              </Card>

              {w.tips.length ? (
                <>
                  <Section title={tr('Что можно улучшить')} />
                  <View style={{ gap: 10 }}>
                    {w.tips.map((tip) => (
                      <Card key={tip} tone="amber" padding={14}>
                        <Row align="flex-start">
                          <Icon name="bulb-outline" size={20} color={t.c.amberInk} />
                          <Txt v="body" color={t.c.amberInk} style={{ flex: 1 }}>
                            {tr(tip)}
                          </Txt>
                        </Row>
                      </Card>
                    ))}
                  </View>
                </>
              ) : null}

              {w.topServices.length ? (
                <>
                  <Section title={tr('Популярные услуги')} />
                  <Card padding={6}>
                    {w.topServices.map((s, i) => (
                      <Row key={`${i}:${s.name}`} style={{ padding: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.line }}>
                        <Txt v="label" color={t.c.primaryInk} style={{ width: 22 }}>
                          {i + 1}
                        </Txt>
                        <View style={{ flex: 1 }}>
                          <Txt v="body" lines={1}>
                            {s.name}
                          </Txt>
                          <Txt v="small">
                            {visits(s.count)} · {money(s.revenue)}
                          </Txt>
                        </View>
                      </Row>
                    ))}
                  </Card>
                </>
              ) : null}

              {w.topDoctors.length ? (
                <>
                  <Section title={tr('Больше всего приёмов')} />
                  <View style={{ gap: 10 }}>
                    {w.topDoctors.map((d) => (
                      <Card key={d.id} padding={12}>
                        <Row gap={12}>
                          <Avatar name={d.name} photo={d.photo} size={42} radius={14} />
                          <View style={{ flex: 1 }}>
                            <Txt v="bodyStrong">{shortFio(d.name)}</Txt>
                            <Txt v="small">
                              {visits(d.visits)} · {money(d.revenue)}
                            </Txt>
                          </View>
                        </Row>
                      </Card>
                    ))}
                  </View>
                </>
              ) : null}
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

/** Seven days are seven questions to MyDoc, asked one at a time: say so instead of an empty screen. */
function WeekLoading() {
  return (
    <Card style={{ marginTop: 16 }}>
      <Loading label={tr('Собираем приёмы за 7 дней из MyDoc…')} />
    </Card>
  );
}

/** Move the value with the top of its column, keeping the text at its natural size. */
function DayBar({ day, index, max }: { day: WeekPulse['days'][number]; index: number; max: number }) {
  const t = useTheme();
  const height = Math.max(6, (day.visits / max) * 100);
  const scaleY = useMotionTarget(height / 100, 460, index * 38);
  const translateY = useMemo(() => Animated.multiply(scaleY, -100), [scaleY]);
  const missed = Math.min(1, Math.max(3, (day.noShows / max) * 100) / height);
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 6 }}>
      <View style={{ width: '100%', height: 100, alignItems: 'center' }}>
        <Animated.View style={{ position: 'absolute', bottom: 6, transform: [{ translateY }] }}>
          <Txt v="small" color={t.c.graphite}>{day.visits}</Txt>
        </Animated.View>
        <Animated.View
          style={{
            width: '100%', height: 100, backgroundColor: t.c.primary, borderRadius: 8,
            overflow: 'hidden', justifyContent: 'flex-end', transformOrigin: 'bottom', transform: [{ scaleY }],
          }}
        >
          {day.noShows > 0 && <View style={{ height: `${missed * 100}%`, borderRadius: 8, backgroundColor: t.c.coral }} />}
        </Animated.View>
      </View>
      <Txt v="small">{weekdayShort(day.date)}</Txt>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Row gap={6}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Txt v="small">{label}</Txt>
    </Row>
  );
}
