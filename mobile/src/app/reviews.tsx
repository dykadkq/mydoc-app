import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { TAG_LABELS, type ReviewSummary } from '@/api/types';
import { tr } from '@/i18n';
import { plural, relativeDay, shortFio } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Card, Empty, Icon, ProgressBar, Row, Screen, Section, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

/** The owner's view of reviews: no authors, only stars, tags and comments. */
export default function Reviews() {
  const { clinicId } = useLocalSearchParams<{ clinicId: string }>();
  const t = useTheme();
  const { api } = useApp();
  const data = useLoad(() => api.get<ReviewSummary>(`/manager/clinics/${clinicId}/reviews`, { days: 30 }), [clinicId]);
  return (
    <Screen title={tr('Отзывы')} back onRefresh={() => void data.refresh()} refreshing={data.refreshing}>
      <Async state={data}>
        {(r) =>
          !r.count ? (
            <Empty icon="star-outline" title={tr('Отзывов пока нет')} text={tr('После приёма пациенты видят карточку «Как прошёл приём?».')} />
          ) : (
            <>
              <Card padding={18}>
                <Row gap={16}>
                  <View style={{ alignItems: 'center' }}>
                    <Txt v="display">{r.average?.toFixed(1) ?? '—'}</Txt>
                    <Row gap={2}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Icon key={s} name={s <= Math.round(r.average ?? 0) ? 'star' : 'star-outline'} size={14} color="#F5B301" />
                      ))}
                    </Row>
                    <Txt v="small" style={{ marginTop: 4 }}>
                      {plural(r.count, tr('отзыв'), tr('отзыва'), tr('отзывов'))}
                    </Txt>
                  </View>
                  <View style={{ flex: 1, gap: 5 }}>
                    {[5, 4, 3, 2, 1].map((s) => (
                      <Row key={s} gap={8}>
                        <Txt v="small" style={{ width: 10 }}>
                          {s}
                        </Txt>
                        <View style={{ flex: 1 }}>
                          <ProgressBar value={(r.stars[s - 1] ?? 0) / r.count} color="#F5B301" height={7} animate index={5 - s} />
                        </View>
                      </Row>
                    ))}
                  </View>
                </Row>
              </Card>
              {r.tags.length ? (
                <>
                  <Section title={tr('Что отмечают')} />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {r.tags.map((x) => (
                      <View key={x.tag} style={{ backgroundColor: t.c.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 }}>
                        <Txt v="label">
                          {tr(TAG_LABELS[x.tag] ?? x.tag)} · {x.count}
                        </Txt>
                      </View>
                    ))}
                  </View>
                </>
              ) : null}
              {r.doctors.length ? (
                <>
                  <Section title={tr('Врачи')} />
                  <Card padding={6}>
                    {r.doctors.map((d, i) => (
                      <Row key={d.name} style={{ padding: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.line }}>
                        <Txt v="body" style={{ flex: 1 }}>
                          {shortFio(d.name)}
                        </Txt>
                        <Icon name="star" size={14} color="#F5B301" />
                        <Txt v="bodyStrong">{d.average.toFixed(1)}</Txt>
                        <Txt v="small">({d.count})</Txt>
                      </Row>
                    ))}
                  </Card>
                </>
              ) : null}
              {r.latest.length ? (
                <>
                  <Section title={tr('Последние комментарии')} />
                  <View style={{ gap: 10 }}>
                    {r.latest.map((c, i) => (
                      <Card key={i} padding={14}>
                        <Row>
                          <Row gap={2} style={{ flex: 1 }}>
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Icon key={s} name={s <= c.rating ? 'star' : 'star-outline'} size={13} color="#F5B301" />
                            ))}
                          </Row>
                          <Txt v="small">{relativeDay(c.date)}</Txt>
                        </Row>
                        <Txt v="body" style={{ marginTop: 6 }}>
                          {c.comment}
                        </Txt>
                        <Txt v="small" style={{ marginTop: 4 }}>
                          {shortFio(c.doctorName)}
                        </Txt>
                      </Card>
                    ))}
                  </View>
                </>
              ) : null}
            </>
          )
        }
      </Async>
    </Screen>
  );
}
