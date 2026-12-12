import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';

import { ApiError, errorText } from '@/api/client';
import type { Appointment } from '@/api/types';
import { tr } from '@/i18n';
import { clearCache } from '@/lib/cache';
import { dayMonth, money, relativeDay, shortFio } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { ask, Button, Divider, Icon, Row, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

type Option = {
  offer: string; branchId: number; branchName: string; doctorId: number; doctorName: string;
  distanceKm: number | null; price: number | null; date: string; time: string;
};

export function TransferOptions({ visit, busy, setBusy, done }: {
  visit: Appointment; busy: boolean; setBusy: (v: boolean) => void; done: () => void;
}) {
  const { api, bump } = useApp();
  const t = useTheme();
  const toast = useToast();
  const path = `/patient/clinics/${visit.clinicId}/appointments/${visit.id}`;
  const options = useLoad(() => api.get<Option[]>(path + '/alternatives'), [path]);
  const [sending, setSending] = useState('');
  const [problem, setProblem] = useState('');
  const price = (o: Option) => o.price == null ? tr('Цена уточняется') : money(o.price);

  const select = async (o: Option) => {
    if (busy) return;
    const patient = visit.patient ? ((visit.patient.age ?? 99) < 18 ? tr('Для ребёнка: {0}', visit.patient.fio) : tr('Запись для: {0}', visit.patient.fio)) + '\n' : '';
    const previous = `${dayMonth(visit.date)}, ${visit.timeFrom} · ${visit.branchName}`;
    const next = `${dayMonth(o.date)}, ${o.time} · ${o.branchName}\n${o.doctorName} · ${price(o)}`;
    const change = o.branchId === visit.branchId ? '' : '\n\n' + tr('После подтверждения новой записи прежняя будет отменена.');
    if (!(await ask(tr('Перенести приём?'), patient + visit.services.map((s) => s.name).join(', ') +
      '\n\n' + tr('Было') + '\n' + previous + '\n\n' + tr('Станет') + '\n' + next + change, tr('Перенести')))) return;
    setBusy(true);
    setSending(o.offer);
    setProblem('');
    try {
      await api.post(path + '/transfer', { offer: o.offer });
      clearCache('slots:');
      bump();
      done();
      toast(tr('Запись перенесена на {0}, {1}', dayMonth(o.date), o.time));
    } catch (e) {
      if (e instanceof ApiError && (e.isNetwork || e.code === 'transfer_uncertain')) {
        clearCache('slots:');
        bump();
        done();
        Alert.alert(tr('Проверьте записи'), tr('Не удалось подтвердить результат. Проверьте обе записи и свяжитесь с клиникой перед повторным переносом.'));
      } else {
        setProblem(errorText(e));
        await options.refresh();
      }
    } finally {
      setSending('');
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 18, gap: 8 }}>
      <Txt v="heading">{tr('Варианты переноса')}</Txt>
      {visit.status === 'prepaid' ? <Txt v="small">{tr('Для предоплаченного визита доступен только исходный филиал.')}</Txt> : null}
      {problem ? <Txt v="small" color={t.c.coralInk}>{problem}</Txt> : null}
      {options.loading || options.refreshing ? (
        <Row><ActivityIndicator color={t.c.primary} /><Txt v="caption">{tr('Проверяем свободное время…')}</Txt></Row>
      ) : options.error ? (
        <><Txt v="caption">{errorText(options.error)}</Txt>
          <Button title={tr('Повторить')} variant="tint" size="sm" onPress={options.refresh} /></>
      ) : options.data?.length ? (
        <View style={{ borderRadius: 16, backgroundColor: t.c.primaryTint, paddingHorizontal: 14 }}>
          {options.data.map((o, i) => (
            <View key={o.offer}>
              {i > 0 ? <Divider /> : null}
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => select(o)}
                style={({ pressed }) => ({ paddingVertical: 13, opacity: pressed || (busy && sending !== o.offer) ? 0.55 : 1 })}>
                <Row>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                      <Txt v="bodyStrong" color={t.c.primaryInk}>{relativeDay(o.date)}, {o.time}</Txt>
                      <Txt v="bodyStrong">{price(o)}</Txt>
                    </Row>
                    <Txt v="caption" color={t.c.graphite}>{o.branchName} · {shortFio(o.doctorName)}</Txt>
                    {o.branchId === visit.branchId ?
                      <Txt v="small">{tr('После ремонта')}</Txt> :
                      <Txt v="small">{o.distanceKm == null ? tr('Другой филиал') : tr('{0} км от вашего филиала по прямой', String(o.distanceKm).replace('.', ','))}</Txt>}
                  </View>
                  {sending === o.offer ? <ActivityIndicator color={t.c.primary} /> : <Icon name="chevron-forward" color={t.c.primaryInk} size={18} />}
                </Row>
              </Pressable>
            </View>
          ))}
        </View>
      ) : <Txt v="caption">{tr('Свободных вариантов пока нет. Выберите дату вручную или свяжитесь с клиникой.')}</Txt>}
    </View>
  );
}
