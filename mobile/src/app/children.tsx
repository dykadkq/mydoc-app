import { useState } from 'react';
import { View } from 'react-native';

import { errorText } from '@/api/client';
import type { Appointment, Child, FamilyLookup, Relation, Visit } from '@/api/types';
import { tr } from '@/i18n';
import { firstName, years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { AppointmentCard } from '@/ui/appointments';
import { ask, Async, Avatar, Badge, Button, Card, Chip, Empty, Field, Loading, Row, Screen, Section, Sheet, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';
import { VisitRow } from '@/ui/visits';

const ACCESS: Record<Child['access'], { label: string; tone: 'muted' | 'amber' | 'emerald' | 'coral' }> = {
  none: { label: 'Медкарта закрыта', tone: 'muted' },
  pending: { label: 'Ждёт подтверждения клиники', tone: 'amber' },
  code: { label: 'Ждёт кода из WhatsApp', tone: 'amber' },
  confirmed: { label: 'Доступ открыт', tone: 'emerald' },
  rejected: { label: 'Клиника отклонила заявку', tone: 'coral' },
};

/** Demo mode only: the consent code the gateway showed instead of sending, put into the code field. */
const demoCodes = new Map<number, string>();

export const RELATION_LABEL: Record<Relation, string> = {
  child: 'Ребёнок',
  parent: 'Мама или папа',
  spouse: 'Супруг или супруга',
  grandparent: 'Бабушка или дедушка',
  other: 'Другой родственник',
};

/**
 * Family mode. Children whose card carries the patient's number appear by themselves; anyone else is added by IIN.
 * Nobody's records open without consent: an adult passes on a code from WhatsApp, a child (or an adult without a
 * phone) is confirmed by the clinic. Then the relative can be booked («Для кого запись») and switched to in Medcard.
 */
export default function Family() {
  const { api } = useApp();
  const list = useLoad(() => api.get<Child[]>('/patient/children'), []);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <Screen title={tr('Семья')} back onRefresh={() => void list.refresh()} refreshing={list.refreshing}>
      <Txt v="caption" style={{ marginBottom: 12 }}>
        {tr('Записывайте родных к врачу и смотрите их заключения из одного аккаунта. Без согласия человека или подтверждения клиники его медкарта не откроется.')}
      </Txt>
      <Button title={tr('Добавить члена семьи')} icon="person-add-outline" variant="tint" onPress={() => setAdding(true)} style={{ marginBottom: 14 }} />
      <Async state={list}>
        {(people) =>
          people.length ? (
            <View style={{ gap: 12 }}>
              {people.map((c) => {
                const key = `${c.clinicId}${c.id}`;
                return <PersonCard key={key} c={c} open={open === key} onToggle={() => setOpen(open === key ? null : key)} onChanged={() => void list.reload()} />;
              })}
            </View>
          ) : (
            <Empty icon="people-outline" title={tr('Пока никого')} text={tr('Добавьте маму, ребёнка или супруга по ИИН. Дети, в карте которых указан ваш номер, появятся здесь сами.')} />
          )
        }
      </Async>
      <AddSheet visible={adding} onClose={() => setAdding(false)} onAdded={() => void list.reload()} />
    </Screen>
  );
}

function PersonCard({ c, open, onToggle, onChanged }: { c: Child; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const { api } = useApp();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(() => (c.memberId ? (demoCodes.get(c.memberId) ?? '') : ''));
  const a = ACCESS[c.access] ?? ACCESS.none;
  const relation = RELATION_LABEL[c.relation ?? 'child'];

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(false);
    }
  };

  const request = () =>
    act(async () => {
      await api.post(`/patient/children/${c.clinicId}/${c.id}/access`);
      toast(tr('Заявка отправлена. Регистратура проверит свидетельство о рождении.'));
      onChanged();
    });

  const confirm = () =>
    act(async () => {
      await api.post(`/patient/family/${c.memberId}/confirm`, { code });
      toast(tr('Готово: {0} в вашей семье', firstName(c.name)));
      onChanged();
    });

  const resend = () =>
    act(async () => {
      const r = await api.post<{ demoCode?: string }>(`/patient/family/${c.memberId}/resend`);
      if (r.demoCode) {
        setCode(r.demoCode);
        toast(tr('Код {0} подставлен автоматически.', r.demoCode));
      } else toast(tr('Код отправлен в WhatsApp.'));
    });

  const remove = async () => {
    if (!(await ask(tr('Убрать из семьи?'), tr('{0} больше не будет виден в вашем аккаунте.', c.name), tr('Убрать'), true))) return;
    await act(async () => {
      await api.delete(`/patient/family/${c.memberId}`);
      onChanged();
    });
  };

  return (
    <Card onPress={c.access === 'confirmed' ? onToggle : undefined}>
      <Row gap={12}>
        <Avatar name={c.name} size={52} radius={16} tint={c.relation === 'child' || !c.relation ? [t.c.coralTint, t.c.coralInk] : [t.c.emeraldTint, t.c.emeraldInk]} />
        <View style={{ flex: 1 }}>
          <Txt v="bodyStrong">{c.name}</Txt>
          <Txt v="small">
            {tr(relation)}
            {c.age !== null ? ` · ${years(c.age)}` : ''} · {c.clinicName}
          </Txt>
          <View style={{ marginTop: 6 }}>
            <Badge label={tr(a.label)} tone={a.tone} />
          </View>
        </View>
      </Row>
      {c.kind !== 'added' && (c.access === 'none' || c.access === 'rejected') ? (
        <Button title={tr('Открыть медкарту {0}', firstName(c.name))} variant="tint" size="md" onPress={request} loading={busy} style={{ marginTop: 12 }} />
      ) : null}
      {c.access === 'code' ? (
        <View style={{ marginTop: 12 }}>
          <Txt v="caption">{tr('{0} получил(а) код в WhatsApp. Попросите его и введите здесь: это согласие на доступ.', firstName(c.name))}</Txt>
          <Field value={code} onChangeText={(s) => setCode(s.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" placeholder="000000" style={{ marginTop: 10 }} accessibilityLabel={tr('Код согласия')} />
          <Row gap={8} style={{ marginTop: 10 }}>
            <Button title={tr('Подтвердить')} size="md" onPress={confirm} loading={busy} disabled={code.length < 6} style={{ flex: 1 }} />
            <Button title={tr('Ещё раз')} size="md" variant="ghost" onPress={resend} style={{ flex: 1 }} />
          </Row>
        </View>
      ) : null}
      {c.access === 'pending' && c.kind === 'added' ? (
        <Txt v="caption" style={{ marginTop: 10 }}>
          {tr('Подойдите в регистратуру с документом, который подтверждает родство или доверенность. После этого клиника откроет доступ.')}
        </Txt>
      ) : null}
      {open && c.access === 'confirmed' ? <PersonRecords c={c} /> : null}
      {c.kind === 'added' ? <Button title={tr('Убрать из семьи')} size="sm" variant="ghost" onPress={() => void remove()} style={{ marginTop: 8 }} /> : null}
    </Card>
  );
}

function PersonRecords({ c }: { c: Child }) {
  const { api } = useApp();
  const data = useLoad(async () => {
    const [visits, upcoming] = await Promise.all([
      api.get<Visit[]>(`/patient/children/${c.clinicId}/${c.id}/visits`),
      api.get<Appointment[]>('/patient/appointments', { scope: 'upcoming' }).catch(() => [] as Appointment[]),
    ]);
    return { visits, upcoming: upcoming.filter((a) => a.patient?.id === c.id && a.clinicId === c.clinicId) };
  }, [c.clinicId, c.id]);
  return (
    <Async state={data} skeleton={<Loading compact />} compact>
      {(d) => (
        <View style={{ marginTop: 6 }}>
          {d.upcoming.length ? (
            <>
              <Section title={tr('Записи')} style={{ marginTop: 14 }} />
              <View style={{ gap: 8 }}>
                {d.upcoming.map((a) => (
                  <AppointmentCard key={a.id} a={a} />
                ))}
              </View>
            </>
          ) : null}
          <Section title={tr('Заключения')} style={{ marginTop: 14 }} />
          {d.visits.length ? (
            <View style={{ gap: 8 }}>
              {d.visits.map((v) => (
                <VisitRow key={v.id} v={v} owner={c.name} />
              ))}
            </View>
          ) : (
            <Txt v="caption">{tr('Заключений пока нет')}</Txt>
          )}
        </View>
      )}
    </Async>
  );
}

/** IIN → whose card it is (initials only) → who they are to you → add. */
function AddSheet({ visible, onClose, onAdded }: { visible: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const { api } = useApp();
  const [iin, setIin] = useState('');
  const [relation, setRelation] = useState<Relation | null>(null);
  const [found, setFound] = useState<FamilyLookup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setIin('');
    setRelation(null);
    setFound(null);
    setError(null);
  };

  const lookup = async () => {
    if (iin.length !== 12) return setError(tr('ИИН: 12 цифр.'));
    setBusy(true);
    setError(null);
    try {
      setFound(await api.post<FamilyLookup>('/patient/family/lookup', { iin }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!relation) return setError(tr('Укажите, кем вам приходится этот человек.'));
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ member: { id: number; status: string }; demoCode?: string }>('/patient/family', { iin, relation });
      if (r.demoCode) demoCodes.set(r.member.id, r.demoCode);
      if (r.demoCode) toast(tr('Код согласия {0} подставлен автоматически.', r.demoCode));
      else if (r.member.status === 'code') toast(tr('Код согласия отправлен в WhatsApp. Попросите его у родственника.'));
      else if (r.member.status === 'clinic') toast(tr('Заявка отправлена в клинику.'));
      else toast(tr('Добавлено'));
      reset();
      onClose();
      onAdded();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const consentText = (f: FamilyLookup) =>
    f.consent === 'code'
      ? tr('Мы отправим код на {0}. Человек сообщит его вам, если согласен.', f.phone ?? '')
      : f.consent === 'own_phone'
        ? tr('В карте указан ваш номер, доступ откроется сразу.')
        : f.minor
          ? tr('Ребёнка подтверждает клиника по свидетельству о рождении.')
          : tr('Телефона в карте нет, доступ подтвердит клиника по доверенности.');

  return (
    <Sheet visible={visible} onClose={onClose} title={tr('Добавить члена семьи')}>
      <Field
        label={tr('ИИН')}
        value={iin}
        onChangeText={(s) => {
          setIin(s.replace(/\D/g, '').slice(0, 12));
          setFound(null);
        }}
        keyboardType="number-pad"
        placeholder="000000000000"
      />
      {found ? (
        <Card tone="primary" padding={14} style={{ marginTop: 12 }}>
          <Txt v="bodyStrong" color={t.c.primaryInk}>
            {found.name}
            {found.age !== null ? `, ${years(found.age)}` : ''}
          </Txt>
          <Txt v="small" color={t.c.primaryInk}>
            {found.clinics.join(', ')}
          </Txt>
          <Txt v="caption" color={t.c.primaryInk} style={{ marginTop: 6 }}>
            {consentText(found)}
          </Txt>
        </Card>
      ) : null}
      {found ? (
        <>
          <Txt v="small" style={{ marginTop: 14, marginBottom: 8, marginLeft: 4 }}>
            {tr('Кем приходится')}
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(Object.keys(RELATION_LABEL) as Relation[]).map((r) => (
              <Chip key={r} label={tr(RELATION_LABEL[r])} selected={relation === r} onPress={() => setRelation(r)} />
            ))}
          </View>
        </>
      ) : null}
      {error ? (
        <Txt v="small" color={t.c.red} style={{ marginTop: 12 }}>
          {error}
        </Txt>
      ) : null}
      <Button title={found ? tr('Добавить') : tr('Найти карточку')} onPress={found ? add : lookup} loading={busy} style={{ marginTop: 16 }} />
      {!found ? (
        <Txt v="small" center style={{ marginTop: 10 }}>
          {tr('Покажем только инициалы и клинику, чтобы вы проверили, что ИИН верный.')}
        </Txt>
      ) : null}
    </Sheet>
  );
}
