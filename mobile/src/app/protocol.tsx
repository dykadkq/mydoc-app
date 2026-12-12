import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';

import { ApiError, errorText } from '@/api/client';
import type { ProtocolTemplate, TemplateField } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, dayMonth, todayYmd } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Button, Card, Chip, Field, Icon, Row, Screen, Section, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

type Values = Record<string, string | boolean>;

/** A protocol by template: required fields and value lists are checked here and again on the gateway. */
export default function Protocol() {
  const p = useLocalSearchParams<{ clinicId: string; appointmentId: string; patientName?: string }>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, bump } = useApp();
  const templates = useLoad(() => api.get<ProtocolTemplate[]>('/doctor/templates'), []);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const tpl = templates.data?.find((x) => x.id === (templateId ?? templates.data?.[0]?.id));
  const set = (id: string, v: string | boolean) => {
    setValues((old) => ({ ...old, [id]: v }));
    setErrors((old) => ({ ...old, [id]: '' }));
  };

  const save = async () => {
    if (!tpl) return;
    const missing: Record<string, string> = {};
    for (const g of tpl.groups) for (const f of g.fields) if (f.required && (values[f.id] === undefined || values[f.id] === '')) missing[f.id] = tr('Заполните поле');
    if (Object.keys(missing).length) {
      setErrors(missing);
      toast(tr('Заполните обязательные поля'), { error: true });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const r = await api.post<{ savedTo: 'mydoc' | 'demo' | 'app'; followUpDate?: string | null; followUpNotice?: boolean }>(`/doctor/clinics/${p.clinicId}/protocols`, {
        appointmentId: Number(p.appointmentId),
        templateId: tpl.id,
        values,
      });
      bump();
      // 'app': this clinic's MyDoc does not take protocols yet (501), so the gateway keeps it; the patient sees it anyway.
      const where = r.savedTo === 'app' ? tr('Протокол сохранён в приложении: MyDoc пока не принимает протоколы.') : tr('Протокол сохранён.');
      toast(r.followUpDate ? `${where} ${tr('Пациент получит приглашение на {0}.', dayMonth(r.followUpDate))}` : `${where} ${tr('Пациент видит его в медкарте.')}`);
      router.back();
    } catch (e) {
      if (e instanceof ApiError && e.status === 501) setNotice(`${tr('MyDoc пока не принимает протоколы')}. ${tr(e.message)}`);
      else toast(errorText(e), { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={tr('Протокол приёма')} back keyboard footer={tpl ? <Button title={tr('Сохранить протокол')} onPress={save} loading={busy} /> : undefined}>
      {p.patientName ? <Txt v="caption">{p.patientName}</Txt> : null}
      <Async state={templates}>
        {(list) => (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
              {list.map((x) => (
                <Chip key={x.id} label={x.name} selected={x.id === tpl?.id} onPress={() => setTemplateId(x.id)} />
              ))}
            </ScrollView>
            {notice ? (
              <Card tone="amber" style={{ marginTop: 14 }}>
                <Txt v="caption" color={t.c.amberInk}>
                  {notice}
                </Txt>
                <Txt v="small" color={t.c.amberInk} style={{ marginTop: 6 }}>
                  {tr('Черновик остался на экране, ничего не потеряно.')}
                </Txt>
              </Card>
            ) : null}
            {tpl?.groups.map((g) => (
              <View key={g.num}>
                <Section title={g.name} style={{ marginTop: 22 }} />
                <View style={{ gap: 12 }}>
                  {g.fields.map((f) => (
                    <FieldInput key={f.id} f={f} value={values[f.id]} error={errors[f.id]} onChange={(v) => set(f.id, v)} />
                  ))}
                </View>
              </View>
            ))}
          </>
        )}
      </Async>
    </Screen>
  );
}

function FieldInput({ f, value, error, onChange }: { f: TemplateField; value: string | boolean | undefined; error?: string; onChange: (v: string | boolean) => void }) {
  const t = useTheme();
  const label = `${f.label}${f.unit ? `, ${f.unit}` : ''}${f.required ? ' *' : ''}`;
  if (f.type === 'select') {
    return (
      <View>
        <Txt v="small" style={{ marginBottom: 6, marginLeft: 4 }} color={error ? t.c.red : undefined}>
          {label}
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(f.options ?? []).map((o) => (
            <Chip key={o} label={o} selected={value === o} onPress={() => onChange(o)} />
          ))}
        </View>
      </View>
    );
  }
  if (f.type === 'checkbox') {
    return (
      <Card padding={14}>
        <Row>
          <Txt v="bodyStrong" style={{ flex: 1 }}>
            {f.label}
          </Txt>
          <Switch value={value === true} onValueChange={onChange} trackColor={{ true: t.c.primary, false: t.c.line }} thumbColor="#fff" />
        </Row>
      </Card>
    );
  }
  if (f.type === 'date') {
    // Quick picks cover what doctors set most: a repeat visit in a week or a month, a certificate for a year.
    const picks: [string, string][] = [
      [tr('через неделю'), addDays(todayYmd(), 7)],
      [tr('через 2 недели'), addDays(todayYmd(), 14)],
      [tr('через месяц'), addDays(todayYmd(), 30)],
      [tr('через 3 месяца'), addDays(todayYmd(), 91)],
    ];
    const v = typeof value === 'string' ? value : '';
    const ru = v ? v.split('-').reverse().join('.') : '';
    return (
      <View>
        <Txt v="small" style={{ marginBottom: 6, marginLeft: 4 }}>
          {label}
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          {picks.map(([l, d]) => (
            <Chip key={l} label={l} selected={v === d} onPress={() => onChange(d)} />
          ))}
          {v ? (
            <Pressable onPress={() => onChange('')} style={{ justifyContent: 'center', paddingHorizontal: 6 }}>
              <Icon name="close-circle" size={22} color={t.c.mist} />
            </Pressable>
          ) : null}
        </View>
        <Field
          value={ru}
          placeholder={tr('дд.мм.гггг')}
          keyboardType="numbers-and-punctuation"
          onChangeText={(s) => {
            const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
            onChange(m ? `${m[3]}-${m[2]}-${m[1]}` : s);
          }}
        />
      </View>
    );
  }
  return (
    <Field
      label={label}
      value={typeof value === 'string' ? value : ''}
      onChangeText={onChange}
      placeholder={f.hint}
      error={error || null}
      multiline={f.type === 'multiline'}
      keyboardType={f.type === 'number' ? 'decimal-pad' : 'default'}
    />
  );
}
