/** A visit card and the sheet with what can be done with it: move, cancel, find the way, write to the doctor. */
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import { errorText } from '@/api/client';
import type { Appointment } from '@/api/types';
import { tr } from '@/i18n';
import { addVisitToCalendar } from '@/lib/calendar';
import { visitPrep } from '@/lib/prep';
import { addDays, dayMonth, longDate, money, relativeDay, shortFio, untilText } from '@/lib/format';
import { useApp } from '@/state/app';
import { ask, Avatar, Badge, Button, Card, Divider, Icon, ListRow, Row, Sheet, statusTone, Txt, useToast } from '@/ui/kit';
import { PatientQueue, QueueNotice } from './patientqueue';
import { TransferOptions } from './transfer';
import { useTheme } from '@/ui/theme';

export function AppointmentCard({ a, onPress, nearest }: { a: Appointment; onPress?: () => void; nearest?: boolean }) {
  const t = useTheme();
  return (
    <Card onPress={onPress} padding={14}>
      <Row align="flex-start" gap={12}>
        <Avatar name={a.doctorName} photo={a.doctorPhoto} size={54} radius={18} />
        <View style={{ flex: 1, gap: 2 }}>
          <Row gap={8} align="flex-start">
            <Txt v="bodyStrong" style={{ flex: 1 }} lines={2}>
              {a.doctorName}
            </Txt>
            {nearest ? <Badge label={tr('Ближайшая')} tone="primary" /> : a.isPast || a.status !== 'waiting' ? <Badge label={tr(a.statusLabel)} tone={statusTone(a.status)} /> : null}
          </Row>
          <Txt v="caption" lines={1}>
            {a.services.map((s) => s.name).join(', ')}
          </Txt>
          {a.patient ? (
            <Txt v="small" color={t.c.coralInk}>
              {(a.patient.age ?? 99) < 18 ? tr('Для ребёнка: {0}', a.patient.fio) : tr('Запись для: {0}', a.patient.fio)}
            </Txt>
          ) : null}
        </View>
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        <Pill icon="calendar-outline" text={`${relativeDay(a.date)}, ${a.timeFrom}`} strong />
        <Pill icon="location-outline" text={a.branchName} />
      </View>
      {!a.isPast && <QueueNotice a={a} />}
      {a.outage && !a.isPast ? <OutageNote o={a.outage} compact /> : null}
    </Card>
  );
}

/** The clinic marked the machine for this visit as broken: say so plainly and point at moving the visit. */
function OutageNote({ o, compact }: { o: NonNullable<Appointment['outage']>; compact?: boolean }) {
  const t = useTheme();
  return (
    <Card tone="coral" padding={12} style={{ marginTop: 12 }}>
      <Row gap={10} align="flex-start">
        <Icon name="construct-outline" size={18} color={t.c.coralInk} />
        <View style={{ flex: 1 }}>
          <Txt v="small" color={t.c.coralInk} style={{ fontWeight: '600' }}>
            {tr('{0} не работает до {1}', tr(o.equipment), dayMonth(o.dateTo))}
          </Txt>
          {!compact && o.reason ? (
            <Txt v="small" color={t.c.coralInk} style={{ marginTop: 2 }}>
              {o.reason}
            </Txt>
          ) : null}
          {compact ? <Txt v="small" color={t.c.coralInk} style={{ marginTop: 2 }}>
            {tr('Откройте варианты переноса или свяжитесь с клиникой')}
          </Txt> : null}
        </View>
      </Row>
    </Card>
  );
}

function Pill({ icon, text, strong }: { icon: 'calendar-outline' | 'location-outline' | 'time-outline'; text: string; strong?: boolean }) {
  const t = useTheme();
  return (
    <Row gap={6} style={{ backgroundColor: strong ? t.c.primaryTint : t.c.surfaceAlt, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, maxWidth: '100%' }}>
      <Icon name={icon} size={15} color={strong ? t.c.primaryInk : t.c.slate} />
      <Txt v="small" color={strong ? t.c.primaryInk : t.c.slate} lines={1} style={{ flexShrink: 1 }}>
        {text}
      </Txt>
    </Row>
  );
}

