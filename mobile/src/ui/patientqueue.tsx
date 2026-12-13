import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { errorText } from '@/api/client';
import type { Appointment } from '@/api/types';
import { tr } from '@/i18n';
import { clinicToday, inQueue, patientLinePath, useQueue, type PatientLine } from '@/lib/queue';
import { useApp } from '@/state/app';
import { Badge, Button, Card, Field, Icon, ProgressBar, Row, Txt, useToast } from './kit';
import { useTheme } from './theme';

export function QueueNotice({ a }: { a: Appointment }) {
  const t = useTheme();
  const demo = !!a.queuePreview;
  const enabled = inQueue(a, demo) && !a.isPast;
  const { data } = useQueue<PatientLine>(enabled ? patientLinePath(a) : null, a.date === clinicToday() ? 15000 : 30000);
  const toast = useToast();
  const lastDelay = useRef(a.delayMinutes ?? 0);
  useEffect(() => {
    if (!data || data.state === 'done') return;
    if (data.delay !== lastDelay.current) {
      toast(data.delay ? tr('Задержка {0} мин · ориентир {1}', data.delay, data.expected) : tr('Врач снова принимает по расписанию'));
      lastDelay.current = data.delay;
    }
  }, [data, toast]);
  if (!enabled || !data || data.state === 'done') return null;
  const ink = data.delay ? t.c.amberInk : t.c.primaryInk;
  return (
    <Row gap={6} style={{ marginTop: 10 }}>
      <Icon name={data.state === 'called' ? 'enter-outline' : data.delay ? 'time-outline' : 'people-outline'} size={17} color={data.state === 'called' ? t.c.emeraldInk : ink} />
      <Txt v="label" color={data.state === 'called' ? t.c.emeraldInk : ink} style={{ flex: 1 }}>
        {data.state === 'called' ? calledText(data.room) :
          data.delay ? tr('Задержка {0} мин · ориентир {1}', data.delay, data.expected) :
          data.state === 'here' ? (data.ahead ? tr('Вы на месте · впереди {0}', data.ahead) : nextText(data.room)) : tr('Очередь и QR-регистрация')}
      </Txt>
      <Icon name="chevron-forward" size={16} color={ink} />
    </Row>
  );
}

const calledText = (room: string) => (room ? tr('Вас приглашают в кабинет {0}', room) : tr('Вас приглашают в кабинет'));
const nextText = (room: string) => (room ? tr('Вы следующий · каб. {0}', room) : tr('Вы следующий'));

export function PatientQueue({ a, onChanged }: { a: Appointment; onChanged: () => void }) {
  const demo = !!a.queuePreview;
  return inQueue(a, demo) ? <LiveVisit key={patientLinePath(a)} a={a} onChanged={onChanged} /> : null;
}

