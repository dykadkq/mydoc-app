import { View } from 'react-native';

import type { LabOrder } from '@/api/types';
import { tr } from '@/i18n';
import { dayMonth } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Badge, Card, Empty, Row, Screen, Txt } from '@/ui/kit';
import { StubNote } from '@/ui/stub';
import { useTheme } from '@/ui/theme';

/** Lab results by order: each value next to its reference range, the ones outside it marked. */
export default function Labs() {
  const t = useTheme();
  const { api } = useApp();
  const list = useLoad(() => api.get<LabOrder[]>('/patient/labs'), []);
  return (
    <Screen title={tr('Анализы')} back onRefresh={() => void list.refresh()} refreshing={list.refreshing}>
      <StubNote text="Заглушка: в API MyDoc пока нет метода анализов. Значения — пример в том виде, в каком их отдаст будущий метод." />
      <Async state={list}>
        {(orders) =>
          orders.length ? (
            <View style={{ gap: 12, marginTop: 14 }}>
              {orders.map((o) => {
                const off = o.items.filter((x) => x.flag).length;
                return (
                  <Card key={o.id}>
                    <Row>
                      <View style={{ flex: 1 }}>
                        <Txt v="bodyStrong">{tr(o.title)}</Txt>
                        <Txt v="small">
                          {dayMonth(o.date)} · {o.clinicName}
                        </Txt>
                      </View>
                      <Badge label={off ? tr('Вне нормы: {0}', String(off)) : tr('В норме')} tone={off ? 'coral' : 'emerald'} />
                    </Row>
                    <View style={{ marginTop: 12, gap: 8 }}>
                      {o.items.map((it) => (
                        <Row key={it.name} align="flex-start">
                          <Txt v="body" style={{ flex: 1 }}>
                            {tr(it.name)}
                          </Txt>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Txt v="bodyStrong" color={it.flag ? t.c.coralInk : t.c.graphite} style={{ fontVariant: ['tabular-nums'] }}>
                              {it.value} {it.unit}
                              {it.flag === 'high' ? ' ↑' : it.flag === 'low' ? ' ↓' : ''}
                            </Txt>
                            <Txt v="small" style={{ fontVariant: ['tabular-nums'] }}>
                              {tr('норма {0}', it.ref)}
                            </Txt>
                          </View>
                        </Row>
                      ))}
                    </View>
                  </Card>
                );
              })}
            </View>
          ) : (
            <Empty icon="flask-outline" title={tr('Анализов пока нет')} />
          )
        }
      </Async>
    </Screen>
  );
}
