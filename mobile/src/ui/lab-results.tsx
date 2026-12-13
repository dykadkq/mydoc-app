import { View } from 'react-native';

import type { LabOrder } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate } from '@/lib/format';
import { Badge, Card, Empty, Row, Txt } from '@/ui/kit';
import { StubNote } from '@/ui/stub';
import { useTheme } from '@/ui/theme';

export function LabSummary({ order }: { order: LabOrder }) {
  const off = order.items.filter((item) => item.flag).length;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {order.stub && <Badge label={tr('Демоданные')} tone="amber" />}
      <Badge label={off ? tr('Вне нормы: {0}', String(off)) : tr('В норме')} tone={off ? 'coral' : 'emerald'} />
    </View>
  );
}

export function LabResults({ orders }: { orders: LabOrder[] }) {
  const t = useTheme();
  if (!orders.length) {
    return <Empty icon="flask-outline" title={tr('Анализов пока нет')} text={tr('Клиника пока не передаёт результаты анализов в MyDoc.')} />;
  }
  return (
    <>
      {orders.some((o) => o.stub) && <StubNote text="Показаны примеры анализов. Это вымышленные данные для демонстрации." />}
      <View style={{ gap: 12, marginTop: 12 }}>
        {orders.map((o) => (
          <Card key={o.id}>
            <Txt v="bodyStrong">{tr(o.title)}</Txt>
            <Txt v="small" style={{ marginTop: 3, marginBottom: 10 }}>{fullDate(o.date)} · {o.clinicName}</Txt>
            <LabSummary order={o} />
            <View style={{ marginTop: 14, gap: 10 }}>
              {o.items.map((it) => (
                <Row key={it.name} align="flex-start">
                  <Txt v="body" style={{ flex: 1 }}>{tr(it.name)}</Txt>
                  <View style={{ alignItems: 'flex-end', maxWidth: '56%' }}>
                    <Txt v="bodyStrong" color={it.flag ? t.c.coralInk : t.c.graphite} style={{ fontVariant: ['tabular-nums'] }}>
                      {it.value} {it.unit}{it.flag === 'high' ? ' ↑' : it.flag === 'low' ? ' ↓' : ''}
                    </Txt>
                    <Txt v="small" style={{ fontVariant: ['tabular-nums'] }}>{tr('норма {0}', it.ref)}</Txt>
                  </View>
                </Row>
              ))}
            </View>
          </Card>
        ))}
      </View>
    </>
  );
}
