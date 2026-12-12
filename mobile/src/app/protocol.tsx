import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Pressable, ScrollView, Switch, TextInput, View } from 'react-native';

import { ApiError, errorText } from '@/api/client';
import type { ProtocolTemplate, TemplateField } from '@/api/types';
import { tr } from '@/i18n';
import { addDays, dayMonth, todayYmd } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Badge, Button, Card, Chip, Field, Icon, Row, Screen, Section, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

type Values = Record<string, string | boolean>;

/** What the gateway made of the dictation: field values, and which of them were inferred rather than heard. */
type Draft = { values: Values; filled: string[]; suggested: string[]; engine: 'claude' | 'rules'; note: string | null };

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
  // Dictation: the phone's own speech recognition types into this field, the gateway spreads the text over the fields.
  const [speech, setSpeech] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fromSpeech, setFromSpeech] = useState<Record<string, 'heard' | 'suggested'>>({});
  const speechRef = useRef<ComponentRef<typeof TextInput>>(null);

  const tpl = templates.data?.find((x) => x.id === (templateId ?? templates.data?.[0]?.id));
  const set = (id: string, v: string | boolean) => {
    setValues((old) => ({ ...old, [id]: v }));
    setErrors((old) => ({ ...old, [id]: '' }));
    // A field the doctor touched is the doctor's now, not the dictation's.
    setFromSpeech((old) => {
      if (!old[id]) return old;
      const next = { ...old };
      delete next[id];
      return next;
    });
  };

  const parse = async () => {
    if (!tpl) return;
    if (speech.trim().length < 10) {
      toast(tr('Надиктуйте хотя бы пару фраз о приёме'), { error: true });
      return;
    }
    setDrafting(true);
    try {
      const d = await api.post<Draft>(`/doctor/clinics/${p.clinicId}/protocols/draft`, { appointmentId: Number(p.appointmentId), templateId: tpl.id, text: speech });
      // Fields the doctor filled by hand stay as they are; empty ones and earlier dictation results take the new values.
      setValues((old) => {
        const next = { ...old };
        for (const [id, v] of Object.entries(d.values)) {
          const own = old[id] !== undefined && old[id] !== '' && old[id] !== false && !fromSpeech[id];
          if (!own) next[id] = v;
        }
        return next;
      });
      setFromSpeech((old) => {
        const next = { ...old };
        for (const id of d.filled) next[id] = d.suggested.includes(id) ? 'suggested' : 'heard';
        return next;
      });
      setErrors({});
      setDraft(d);
      speechRef.current?.blur();
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setDrafting(false);
    }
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
    <Screen
      title={tr('Протокол приёма')}
      back
      keyboard
      footer={tpl ? <Button title={draft ? tr('Подтвердить и сохранить') : tr('Сохранить протокол')} onPress={save} loading={busy} /> : undefined}
    >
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
            {tpl ? (
              <DictationCard
                text={speech}
                onText={setSpeech}
                inputRef={speechRef}
                busy={drafting}
                onParse={parse}
                draft={draft}
                total={tpl.groups.reduce((n, g) => n + g.fields.length, 0)}
              />
            ) : null}
            {tpl?.groups.map((g) => (
              <View key={g.num}>
                <Section title={g.name} style={{ marginTop: 22 }} />
                <View style={{ gap: 12 }}>
                  {g.fields.map((f) => (
                    <FieldInput key={f.id} f={f} value={values[f.id]} error={errors[f.id]} mark={fromSpeech[f.id]} onChange={(v) => set(f.id, v)} />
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

/**
 * The doctor speaks, the phone's speech recognition writes (the microphone key on the iOS and Android keyboards),
 * and the gateway spreads the text over the template: Claude when the clinic connected it, a keyword parser otherwise.
 */
function DictationCard({
  text,
  onText,
  inputRef,
  busy,
  onParse,
  draft,
  total,
}: {
  text: string;
  onText: (s: string) => void;
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  busy: boolean;
  onParse: () => void;
  draft: Draft | null;
  total: number;
}) {
  const t = useTheme();
  return (
    <Card style={{ marginTop: 16 }}>
      <Row gap={12} align="flex-start">
        <Pressable
          onPress={() => inputRef.current?.focus()}
          accessibilityRole="button"
          accessibilityLabel={tr('Начать диктовку')}
          style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.c.primaryTint, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="mic-outline" size={22} color={t.c.primaryInk} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Txt v="bodyStrong">{tr('Надиктуйте приём')}</Txt>
          <Txt v="caption" style={{ marginTop: 2 }}>
            {tr('Жалобы, когда началось, осмотр, диагноз и лечение. Поля заполнятся сами, вы проверите и подтвердите.')}
          </Txt>
        </View>
      </Row>
      <Field
        inputRef={inputRef}
        value={text}
        onChangeText={onText}
        multiline
        placeholder={tr('Нажмите микрофон на клавиатуре и говорите')}
        style={{ marginTop: 12 }}
        accessibilityLabel={tr('Текст диктовки')}
      />
      <Button title={draft ? tr('Разобрать заново') : tr('Разложить по полям')} icon="list-outline" variant={draft ? 'secondary' : 'primary'} onPress={onParse} loading={busy} style={{ marginTop: 12 }} />
      {draft ? (
        <View style={{ marginTop: 12, gap: 4 }}>
          <Txt v="small" color={t.c.primaryInk}>
            {tr('Заполнено полей: {0} из {1}. Проверьте отмеченные и сохраните.', String(draft.filled.length), String(total))}
          </Txt>
          <Txt v="small">{draft.engine === 'claude' ? tr('Разобрал Claude') : tr('Разобрано по ключевым словам')}</Txt>
          {draft.note ? <Txt v="small">{tr(draft.note)}</Txt> : null}
        </View>
      ) : null}
    </Card>
  );
}

function FieldInput({
  f,
  value,
  error,
  mark,
  onChange,
}: {
  f: TemplateField;
  value: string | boolean | undefined;
  error?: string;
  mark?: 'heard' | 'suggested';
  onChange: (v: string | boolean) => void;
}) {
  const t = useTheme();
  const label = `${f.label}${f.unit ? `, ${f.unit}` : ''}${f.required ? ' *' : ''}`;
  const badge = mark ? (
    <View style={{ marginBottom: 6, marginLeft: 4 }}>
      <Badge label={mark === 'suggested' ? tr('предложено, проверьте') : tr('из диктовки')} tone={mark === 'suggested' ? 'amber' : 'muted'} />
    </View>
  ) : null;
  return (
    <View>
      {badge}
      <FieldBody f={f} label={label} value={value} error={error} onChange={onChange} t={t} />
    </View>
  );
}

function FieldBody({
  f,
  label,
  value,
  error,
  onChange,
  t,
}: {
  f: TemplateField;
  label: string;
  value: string | boolean | undefined;
  error?: string;
  onChange: (v: string | boolean) => void;
  t: ReturnType<typeof useTheme>;
}) {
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
