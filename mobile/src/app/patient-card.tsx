import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';

import type { PatientCard } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate, prettyPhone, years } from '@/lib/format';
import { sexLabel } from '@/lib/records';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Button, Card, Divider, Row, Screen, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';
import { PatientHistory } from '@/ui/patient-history';

/** What a doctor sees about their own patient: data, past visits and protocols. Strangers' cards do not open. */
export default function PatientCardScreen() {
  const p = useLocalSearchParams<{ clinicId: string; patientId: string; appointmentId?: string }>();
  const router = useRouter();
  const t = useTheme();
  const { api, tick } = useApp();
  const card = useLoad(() => api.get<PatientCard>(`/doctor/clinics/${p.clinicId}/patients/${p.patientId}`), [tick], { key: `${p.clinicId}:${p.patientId}` });

  return (
    <Screen
      title={tr('Карточка пациента')}
      back
      onRefresh={() => void card.refresh()}
      refreshing={card.refreshing}
      footer={
        p.appointmentId && card.data ? (
          <Button
            title={tr('Заполнить протокол')}
            icon="create-outline"
            onPress={() => router.push({ pathname: '/protocol', params: { clinicId: p.clinicId, appointmentId: p.appointmentId!, patientName: card.data!.patient.fio } })}
          />
        ) : undefined
      }
    >
      <Async state={card}>
        {(c) => (
          <>
            <Card padding={18}>
              <Row gap={14}>
                <Avatar name={c.patient.fio} size={62} radius={22} tint={[t.c.coralTint, t.c.coralInk]} />
                <View style={{ flex: 1 }}>
                  <Txt v="heading">{c.patient.fio}</Txt>
                  <Txt v="caption">
                    {[c.patient.age != null ? years(c.patient.age) : null, tr(sexLabel(c.patient.sex))].filter(Boolean).join(', ')}
                  </Txt>
                </View>
              </Row>
              <Divider />
              {c.patient.dob ? <Info label={tr('Дата рождения')} value={/^\d{4}-\d{2}-\d{2}$/.test(c.patient.dob) ? c.patient.dob.split('-').reverse().join('.') : c.patient.dob} /> : null}
              {c.patient.iin ? <Info label={tr('ИИН')} value={c.patient.iin} /> : null}
              {c.patient.phone ? <Info label={tr('Телефон')} value={prettyPhone(c.patient.phone)} /> : null}
              <Info label={tr('Карточка')} value={`№${c.patient.id}`} />
              <Button
                title={tr('Написать пациенту')}
                variant="tint"
                size="md"
                icon="chatbubble-ellipses-outline"
                style={{ marginTop: 12 }}
                onPress={() => router.push({ pathname: '/chat', params: { clinicId: p.clinicId, patientId: p.patientId } })}
              />
            </Card>

            <PatientHistory key={`${p.clinicId}:${p.patientId}`} card={c} />
            <Txt v="small" style={{ marginTop: 16 }}>
              {tr('Открытие карточки попадает в журнал действий клиники ({0}).', fullDate(new Date().toISOString().slice(0, 10)))}
            </Txt>
          </>
        )}
      </Async>
    </Screen>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ paddingVertical: 5 }}>
      <Txt v="caption" style={{ width: 130 }}>
        {label}
      </Txt>
      <Txt v="bodyStrong" style={{ flex: 1 }} selectable>
        {value}
      </Txt>
    </Row>
  );
}
