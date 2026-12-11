import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import type { AuditItem } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, chipDay, todayYmd } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Card, Chip, Empty, Row, Screen, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

/** Who opened a patient card, saved a protocol, booked, moved or cancelled. Rows cannot be changed or deleted. */
export default function Audit() {
  const { clinicId } = useLocalSearchParams<{ clinicId: string }>();
  const t = useTheme();
  const { api } = useApp();
  const [date, setDate] = useState(todayYmd());
  const days = useMemo(() => Array.from({ length: 10 }, (_, i) => addDays(todayYmd(), -i)), []);
  const data = useLoad(() => api.get<AuditItem[]>(`/manager/clinics/${clinicId}/audit`, { date }), [clinicId, date]);
  return (
    <Screen title={tr('Журнал действий')} back onRefresh={() => void data.refresh()} refreshing={data.refreshing}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        {days.map((d) => {
          const c = chipDay(d);
          return <Chip key={d} label={c.top} sub={c.bottom} selected={d === date} onPress={() => setDate(d)} />;
        })}
      </ScrollView>
      <Txt v="small" style={{ marginTop: 12, marginBottom: 10 }}>
        {tr('Журнал нельзя изменить или удалить. Пациенты указаны номерами карточек: имена руководителю не показываем.')}
      </Txt>
      <Async state={data}>
        {(rows) =>
          rows.length ? (
            <Card padding={6}>
              {rows.map((r, i) => (
                <Row key={i} gap={12} align="flex-start" style={{ padding: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.line }}>
                  <Txt v="label" color={t.c.primaryInk} style={{ width: 48 }}>
                    {r.time}
                  </Txt>
                  <View style={{ flex: 1 }}>
                    <Txt v="body">{tr(r.title)}</Txt>
                    <Txt v="small">
                      {r.actorRole === 'patient' ? tr('{0}, сам в приложении', r.actor) : r.actor}
                      {r.patientId ? ` · ${tr('Пациент №{0}', r.patientId)}` : ''}
                    </Txt>
                  </View>
                </Row>
              ))}
            </Card>
          ) : (
            <Empty icon="shield-checkmark-outline" title={tr('Действий с данными пациентов не было')} text={tr('Здесь появится, кто открывал карточки и сохранял протоколы.')} />
          )
        }
      </Async>
    </Screen>
  );
}
