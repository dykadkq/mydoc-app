/**
 * The doctor's «Сегодня»: who is next, how many are seen, how long the shift still runs. Everything comes from the
 * day's schedule the screen already loaded; a tap on the big button opens the next patient's card for the protocol.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import type { Appointment } from '@/api/types';
import { tr } from '@/i18n';
import { shortFio } from '@/lib/format';
import { Button, Card, Row, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

function useNowMinutes() {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const span = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? (mm ? tr('{0} ч {1} мин', String(h), String(mm)) : tr('{0} ч', String(h))) : tr('{0} мин', String(mm));
};

export function DoctorToday({ appointments, shifts, onOpen }: { appointments: Appointment[]; shifts: string[]; onOpen: (a: Appointment) => void }) {
  const t = useTheme();
  const now = useNowMinutes();
  const active = appointments.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show');
  const seen = active.filter((a) => a.status === 'arrived').length;
  const next = active.find((a) => a.status !== 'arrived' && minutes(a.timeTo) > now) ?? null;
  // «10:00–15:00, 16:00–18:00» per clinic: the shift ends with the latest of them.
  const ends = shifts.flatMap((s) => [...s.matchAll(/–(\d{2}:\d{2})/g)].map((m) => minutes(m[1])));
  const end = ends.length ? Math.max(...ends) : null;
  const left = end !== null ? end - now : null;

  return (
    <Card style={{ marginTop: 16 }}>
      <Row>
        <View style={{ flex: 1 }}>
          <Txt v="small">{tr('Принято')}</Txt>
          <Txt v="title" style={{ fontVariant: ['tabular-nums'] }}>
            {seen} <Txt v="body">{tr('из {0}', String(active.length))}</Txt>
          </Txt>
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt v="small">{tr('До конца смены')}</Txt>
          <Txt v="title" color={left !== null && left <= 30 && left > 0 ? t.c.coralInk : undefined} style={{ fontVariant: ['tabular-nums'] }}>
            {left === null ? '—' : left > 0 ? span(left) : tr('смена окончена')}
          </Txt>
        </View>
      </Row>
      {next ? (
        <Button
          title={tr('Следующий пациент: {0}, {1}', shortFio(next.patient?.fio ?? ''), next.timeFrom)}
          icon="arrow-forward-circle-outline"
          onPress={() => onOpen(next)}
          style={{ marginTop: 14 }}
        />
      ) : (
        <Txt v="caption" style={{ marginTop: 12 }}>
          {active.length ? tr('На сегодня всё: следующих пациентов нет.') : tr('Сегодня записей нет.')}
        </Txt>
      )}
    </Card>
  );
}
