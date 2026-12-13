import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';

import type { PatientCard } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate, prettyPhone, relativeDay, shortFio, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Badge, Button, Card, Divider, Row, Screen, Section, statusTone, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';
import { VisitRow } from '@/ui/visits';

/** What a doctor sees about their own patient: data, past visits and protocols. Strangers' cards do not open. */
export default function PatientCardScreen() {
  const p = useLocalSearchParams<{ clinicId: string; patientId: string; appointmentId?: string }>();
  const router = useRouter();
  const t = useTheme();
  const { api, tick } = useApp();
  const card = useLoad(() => api.get<PatientCard>(`/doctor/clinics/${p.clinicId}/patients/${p.patientId}`), [p.clinicId, p.patientId, tick]);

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
                    {[c.patient.age != null ? years(c.patient.age) : null, c.patient.sex === '1' ? tr('мужской') : c.patient.sex === '0' ? tr('женский') : null].filter(Boolean).join(', ')}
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

            {/* All of the patient's visits in this clinic, with other doctors too: so each line says who and where. */}
            <Section title={tr('История записей')} />
            {c.appointments.length ? (
              <Card padding={6}>
                {c.appointments.slice(0, 12).map((a, i) => (
                  <View key={a.id} style={{ flexDirection: 'row', gap: 12, padding: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.line }}>
                    <View style={{ width: 86 }}>
                      <Txt v="label">{relativeDay(a.date)}</Txt>
                      <Txt v="small">{a.timeFrom}</Txt>
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Txt v="body" lines={2}>
                        {a.services.map((s) => s.name).join(', ')}
                      </Txt>
                      <Txt v="small" lines={2}>
                        {[a.doctorName ? shortFio(a.doctorName) : null, a.branchName].filter(Boolean).join(' · ')}
                      </Txt>
                      <Badge label={tr(a.statusLabel)} tone={statusTone(a.status)} />
                    </View>
                  </View>
                ))}
              </Card>
            ) : (
              <Txt v="caption">{tr('Записей пока нет')}</Txt>
            )}

            <Section title={tr('Протоколы')} />
            {c.visits.length ? (
              <View style={{ gap: 10 }}>
                {c.visits.map((v) => (
                  <VisitRow key={v.id} v={v} owner={c.patient.fio} />
                ))}
              </View>
            ) : (
              <Txt v="caption">{tr('Протоколов пока нет')}</Txt>
            )}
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
