import { useEffect, useMemo, useState } from 'react';
import { AppState, Modal, ScrollView, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { toQR } from 'toqr';

import { errorText } from '@/api/client';
import type { Appointment, DoctorClinic } from '@/api/types';
import { tr } from '@/i18n';
import { relativeDay, shortFio } from '@/lib/format';
import { inQueue, useQueue, type DoctorLine } from '@/lib/queue';
import { useApp } from '@/state/app';
import { ask, Badge, Button, Card, Chip, Field, Icon, IconButton, Row, Sheet, Txt, useToast } from './kit';
import { useTheme } from './theme';

export function DoctorQueue({ visits, clinics }: { visits: Appointment[]; clinics: DoctorClinic[] }) {
  const [selection, select] = useState('');
  const groups = new Map<string, Appointment[]>();
  for (const a of visits) {
    if (!inQueue(a, clinics.some(c => c.id === a.clinicId && c.mode === 'demo'))) continue;
    const key = `/doctor/clinics/${a.clinicId}/queue/${a.branchId}/${a.date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(a);
  }
  const paths = [...groups.keys()];
  if (!paths.length) return null;
  const path = groups.has(selection) ? selection : paths[0];
  return (
    <Card style={{ marginTop: 12 }} padding={14}>
      {paths.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 12 }}>
          {paths.map(p => <Chip key={p} label={groups.get(p)![0].branchName} selected={p === path} onPress={() => select(p)} />)}
        </ScrollView>
      )}
      <BranchQueue key={path} path={path} visits={groups.get(path)!} />
    </Card>
  );
}

function BranchQueue({ path, visits }: { path: string; visits: Appointment[] }) {
  const t = useTheme();
  const { api, locked } = useApp();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [room, setRoom] = useState('');
  const [delay, setDelay] = useState(0);
  const [problem, setProblem] = useState('');
  const { data, error, refresh } = useQueue<DoctorLine>(path, 9000);
  const first = visits[0];
  const save = async (input: object) => {
    setBusy(true);
    setProblem('');
    try {
      await api.post(path, input);
      setEdit(false);
      refresh();
      toast(tr('Очередь обновлена'));
    } catch (e) {
      if (edit) setProblem(errorText(e));
      else toast(errorText(e), { error: true });
    } finally { setBusy(false); }
  };
  if (!data) return error ? <Button title={tr('Обновить очередь')} size="sm" variant="tint" onPress={refresh} /> :
    <Txt v="caption">{tr('Обновляем очередь…')}</Txt>;
  const waiting = data.visits.filter(v => v.state !== 'done');
  const present = waiting.filter(v => v.state === 'here');
  const visible = expanded ? waiting : waiting.filter((v, i) => i < 2 || v.state === 'here' || v.state === 'called');
  return (
    <View style={{ gap: 10 }}>
      <Row gap={8}>
        <Icon name="people-outline" size={22} color={t.c.primaryInk} />
        <Txt v="bodyStrong" style={{ flex: 1 }}>{tr('Живая очередь')}</Txt>
        <Badge label={tr('На месте: {0}', present.length)} tone="emerald" />
      </Row>
      <Txt v="caption">{first.branchName}{data.room ? ' · ' + tr('Каб. {0}', data.room) : ''}{data.preview ? ' · ' + tr('Демо на дату записи') : ''}</Txt>
      <Row gap={8}>
        <Button title={tr('QR филиала')} icon="qr-code-outline" size="sm" variant="tint" style={{ flex: 1 }} onPress={() => setShowCode(true)} />
        <Button title={data.delay ? tr('Задержка {0} мин', data.delay) : tr('Задержка')} icon="time-outline" size="sm" variant="secondary"
          style={{ flex: 1 }} onPress={() => { setDelay(data.delay); setRoom(data.room); setProblem(''); setEdit(true); }} />
      </Row>
      {waiting.length === 0 && <Txt v="caption">{tr('Очередь завершена')}</Txt>}
      {visible.map(v => {
        const a = visits.find(item => item.id === v.id);
        if (!a) return null;
        return (
          <Row key={v.id} gap={8} style={{ borderTopColor: t.c.line, borderTopWidth: 1, paddingTop: 8 }}>
            <Txt v="label" color={t.c.primaryInk}>{a.timeFrom}</Txt>
            <View style={{ flex: 1, opacity: v.state === 'skipped' ? 0.6 : 1 }}>
              <Txt v="label" lines={1}>{shortFio(a.patient?.fio ?? tr('Пациент'))}</Txt>
              {v.state === 'here' && <Txt v="small" color={t.c.emeraldInk}>{tr('На месте')}</Txt>}
              {v.state === 'called' && <Txt v="small" color={t.c.primaryInk}>{tr('Приглашён в кабинет')}</Txt>}
              {v.state === 'skipped' && <Txt v="small" color={t.c.amberInk}>{tr('Не подошёл')}</Txt>}
            </View>
            {/* Invite first; once invited, the next step is to finish. «Не подошёл» stays in the queue only. */}
            {v.state === 'called' ? (
              <Button title={tr('Завершить')} size="sm" variant="ghost" disabled={busy} onPress={async () => {
                if (await ask(tr('Завершить приём?'), tr('Запись на {0} уйдёт из очереди. Протокол оформляется отдельно.', a.timeFrom), tr('Завершить'))) {
                  void save({ action: 'finish', appointmentId: a.id });
                }
              }} />
            ) : (
              <Button title={tr('Пригласить')} size="sm" variant="tint" disabled={busy} onPress={() => void save({ action: 'call', appointmentId: a.id })} />
            )}
            {v.state !== 'here' && v.state !== 'skipped' ? (
              <IconButton icon="person-remove-outline" size={34} label={tr('Не подошёл')} onPress={async () => {
                if (await ask(tr('Пациент не подошёл?'), tr('Отметка только в живой очереди: запись в МИС не меняется. Если пациент придёт и отметится по QR, он вернётся в очередь.'), tr('Не подошёл'))) {
                  void save({ action: 'skip', appointmentId: a.id });
                }
              }} />
            ) : null}
          </Row>
        );
      })}
      {waiting.length > 2 && (
        <Button size="sm" variant="ghost" icon={expanded ? 'chevron-up' : 'chevron-down'}
          title={expanded ? tr('Свернуть') : tr('Вся очередь ({0})', waiting.length)} onPress={() => setExpanded(!expanded)} />
      )}
      <Sheet visible={edit && !locked} onClose={() => setEdit(false)} title={tr('Задержка и кабинет')}>
        <View style={{ gap: 14 }}>
          <Txt v="caption">{first.branchName} · {relativeDay(first.date)}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[0, 5, 10, 15, 20, 30, 45, 60].map(n =>
              <Chip key={n} selected={n === delay} label={n ? tr('{0} мин', n) : tr('По расписанию')} onPress={() => setDelay(n)} />)}
          </View>
          <Field label={tr('Кабинет')} value={room} onChangeText={setRoom} maxLength={12} placeholder={tr('Например, 204')} />
          <Txt v="caption">{tr('Пациенты увидят изменения в приложении. Время записи останется прежним.')}</Txt>
          {problem ? <Txt v="small" color={t.c.coralInk}>{problem}</Txt> : null}
          <Button title={tr('Обновить очередь')} loading={busy} onPress={() => void save({ action: 'settings', room, delay })} />
        </View>
      </Sheet>
      {showCode && !locked && <BranchCode path={path} visit={first} close={() => setShowCode(false)} />}
    </View>
  );
}

// Render a single path, including four clear modules on every side. No patient details on this screen.
function CodeImage({ code }: { code: string }) {
  const { size, path } = useMemo(() => {
    const matrix = toQR('MYDOC1:' + code);
    const width = Math.sqrt(matrix.length);
    let path = '';
    matrix.forEach((black, i) => {
      if (black) path += `M${i % width + 4} ${Math.floor(i / width) + 4}h1v1h-1Z`;
    });
    return { size: width + 8, path };
  }, [code]);
  return <Svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`}><Path fill="#161425" d={path} /></Svg>;
}

function BranchCode({ path, visit, close }: { path: string; visit: Appointment; close: () => void }) {
  const t = useTheme();
  const { api } = useApp();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let seq = 0;
    const load = async () => {
      const id = ++seq;
      clearTimeout(timer);
      setCode('');
      if (AppState.currentState !== 'active') return;
      try {
        const result = await api.post<{ code: string; refreshIn: number }>(path, { action: 'qr' });
        if (seq !== id) return;
        setCode(result.code);
        setProblem('');
        timer = setTimeout(load, Math.max(1000, result.refreshIn));
      } catch (e) {
        if (seq !== id) return;
        setProblem(errorText(e));
        timer = setTimeout(load, 8000);
      }
    };
    void load();
    const listener = AppState.addEventListener('change', () => void load());
    return () => { seq++; clearTimeout(timer); listener.remove(); };
  }, [api, path]);
  return (
    <Modal visible onRequestClose={close} animationType="none" presentationStyle="fullScreen">
      <ScrollView style={{ backgroundColor: t.c.bg }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 12, padding: 28 }}>
        <Txt v="title" center>{tr('Я на месте')}</Txt>
        <Txt v="bodyStrong" center>{visit.clinicName} · {visit.branchName}</Txt>
        <Txt v="caption" center>{relativeDay(visit.date)}</Txt>
        <View style={{ backgroundColor: '#fff', alignSelf: 'center', width: '100%', maxWidth: 320, aspectRatio: 1, borderRadius: 22 }}>
          {code ? <CodeImage code={code} /> : null}
        </View>
        <Txt v="heading" center style={{ letterSpacing: 4 }}>{code.slice(0, 4)} {code.slice(4)}</Txt>
        <Txt v="caption" center>{problem || tr('Откройте свою запись и отсканируйте код. Он обновляется автоматически.')}</Txt>
        <Button title={tr('Закрыть')} onPress={close} />
      </ScrollView>
    </Modal>
  );
}
