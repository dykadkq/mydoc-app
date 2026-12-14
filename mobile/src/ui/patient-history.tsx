import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import type { Appointment, LabOrder, PatientCard } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate, shortFio } from '@/lib/format';
import { historyEvents, prescriptionText, type HistoryEvent } from '@/lib/records';
import { stash } from '@/lib/stash';
import { Badge, Button, Card, Empty, Icon, Row, Section, Segmented, Sheet, statusTone, Txt } from '@/ui/kit';
import { LabResults, LabSummary } from '@/ui/lab-results';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';
import { VisitRow } from '@/ui/visits';

type Tab = 'history' | 'labs' | 'protocols';
const PAGE = 12;

export function PatientHistory({ card }: { card: PatientCard }) {
  const hasLabs = !!(card.labs && card.labs.length > 0);
  const [tab, setTab] = useState<Tab>('history');
  const activeTab: Tab = tab === 'labs' && !hasLabs ? 'history' : tab;
  const [limit, setLimit] = useState(PAGE);
  const { upcoming, history } = useMemo(() => historyEvents(card), [card]);
  const [labId, setLabId] = useState<string>();
  const [showLab, setShowLab] = useState(false);
  const lab = card.labs?.find((order) => order.id === labId);
  const openLab = (id: string) => {
    setLabId(id);
    setShowLab(true);
  };
  const owner = card.patient.fio;
  const tabs: { key: Tab; label: string }[] = [
    { key: 'history', label: tr('История') },
    ...(hasLabs ? [{ key: 'labs' as const, label: tr('Анализы') }] : []),
    { key: 'protocols', label: tr('Протоколы') },
  ];

  return (
    <>
      <View style={{ marginTop: 16 }}>
        <Segmented<Tab> value={activeTab} onChange={setTab} options={tabs} />
      </View>
      <FadeIn key={activeTab} lift={5}>
        {activeTab === 'labs' ? (
          <LabResults orders={card.labs ?? []} />
        ) : activeTab === 'protocols' ? (
          <View style={{ marginTop: 14, gap: 10 }}>
            {card.visits.length ? card.visits.map((v) => (
              <VisitRow key={v.id} v={v} owner={owner} />
            )) : <Empty icon="document-text-outline" title={tr('Протоколов пока нет')} />}
          </View>
        ) : (
          <>
            {upcoming.length > 0 && (
              <>
                <Section title={tr('Предстоящие')} style={{ marginTop: 18 }} />
                {upcoming.map((a) => (
                  <Card key={a.id} padding={14} style={{ marginBottom: 6 }}>
                    <Txt v="label">{fullDate(a.date)} · {a.timeFrom}</Txt>
                    <AppointmentSummary appointment={a} />
                  </Card>
                ))}
              </>
            )}
            <Section title={tr('История болезни')} style={{ marginTop: 18 }} />
            {history.length === 0 && <Txt v="caption">{tr('Записей пока нет')}</Txt>}
            {history.slice(0, limit).map((event, i) => (
              <TimelineRow key={event.key} event={event} owner={owner} onLab={openLab} last={i === history.length - 1} />
            ))}
            {history.length > limit && (
              <Button variant="tint" size="md" title={tr('Показать ещё')} onPress={() => setLimit((n) => n + PAGE)} />
            )}
          </>
        )}
      </FadeIn>
      <Sheet visible={showLab && !!lab} onClose={() => setShowLab(false)} title={tr('Анализы')}>
        {lab && <LabResults orders={[lab]} />}
      </Sheet>
    </>
  );
}

function AppointmentSummary({ appointment: a }: { appointment: Appointment }) {
  return (
    <View style={{ marginTop: 4, gap: 4 }}>
      <Txt v="bodyStrong">{a.services.map((s) => s.name).join(', ') || tr('Приём врача')}</Txt>
      <Txt v="small">{[shortFio(a.doctorName), a.branchName].filter(Boolean).join(' · ')}</Txt>
      <Badge label={tr(a.statusLabel)} tone={statusTone(a.status)} />
    </View>
  );
}

function TimelineRow({ event, owner, onLab, last }: {
  event: HistoryEvent; owner: string; onLab: (id: string) => void; last: boolean;
}) {
  const t = useTheme();
  const router = useRouter();
  const lab = event.kind === 'lab' ? event.lab : null;
  const visit = event.kind === 'visit' ? event.visit : null;
  const diagnosis = visit?.sections.find((s) => /диагноз/i.test(s.title)) ??
    visit?.sections.find((s) => /заключение|қорытынды/i.test(s.title));
  const plan = visit ? prescriptionText(visit) : '';
  const open = lab ? () => onLab(lab.id) : visit
    ? () => router.push({ pathname: '/visit', params: { key: stash({ v: visit, owner }) } })
    : undefined;
  return (
    <Row align="flex-start" gap={10}>
      <View style={{ alignSelf: 'stretch', alignItems: 'center' }}>
        <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: lab ? t.c.emeraldTint : t.c.primaryTint }}>
          <Icon name={lab ? 'flask-outline' : visit ? 'document-text-outline' : 'calendar-outline'} size={17} color={lab ? t.c.emeraldInk : t.c.primaryInk} />
        </View>
        {!last && <View style={{ width: 2, flex: 1, backgroundColor: t.c.line }} />}
      </View>
      <View style={{ flex: 1, paddingBottom: 14 }}>
        <Row style={{ minHeight: 32 }}>
          <Txt v="label" style={{ flex: 1 }}>{fullDate(event.date)}</Txt>
          {event.time ? <Txt v="small">{event.time}</Txt> : null}
        </Row>
        <Card padding={14} onPress={open}>
          {event.kind === 'appointment' && <AppointmentSummary appointment={event.appointment} />}
          {lab && <LabEvent order={lab} />}
          {visit && (
            <View style={{ gap: 5 }}>
              <Row>
                <Txt v="bodyStrong" style={{ flex: 1 }}>{visit.services.join(', ') || tr('Приём врача')}</Txt>
                <Icon name="chevron-forward" size={16} color={t.c.slate} />
              </Row>
              <Txt v="small">{[shortFio(visit.doctorName), visit.branchName].filter(Boolean).join(' · ')}</Txt>
              {diagnosis && (
                <View style={{ gap: 3, marginTop: 4 }}>
                  <Txt v="label" color={t.c.primaryInk}>{tr(diagnosis.title)}</Txt>
                  <Txt v="body" lines={3}>{diagnosis.text}</Txt>
                </View>
              )}
              {plan && !diagnosis?.text.includes(plan) ? (
                <>
                  <Txt v="label" color={t.c.primaryInk} style={{ marginTop: 4 }}>{tr('Назначения')}</Txt>
                  <Txt v="caption" lines={2}>{plan}</Txt>
                </>
              ) : null}
              {visit.inApp && <Badge label={tr('Хранится в приложении')} tone="muted" />}
            </View>
          )}
        </Card>
      </View>
    </Row>
  );
}

function LabEvent({ order }: { order: LabOrder }) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Row>
        <Txt v="bodyStrong" style={{ flex: 1 }}>{tr(order.title)}</Txt>
        <Icon name="chevron-forward" size={16} color={t.c.slate} />
      </Row>
      <LabSummary order={order} />
    </View>
  );
}