function LiveVisit({ a, onChanged }: { a: Appointment; onChanged: () => void }) {
  const { api, locked } = useApp();
  const t = useTheme();
  const toast = useToast();
  const path = patientLinePath(a);
  const { data: q, error, refresh } = useQueue<PatientLine>(path, 8000);
  const [permission, request] = useCameraPermissions();
  const [scan, setScan] = useState(false);
  const [manual, setManual] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sending = useRef(false);

  const arrive = async (value: string) => {
    if (sending.current || locked) return;
    setScan(false);
    setProblem('');
    if (!/^\d{8}$/.test(value)) return setProblem(tr('Нужен QR-код этой клиники.'));
    sending.current = true;
    setBusy(true);
    try {
      await api.post(path, { code: value });
      setCode('');
      setManual(false);
      refresh();
      onChanged();
      toast(tr('Врач видит, что вы на месте'));
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
      sending.current = false;
    }
  };
  if (locked) return null;
  if (error) return <Button title={tr('Обновить очередь')} icon="refresh" variant="tint" size="sm" onPress={refresh} />;
  if (!q) return <Txt v="small">{tr('Обновляем очередь…')}</Txt>;
  if (q.state === 'done') return <Badge label={tr('Приём завершён')} tone="emerald" icon="checkmark-circle" />;
  return (
    <Card tone="primary" padding={14} style={{ marginTop: 12 }}>
      <Row>
        <Txt v="bodyStrong" color={t.c.primaryInk} style={{ flex: 1 }}>{tr('Живая очередь')}</Txt>
        {q.room ? <Badge label={tr('Каб. {0}', q.room)} /> : null}
      </Row>
      {q.preview ? <Txt v="small">{tr('Демо на дату записи')}</Txt> : null}
      {/* The doctor pressed «Пригласить»: the one thing that matters now, in large letters. */}
      {q.state === 'called' ? (
        <View style={{ marginTop: 10, backgroundColor: t.c.emeraldTint, borderRadius: 16, padding: 14, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Icon name="enter-outline" size={26} color={t.c.emeraldInk} />
          <Txt v="heading" color={t.c.emeraldInk} style={{ flex: 1 }}>{calledText(q.room)}</Txt>
        </View>
      ) : null}
      {q.state === 'skipped' ? (
        <Txt v="label" color={t.c.amberInk} style={{ marginTop: 8 }}>
          {tr('Врач отметил, что вы не подошли. Если вы уже в клинике, отметьтесь по QR: вас вернут в очередь.')}
        </Txt>
      ) : null}
      {q.state !== 'called' ? (
        <Txt v="heading" style={{ marginTop: 8 }}>{q.ahead === 0 ? nextText(q.room) : tr('Впереди: {0}', q.ahead)}</Txt>
      ) : null}
      <View style={{ marginVertical: 10 }}>
        <ProgressBar animate value={1 - q.ahead / (q.totalBefore + 1)} trackColor={t.c.surface} />
      </View>
      <Txt v="bodyStrong">{tr('Ориентир — {0}', q.expected)}{q.nextDay ? ' · ' + tr('Завтра') : ''}</Txt>
      {!q.preview && <Txt v="caption">{tr('Ожидание около {0} мин', q.minutes)}</Txt>}
      {q.delay > 0 && <Txt v="label" color={t.c.amberInk} style={{ marginTop: 6 }}>
        {tr('Врач задерживается на {0} мин. Время записи не изменилось.', q.delay)}
        {a.canChange ? ' ' + tr('Можно перенести запись ниже.') : ''}
      </Txt>}
      <View style={{ marginTop: 12, gap: 8 }}>
        {/* Invited: the banner above says it all; «Вы на месте» would claim a check-in that may not have happened. */}
        {q.state === 'called' ? null : q.state === 'here' ? <Badge label={tr('Вы на месте')} tone="emerald" icon="checkmark-circle" /> : (
          <>
            {scan && permission?.granted && (
              <View style={{ borderRadius: 18, overflow: 'hidden' }}>
                <CameraView
                  style={{ height: 210 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onMountError={() => { setScan(false); setManual(true); }}
                  onBarcodeScanned={({ data }) => void arrive(/^MYDOC1:\d{8}$/.test(data) ? data.slice(7) : '')}
                />
              </View>
            )}
            <Button size="md" title={scan ? tr('Закрыть камеру') : tr('Я на месте · сканировать QR')} icon="qr-code-outline" loading={busy}
              onPress={async () => {
                if (scan) return setScan(false);
                setProblem('');
                try {
                  if (permission?.granted || (await request()).granted) { setManual(false); setScan(true); }
                  else setManual(true);
                } catch { setManual(true); }
              }} />
            {!manual ? <Button title={tr('Ввести код вручную')} variant="ghost" size="sm" disabled={busy} onPress={() => { setScan(false); setManual(true); }} /> : (
              <>
                <Field keyboardType="number-pad" placeholder={tr('8 цифр под QR-кодом')} maxLength={8} value={code} onChangeText={s => setCode(s.replace(/\D/g, ''))} />
                <Button title={tr('Подтвердить прибытие')} size="sm" disabled={busy || code.length !== 8} onPress={() => void arrive(code)} />
              </>
            )}
            {problem ? <Txt v="caption" color={t.c.coralInk}>{problem}</Txt> : null}
          </>
        )}
      </View>
    </Card>
  );
}
