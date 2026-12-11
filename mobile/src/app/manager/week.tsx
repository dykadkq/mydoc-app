import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';

import type { WeekPulse } from '@/api/types';
import { tr } from '@/i18n';
import { dayMonth, money, plural, shortFio, weekdayShort } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Card, Icon, Row, Screen, Section, Skeleton, Stat, Txt } from '@/ui/kit';
import { ManagerBar, useManagerClinics } from '@/ui/managerbar';
import { FadeIn, useMotion } from '@/ui/motion';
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
      <Async state={week} skeleton={<Skeleton height={220} radius={22} style={{ marginTop: 16 }} />}>
        {(w) => {
          if (!w) return null;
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
                    <View key={d.date} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                      <Txt v="small" color={t.c.graphite}>
                        {d.visits}
                      </Txt>
                      <GrowBar index={i} height={Math.max(6, (d.visits / max) * 100)} color={t.c.primary}>
                        {d.noShows ? <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: Math.max(3, (d.noShows / max) * 100), borderRadius: 8, backgroundColor: t.c.coral }} /> : null}
                      </GrowBar>
                      <Txt v="small">{weekdayShort(d.date)}</Txt>
                    </View>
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
                      <Row key={s.name} style={{ padding: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.line }}>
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

/** A bar that grows up from the axis; days follow one another. Scale only, so it stays on the UI thread. */
function GrowBar({ index, height, color, children }: { index: number; height: number; color: string; children?: React.ReactNode }) {
  const level = useMotion();
  const v = useRef(new Animated.Value(level === 'off' ? 1 : 0)).current;
  useEffect(() => {
    if (level === 'off') return v.setValue(1);
    Animated.timing(v, { toValue: 1, duration: level === 'full' ? 520 : 220, delay: level === 'full' ? index * 60 : 0, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [level, index, v]);
  return (
    <Animated.View style={{ width: '100%', height, borderRadius: 8, backgroundColor: color, overflow: 'hidden', transformOrigin: 'bottom', transform: [{ scaleY: v }] }}>
      {children}
    </Animated.View>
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
