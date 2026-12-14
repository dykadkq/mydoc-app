import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import type { ActiveDate } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, dayMonth, monthYear, parseYmd, todayYmd, ymd } from '@/lib/format';
import { Button, Icon, IconButton, Loading, Row, Sheet, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

const WD_RU = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

/** Build a horizontal strip containing `date`: default window around today, or re-centered when jumped far away. */
export function dateStrip(date: string, beforeToday: number, total: number): string[] {
  const today = todayYmd();
  const base = Array.from({ length: total }, (_, i) => addDays(today, i - beforeToday));
  if (base.includes(date)) return base;
  const half = Math.floor(total / 2);
  return Array.from({ length: total }, (_, i) => addDays(date, i - half));
}

/** Find the closest real visit dates strictly before and after `current`. */
export function nearestDates(dates: ActiveDate[] | undefined, current: string): { prev: ActiveDate | null; next: ActiveDate | null } {
  if (!dates?.length) return { prev: null, next: null };
  let prev: ActiveDate | null = null;
  let next: ActiveDate | null = null;
  for (const d of dates) {
    if (d.date < current) prev = d;
    else if (d.date > current && !next) next = d;
  }
  return { prev, next };
}

function monthKey(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function shiftMonth(firstOfMonth: string, delta: number): string {
  const d = parseYmd(firstOfMonth);
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  return ymd(d);
}

/** Merge active-date lists across multiple clinics. */
export function mergeActiveDates(lists: ActiveDatesResponseLike[]): ActiveDate[] {
  const map = new Map<string, number>();
  for (const list of lists) {
    for (const d of list.dates) map.set(d.date, (map.get(d.date) ?? 0) + d.count);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count }));
}

type ActiveDatesResponseLike = { dates: ActiveDate[] };

/**
 * Calendar sheet for jumping to any date (past or future), marking real days that have appointments.
 * Uses only counts returned by the gateway from MyDoc's /journal.
 */
export function DateJumpSheet({
  visible,
  onClose,
  date,
  onSelect,
  activeDates,
  loading,
}: {
  visible: boolean;
  onClose: () => void;
  date: string;
  onSelect: (ymd: string) => void;
  activeDates?: ActiveDate[];
  loading?: boolean;
}) {
  const t = useTheme();
  const [month, setMonth] = useState(() => monthKey(date));
  const today = todayYmd();

  useEffect(() => {
    if (visible) setMonth(monthKey(date));
  }, [visible, date]);

  const counts = useMemo(() => new Map((activeDates ?? []).map((d) => [d.date, d.count])), [activeDates]);
  const { prev, next } = useMemo(() => nearestDates(activeDates, date), [activeDates, date]);
  const latest = activeDates?.length ? activeDates[activeDates.length - 1] : null;

  const cells = useMemo(() => {
    const first = parseYmd(month);
    const startWeekday = (first.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const out: (string | null)[] = Array.from({ length: startWeekday }, () => null);
    for (let day = 1; day <= daysInMonth; day++) {
      out.push(`${month.slice(0, 7)}-${String(day).padStart(2, '0')}`);
    }
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [month]);

  const pick = (d: string) => {
    onSelect(d);
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={tr('Выбор даты')}>
      <Row gap={8} style={{ flexWrap: 'wrap', marginBottom: 14 }}>
        <Button size="sm" variant={date === today ? 'primary' : 'tint'} title={tr('Сегодня')} onPress={() => pick(today)} />
        {prev ? (
          <Button size="sm" variant="tint" icon="play-back-outline" title={tr('Прошлый ({0})', dayMonth(prev.date))} onPress={() => pick(prev.date)} />
        ) : latest && latest.date !== date ? (
          <Button size="sm" variant="tint" icon="calendar-outline" title={tr('Последний ({0})', dayMonth(latest.date))} onPress={() => pick(latest.date)} />
        ) : null}
        {next ? (
          <Button size="sm" variant="tint" icon="play-forward-outline" title={tr('Следующий ({0})', dayMonth(next.date))} onPress={() => pick(next.date)} />
        ) : null}
      </Row>

      <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <IconButton icon="chevron-back" label={tr('Предыдущий месяц')} onPress={() => setMonth((m) => shiftMonth(m, -1))} />
        <Txt v="bodyStrong" style={{ textTransform: 'capitalize' }}>
          {monthYear(month)}
        </Txt>
        <IconButton icon="chevron-forward" label={tr('Следующий месяц')} onPress={() => setMonth((m) => shiftMonth(m, 1))} />
      </Row>

      <Row gap={4} style={{ marginBottom: 6 }}>
        {WD_RU.map((wd) => (
          <View key={wd} style={{ flex: 1, alignItems: 'center' }}>
            <Txt v="small" color={t.c.mist}>
              {tr(wd)}
            </Txt>
          </View>
        ))}
      </Row>

      <View style={{ gap: 4 }}>
        {Array.from({ length: cells.length / 7 }, (_, row) => (
          <Row key={row} gap={4}>
            {cells.slice(row * 7, row * 7 + 7).map((d, col) => {
              if (!d) return <View key={`e-${col}`} style={{ flex: 1, height: 42 }} />;
              const selected = d === date;
              const isToday = d === today;
              const count = counts.get(d) ?? 0;
              return (
                <Pressable
                  key={d}
                  onPress={() => pick(d)}
                  style={{
                    flex: 1,
                    height: 42,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: selected ? t.c.primary : count ? t.c.primaryTint : 'transparent',
                    borderWidth: !selected && isToday ? 1.5 : 0,
                    borderColor: t.c.primary,
                  }}
                >
                  <Txt v="label" color={selected ? '#FFFFFF' : count ? t.c.primaryInk : t.c.graphite}>
                    {Number(d.slice(8, 10))}
                  </Txt>
                  {count ? (
                    <View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 2, backgroundColor: selected ? '#FFFFFF' : t.c.primary }} />
                  ) : null}
                </Pressable>
              );
            })}
          </Row>
        ))}
      </View>

      <Row gap={8} style={{ marginTop: 14, alignItems: 'center' }}>
        {loading ? (
          <Loading compact label={tr('Ищем дни с приёмами…')} />
        ) : activeDates?.length ? (
          <>
            <Icon name="ellipse" size={8} color={t.c.primary} />
            <Txt v="small">{tr('Выделены дни с реальными приёмами из MyDoc')}</Txt>
          </>
        ) : (
          <Txt v="small">{tr('Записей в журнале не найдено')}</Txt>
        )}
      </Row>
    </Sheet>
  );
}