export function AppointmentSheet({ a, onClose, onChanged }: { a: Appointment | null; onClose: () => void; onChanged: () => void }) {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, bump } = useApp();
  const [busy, setBusy] = useState(false);
  // The sheet slides away after `a` is cleared: keep showing the last visit while it does.
  const last = useRef<Appointment | null>(a);
  if (a) last.current = a;
  const shown = a ?? last.current;
  if (!shown) return null;

  const go = (href: Parameters<typeof router.push>[0]) => {
    if (busy) return;
    onClose();
    router.push(href);
  };

  const cancel = async () => {
    const ok = await ask(tr('Отменить запись?'), tr('{0}, {1}: {2}.\nВремя освободится для других пациентов.', relativeDay(shown.date), shown.timeFrom, shortFio(shown.doctorName)), tr('Отменить запись'), true);
    if (!ok) return;
    setBusy(true);
    try {
      await api.delete(`/patient/clinics/${shown.clinicId}/appointments/${shown.id}`);
      toast(tr('Запись отменена'));
      bump();
      onClose();
      onChanged();
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!a} onClose={() => { if (!busy) onClose(); }}>
      <Row gap={12}>
        <Avatar name={shown.doctorName} photo={shown.doctorPhoto} size={56} radius={18} />
        <View style={{ flex: 1 }}>
          <Txt v="heading">{shown.doctorName}</Txt>
          <Txt v="caption">{shown.clinicName}</Txt>
        </View>
      </Row>
      {shown.outage && !shown.isPast ? <OutageNote o={shown.outage} /> : null}
      <Card tone="primary" style={{ marginTop: 16 }} padding={14}>
        <Txt v="bodyStrong" color={t.c.primaryInk}>
          {longDate(shown.date)}, {shown.timeFrom}–{shown.timeTo}
        </Txt>
        {!shown.isPast ? (
          <Txt v="small" color={t.c.primaryInk}>
            {untilText(shown.date)}
          </Txt>
        ) : null}
      </Card>
      <View style={{ marginTop: 14, gap: 6 }}>
        {shown.services.map((s) => (
          <Row key={s.id}>
            <Txt v="body" style={{ flex: 1 }}>
              {s.name}
            </Txt>
            <Txt v="bodyStrong">{money(s.price)}</Txt>
          </Row>
        ))}
        <Row>
          <Txt v="caption" style={{ flex: 1 }}>
            {shown.branchName}
          </Txt>
          <Badge label={tr(shown.statusLabel)} tone={statusTone(shown.status)} />
        </Row>
      </View>
      {!shown.isPast && shown.status !== 'cancelled' ? <PrepList services={shown.services.map((s) => s.name)} /> : null}
      {a && <PatientQueue a={a} onChanged={onChanged} />}
      {a?.outage && a.canChange && !a.isPast ? (
        <TransferOptions key={a.clinicId + ':' + a.id} visit={a} busy={busy} setBusy={setBusy}
          done={() => { onClose(); onChanged(); }} />
      ) : null}
      <Divider />
      {!shown.isPast && shown.status !== 'cancelled' ? (
        <>
          <ListRow icon="navigate-outline" title={tr('Как добраться')} subtitle={tr('Адрес, телефон и маршрут')} onPress={() => go({ pathname: '/contacts', params: { clinicId: shown.clinicId, branchId: String(shown.branchId) } })} />
          <ListRow
            icon="calendar-outline"
            title={tr('Добавить в календарь')}
            subtitle={tr('С напоминанием за 2 часа')}
            tint={[t.c.emeraldTint, t.c.emeraldInk]}
            onPress={async () => {
              const r = await addVisitToCalendar({
                doctorName: shown.doctorName,
                services: shown.services.map((s) => s.name).join(', '),
                date: shown.date,
                timeFrom: shown.timeFrom,
                timeTo: shown.timeTo,
                place: `${shown.clinicName}, ${shown.branchName}`,
              });
              toast(r === 'added' ? tr('Приём добавлен в календарь') : r === 'denied' ? tr('Разрешите доступ к календарю в настройках телефона') : tr('Не получилось добавить в календарь'), { error: r !== 'added' });
            }}
          />
          <ListRow
            icon="chatbubble-ellipses-outline"
            title={tr('Написать врачу')}
            subtitle={tr('Вопрос до приёма или после него')}
            onPress={() => go({ pathname: '/chat', params: { clinicId: shown.clinicId, doctorId: String(shown.doctorId) } })}
          />
          {shown.outage?.phone ? (
            <ListRow icon="call-outline" title={tr('Позвонить в клинику')} subtitle={shown.outage.phone} onPress={() => Linking.openURL(`tel:${shown.outage?.phone?.replace(/[^\d+]/g, '')}`)} />
          ) : null}
          {shown.canChange ? (
            <>
              <ListRow
                icon="swap-horizontal"
                title={shown.outage ? tr('Выбрать дату вручную') : tr('Перенести')}
                subtitle={tr('Выбрать другое время у этого врача')}
                onPress={() =>
                  go({
                    pathname: '/doctor-page',
                    // With the machine broken, the calendar opens on the first day after the repair.
                    params: {
                      clinicId: shown.clinicId,
                      branchId: String(shown.branchId),
                      doctorId: String(shown.doctorId),
                      serviceId: String(shown.services[0]?.id ?? ''),
                      moveId: String(shown.id),
                      date: shown.outage ? addDays(shown.outage.dateTo, 1) : shown.date,
                    },
                  })
                }
              />
              <Button title={tr('Отменить запись')} variant="danger" onPress={cancel} loading={busy} style={{ marginTop: 12 }} />
            </>
          ) : (
            <Txt v="caption" style={{ marginTop: 8 }}>
              {tr('Перенести или отменить запись можно не позднее чем за 2 часа до приёма. Позвоните в клинику, если планы изменились.')}
            </Txt>
          )}
        </>
      ) : (
        <ListRow
          icon="chatbubble-ellipses-outline"
          title={tr('Написать врачу')}
          subtitle={tr('Вопрос по заключению или лечению')}
          onPress={() => go({ pathname: '/chat', params: { clinicId: shown.clinicId, doctorId: String(shown.doctorId) } })}
        />
      )}
    </Sheet>
  );
}

/** «Как подготовиться»: a few lines picked by the service names; nothing at all when no preparation is needed. */
function PrepList({ services }: { services: string[] }) {
  const t = useTheme();
  const tips = visitPrep(services);
  if (!tips.length) return null;
  return (
    <Card tone="amber" padding={14} style={{ marginTop: 12 }}>
      <Row gap={8}>
        <Icon name="clipboard-outline" size={18} color={t.c.amberInk} />
        <Txt v="bodyStrong" color={t.c.amberInk}>
          {tr('Как подготовиться')}
        </Txt>
      </Row>
      <View style={{ marginTop: 8, gap: 6 }}>
        {tips.map((tip) => (
          <Row key={tip} gap={8} align="flex-start">
            <Txt v="body" color={t.c.amberInk}>
              •
            </Txt>
            <Txt v="body" color={t.c.amberInk} style={{ flex: 1 }}>
              {tip}
            </Txt>
          </Row>
        ))}
      </View>
      <Txt v="small" color={t.c.amberInk} style={{ marginTop: 8 }}>
        {tr('Общие правила. Если клиника дала свои, следуйте им.')}
      </Txt>
    </Card>
  );
}
