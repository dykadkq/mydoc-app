import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { errorText } from '@/api/client';
import type { GuardianRequest } from '@/api/types';
import { tr } from '@/i18n';
import { relativeDay, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Badge, Button, Card, Empty, Row, Screen, Txt, useToast } from '@/ui/kit';

const STATUS: Record<string, { label: string; tone: 'amber' | 'emerald' | 'coral' }> = {
  pending: { label: 'Ждёт решения', tone: 'amber' },
  confirmed: { label: 'Подтверждено', tone: 'emerald' },
  rejected: { label: 'Отклонено', tone: 'coral' },
};

/** Parents ask to open a child's records; the front desk checks the birth certificate, the owner confirms here. */
export default function Guardians() {
  const { clinicId } = useLocalSearchParams<{ clinicId: string }>();
  const toast = useToast();
  const { api } = useApp();
  const list = useLoad(() => api.get<GuardianRequest[]>(`/manager/clinics/${clinicId}/guardians`), [clinicId]);

  const decide = async (r: GuardianRequest, confirm: boolean) => {
    try {
      await api.post(`/manager/clinics/${clinicId}/guardians/${r.id}`, { decision: confirm ? 'confirm' : 'reject' });
      toast(confirm ? tr('Доступ к медкарте открыт') : tr('Заявка отклонена'));
      await list.reload();
    } catch (e) {
      toast(errorText(e), { error: true });
    }
  };

  return (
    <Screen title={tr('Представители детей')} back onRefresh={() => void list.refresh()} refreshing={list.refreshing}>
      <Txt v="caption" style={{ marginBottom: 12 }}>
        {tr('Подтверждайте, только если регистратура проверила свидетельство о рождении или доверенность.')}
      </Txt>
      <Async state={list}>
        {(rows) =>
          rows.length ? (
            <View style={{ gap: 10 }}>
              {rows.map((r) => {
                const s = STATUS[r.status] ?? STATUS.pending;
                return (
                  <Card key={r.id}>
                    <Row align="flex-start">
                      <View style={{ flex: 1 }}>
                        <Txt v="bodyStrong">
                          {r.childName}
                          {r.childAge != null ? `, ${years(r.childAge)}` : ''}
                        </Txt>
                        <Txt v="small">
                          {tr('Представитель')}: {r.parentName} · {r.parentPhone}
                        </Txt>
                        <Txt v="small">{relativeDay(r.requestedAt.slice(0, 10))}</Txt>
                      </View>
                      <Badge label={tr(s.label)} tone={s.tone} />
                    </Row>
                    {r.status === 'pending' ? (
                      <Row gap={8} style={{ marginTop: 12 }}>
                        <Button title={tr('Подтвердить')} size="md" onPress={() => decide(r, true)} style={{ flex: 1 }} />
                        <Button title={tr('Отклонить')} size="md" variant="danger" onPress={() => decide(r, false)} style={{ flex: 1 }} />
                      </Row>
                    ) : null}
                  </Card>
                );
              })}
            </View>
          ) : (
            <Empty icon="people-outline" title={tr('Заявок нет')} />
          )
        }
      </Async>
    </Screen>
  );
}
