import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { errorText } from '@/api/client';
import type { DoctorClinic, ManagerClinic } from '@/api/types';
import { tr } from '@/i18n';
import { clearCache } from '@/lib/cache';
import { addDays, dayMonth, todayYmd } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { ask, Async, Badge, Button, Card, Chip, Empty, Field, Row, Screen, Section, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

type Equipment = { equipment: { id: string; name: string; serviceIds: number[] }[]; services: { id: number; name: string }[] };
type Preview = { count: number; patients: number; visits: { id: number; date: string; timeFrom: string; patient: string; doctorName: string; services: string[] }[] };
type Outage = {
  id: number;
  branchId: number;
  branchName: string;
  author: string;
  equipment: string;
  dateFrom: string;
  dateTo: string;
  reason: string;
  affected: number;
  notified: number;
  active: boolean;
};

const ru = (d: string) => (d ? d.split('-').reverse().join('.') : '');
const ymd = (s: string) => {
  const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

/** The same form for staff, scoped to the signed-in role and a single branch. */
export default function Outages() {
  const params = useLocalSearchParams<{ clinicId?: string; branchId?: string }>();
  const { api, session } = useApp();
  const doctor = session?.role === 'doctor';
  const base = doctor ? '/doctor/clinics' : '/manager/clinics';
  const clinics = useLoad(() => api.get<(DoctorClinic | ManagerClinic)[]>(base), [base]);
  const [pick, setPick] = useState({ clinicId: params.clinicId, branchId: Number(params.branchId) });
  const clinic = clinics.data?.find((c) => c.id === pick.clinicId) ?? (clinics.data?.length === 1 ? clinics.data[0] : null);
  const branch = clinic?.branches.find((b) => b.id === pick.branchId)
    ?? (!doctor || clinic?.branches.length === 1 ? clinic?.branches[0] : null);
  return (
    <Screen title={tr('Поломка оборудования')} back keyboard>
      <Async state={clinics}>
        {(items) => items.length ? (
          <>
            <Txt v="caption">{tr('Отметьте, что сломалось. Приложение найдёт всех, кто записан на это оборудование, и напишет им в WhatsApp. Новая запись на эти дни закроется.')}</Txt>
            {doctor && items.length > 1 ? (
              <>
                <Section title={tr('Клиника')} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {items.map((c) => (
                    <Chip key={c.id} label={c.name} selected={c === clinic}
                      onPress={() => { if (c !== clinic) setPick({ clinicId: c.id, branchId: 0 }); }} />
                  ))}
                </View>
              </>
            ) : clinic ? <Txt v="bodyStrong" style={{ marginTop: 14 }}>{clinic.name}</Txt> : null}
            {clinic && clinic.branches.length > 1 ? (
              <>
                <Section title={tr('Филиал')} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {clinic.branches.map((b) => (
                    <Chip key={b.id} label={b.name} selected={b === branch} onPress={() => setPick({ clinicId: clinic.id, branchId: b.id })} />
                  ))}
                </View>
              </>
            ) : branch ? <Txt v="caption" style={{ marginTop: 8 }}>{branch.name}</Txt> : null}
            {clinic && !clinic.branches.length ? <Empty icon="business-outline" title={tr('Нет доступных филиалов')} /> : null}
            {clinic && branch ? (
              <OutageForm key={`${base}/${clinic.id}/${branch.id}`} doctor={doctor} branchId={branch.id}
                path={`${base}/${clinic.id}/outages`} location={`${clinic.name} · ${branch.name}`} />
            ) : null}
          </>
        ) : <Empty icon="business-outline" title={tr('Нет доступных филиалов')} />}
      </Async>
    </Screen>
  );
}

function OutageForm({ path, doctor, branchId, location }: { path: string; doctor: boolean; branchId: number; location: string }) {
  const t = useTheme();
  const toast = useToast();
  const { api, bump } = useApp();
  const eq = useLoad(() => api.get<Equipment>(`${path}/equipment`, { branchId }), [path, branchId]);
  const list = useLoad(async () => {
    const rows = await api.get<Outage[]>(path);
    return doctor ? rows.filter((o) => o.branchId === branchId) : rows;
  }, [path, doctor, branchId], { focus: true });

  const today = todayYmd();
  const [kind, setKind] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 1));
  const [reason, setReason] = useState('');
  const body = useMemo(() => ({ branchId, equipment: name.trim(), serviceIds: picked, dateFrom: from, dateTo: to, reason: reason.trim() }),
    [branchId, name, picked, from, to, reason]);
  const [checked, setChecked] = useState<{ body: typeof body; result: Preview } | null>(null);
  const preview = checked?.body === body ? checked.result : null;
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null);

  const chooseKind = (id: string) => {
    setKind(id);
    const e = eq.data?.equipment.find((x) => x.id === id);
    if (e) {
      setName(e.name);
      setPicked(e.serviceIds);
    } else {
      setName('');
      setPicked([]);
    }
  };

  const check = async () => {
    if (!name.trim() || !picked.length) return toast(tr('Выберите оборудование и услуги'), { error: true });
    setBusy('preview');
    try {
      setChecked({ body, result: await api.post<Preview>(`${path}/preview`, body) });
    } catch (e) {
      setChecked(null);
      void list.reload();
      toast(errorText(e), { error: true });
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    if (!preview || busy) return;
    const msg = preview.patients
      ? tr('Напишем в WhatsApp пациентам: {0}. Запись на эти услуги закроется до {1}.', String(preview.patients), dayMonth(to))
      : tr('Записанных нет. Запись на эти услуги закроется до {0}.', dayMonth(to));
    if (!(await ask(tr('Сообщить о поломке?'), `${location}\n${tr(body.equipment)} · ${ru(from)} – ${ru(to)}\n\n${msg}`, tr('Сообщить')))) return;
    setBusy('send');
    try {
      const r = await api.post<{ affected: number; patients: number; notified: number }>(path, body);
      clearCache('slots:');
      bump();
      toast(r.patients ? tr('Написали пациентам: {0} из {1}', String(r.notified), String(r.patients)) : tr('Запись на эти дни закрыта'));
      setChecked(null);
      setKind(null);
      setName('');
      setPicked([]);
      setReason('');
      await list.reload();
    } catch (e) {
      setChecked(null);
      void list.reload();
      toast(errorText(e), { error: true });
    } finally {
      setBusy(null);
    }
  };

  const fixed = async (o: Outage) => {
    if (!(await ask(tr('Оборудование починили?'), tr('Запись на эти услуги снова откроется.'), tr('Да, починили')))) return;
    try {
      await api.delete(`${path}/${o.id}`);
      clearCache('slots:');
      bump();
      await list.reload();
    } catch (e) {
      toast(errorText(e), { error: true });
    }
  };

  const ranges: [string, string, string][] = [
    [tr('Сегодня'), today, today],
    [tr('Сегодня и завтра'), today, addDays(today, 1)],
    [tr('3 дня'), today, addDays(today, 2)],
    [tr('Неделя'), today, addDays(today, 6)],
  ];

  return (
    <>
      <Section title={tr('Что сломалось')} />
      <Async state={eq}>
        {(data) =>
          data ? (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {data.equipment.map((e) => (
                  <Chip key={e.id} label={tr(e.name)} selected={kind === e.id} onPress={() => chooseKind(e.id)} />
                ))}
                <Chip label={tr('Другое')} selected={kind === 'other'} onPress={() => chooseKind('other')} />
              </View>
              {kind === 'other' ? (
                <Field label={tr('Название')} value={name} onChangeText={setName} maxLength={80} placeholder={tr('Например: аппарат МРТ')} style={{ marginTop: 12 }} />
              ) : null}
              {kind ? (
                <>
                  <Txt v="small" style={{ marginTop: 14, marginBottom: 8, marginLeft: 4 }}>
                    {tr('Услуги на этом оборудовании')}
                  </Txt>
                  <ScrollView style={{ maxHeight: 220 }} nestedScrollEnabled>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {data.services.map((s) => (
                        <Chip
                          key={s.id}
                          label={s.name}
                          selected={picked.includes(s.id)}
                          onPress={() => setPicked((old) => (old.includes(s.id) ? old.filter((x) => x !== s.id) : [...old, s.id]))}
                        />
                      ))}
                    </View>
                  </ScrollView>
                </>
              ) : null}
            </>
          ) : null
        }
      </Async>

      <Section title={tr('Когда')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {ranges.map(([label, a, b]) => (
          <Chip
            key={label}
            label={label}
            selected={from === a && to === b}
            onPress={() => {
              setFrom(a);
              setTo(b);
            }}
          />
        ))}
      </View>
      <Row gap={12} style={{ marginTop: 12 }}>
        <DateField label={tr('С')} value={from} onChange={setFrom} />
        <DateField label={tr('По')} value={to} onChange={setTo} />
      </Row>
      <Field
        label={tr('Что сказать пациентам')}
        value={reason}
        onChangeText={setReason}
        maxLength={300}
        multiline
        placeholder={tr('Например: датчик в ремонте, вернём в пятницу')}
        style={{ marginTop: 12 }}
      />

      <Button title={doctor ? tr('Проверить число записей') : tr('Проверить, кого это затронет')} variant="secondary" icon="people-outline" onPress={check} disabled={!!busy} loading={busy === 'preview'} style={{ marginTop: 16 }} />

      {preview ? (
        <Card style={{ marginTop: 12 }}>
          <Txt v="bodyStrong">
            {preview.count ? tr('Записей: {0}, пациентов: {1}', String(preview.count), String(preview.patients)) : tr('На эти дни никто не записан')}
          </Txt>
          {preview.visits.map((v) => (
            <View key={v.id} style={{ marginTop: 10 }}>
              <Txt v="small" color={t.c.graphite}>
                {dayMonth(v.date)}, {v.timeFrom} · {v.patient}
              </Txt>
              <Txt v="small">
                {v.services.join(', ')} · {v.doctorName}
              </Txt>
            </View>
          ))}
          {!doctor && preview.count > preview.visits.length ? (
            <Txt v="small" style={{ marginTop: 10 }}>
              {tr('И ещё {0}', String(preview.count - preview.visits.length))}
            </Txt>
          ) : null}
          <Button
            title={preview.patients ? tr('Предупредить пациентов') : tr('Закрыть запись на эти дни')}
            icon="megaphone-outline"
            onPress={send}
            loading={busy === 'send'}
            style={{ marginTop: 14 }}
          />
        </Card>
      ) : null}

      <Section title={doctor ? tr('В ремонте в этом филиале') : tr('Поломки')} />
      <Async state={list}>
        {(items) =>
          items.length ? (
            <View style={{ gap: 10 }}>
              {items.map((o) => (
                <Card key={o.id}>
                  <Row>
                    <Txt v="bodyStrong" style={{ flex: 1 }}>
                      {o.equipment}
                    </Txt>
                    <Badge label={o.active ? tr('в ремонте') : tr('работает')} tone={o.active ? 'coral' : 'muted'} />
                  </Row>
                  <Txt v="small" style={{ marginTop: 4 }}>
                    {o.branchName} · {o.dateFrom === o.dateTo ? dayMonth(o.dateFrom) : `${dayMonth(o.dateFrom)} – ${dayMonth(o.dateTo)}`}
                  </Txt>
                  <Txt v="small">{tr('Записей: {0}, написали: {1}', String(o.affected), String(o.notified))}</Txt>
                  {o.author ? <Txt v="small">{tr('Автор сообщения · {0}', o.author)}</Txt> : null}
                  {o.reason ? (
                    <Txt v="caption" style={{ marginTop: 6 }}>
                      {o.reason}
                    </Txt>
                  ) : null}
                  {!doctor && o.active ? <Button title={tr('Оборудование починили')} variant="tint" size="sm" onPress={() => fixed(o)} style={{ marginTop: 10 }} /> : null}
                </Card>
              ))}
            </View>
          ) : (
            <Empty icon="construct-outline" title={tr('Поломок нет')} text={tr('Всё оборудование работает')} />
          )
        }
      </Async>
    </>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (d: string) => void }) {
  const [text, setText] = useState(ru(value));
  useEffect(() => { if (value) setText(ru(value)); }, [value]);
  return (
    <Field
      label={label}
      value={text}
      placeholder={tr('дд.мм.гггг')}
      keyboardType="numbers-and-punctuation"
      onChangeText={(s) => {
        setText(s);
        onChange(ymd(s));
      }}
      style={{ flex: 1 }}
    />
  );
}
