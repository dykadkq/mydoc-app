/**
 * «Обследование для семьи». In the patient's Medcard: diagnoses that concern relatives too, and a way to tell the
 * relatives the patient picks. On the relative's Home: the recommendation they got, with booking one tap away.
 * The diagnosis stays with the patient; a relative sees the tests and, only if the patient allows it, a short reason.
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { errorText } from '@/api/client';
import type { ScreeningInvite, ScreeningList, ScreeningRec } from '@/api/types';
import { tr } from '@/i18n';
import { dayMonth } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Button, Card, Chip, Icon, Row, Section, Sheet, Txt, useToast } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

const WHO: Record<ScreeningRec['who'], string> = {
  contacts: 'Всем, кто живёт с вами или часто с вами общается',
  blood: 'Кровным родственникам — родителям, братьям, сёстрам, детям',
  family: 'Членам семьи',
};

function Tests({ tests, color }: { tests: string[]; color: string }) {
  return (
    <View style={{ marginTop: 8, gap: 4 }}>
      {tests.map((x) => (
        <Row key={x} gap={8} align="flex-start">
          <Icon name="checkmark-circle-outline" size={16} color={color} />
          <Txt v="body" color={color} style={{ flex: 1 }}>
            {tr(x)}
          </Txt>
        </Row>
      ))}
    </View>
  );
}

/** Medcard: the patient's own recommendations. Shows nothing when no diagnosis concerns the family. */
export function FamilyScreening() {
  const t = useTheme();
  const { api, tick } = useApp();
  const list = useLoad(() => api.get<ScreeningList>('/patient/screening').catch(() => null), [tick], { focus: true });
  const [open, setOpen] = useState<ScreeningRec | null>(null);
  const data = list.data;
  if (!data?.recommendations.length) return null;
  return (
    <>
      <Section title={tr('Обследование для семьи')} />
      <View style={{ gap: 10 }}>
        {data.recommendations.map((r, i) => (
          <FadeIn key={r.key} index={i}>
            <Card tone="amber" padding={14}>
              <Row gap={10} align="flex-start">
                <Icon name="people-circle-outline" size={24} color={t.c.amberInk} />
                <View style={{ flex: 1 }}>
                  <Txt v="bodyStrong" color={t.c.amberInk}>
                    {tr(r.title)}
                  </Txt>
                  <Txt v="small" color={t.c.amberInk}>
                    {r.clinicName} · {dayMonth(r.date)}
                  </Txt>
                </View>
              </Row>
              <Txt v="caption" color={t.c.amberInk} style={{ marginTop: 8 }}>
                {tr('Кому стоит обследоваться: {0}', tr(WHO[r.who]).toLowerCase())}
              </Txt>
              <Tests tests={r.tests} color={t.c.amberInk} />
              {r.sentTo.length ? (
                <Txt v="small" color={t.c.amberInk} style={{ marginTop: 8 }}>
                  {tr('Уже отправлено: {0}', r.sentTo.map((x) => x.name).join(', '))}
                </Txt>
              ) : null}
              <Button title={tr('Сообщить родственникам')} icon="send-outline" size="md" style={{ marginTop: 12 }} onPress={() => setOpen(r)} />
            </Card>
          </FadeIn>
        ))}
      </View>
      <ShareSheet rec={open} relatives={data.relatives} onClose={() => setOpen(null)} onSent={() => void list.refresh()} />
    </>
  );
}

function ShareSheet({ rec, relatives, onClose, onSent }: { rec: ScreeningRec | null; relatives: ScreeningList['relatives']; onClose: () => void; onSent: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { api } = useApp();
  const [picked, setPicked] = useState<number[]>([]);
  const [withReason, setWithReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setPicked([]);
    setWithReason(false);
    onClose();
  };
  const send = async () => {
    if (!rec || !picked.length) return;
    setBusy(true);
    try {
      const r = await api.post<{ results: { name: string; status: 'sent' | 'already' }[] }>('/patient/screening/share', { key: rec.key, memberIds: picked, withReason });
      const sent = r.results.filter((x) => x.status === 'sent').map((x) => x.name);
      toast(sent.length ? tr('Отправлено: {0}', sent.join(', ')) : tr('Им уже отправляли эту рекомендацию'));
      onSent();
      close();
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={!!rec} onClose={close} title={tr('Сообщить родственникам')}>
      {rec ? (
        <View style={{ gap: 12 }}>
          <Txt v="caption">
            {tr('Родственник получит сообщение в WhatsApp и в приложении: список анализов и кнопку записи. Ваш диагноз увидите только вы.')}
          </Txt>
          {relatives.length ? (
            <>
              <Txt v="small">{tr('Кому отправить')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {relatives.map((r) => (
                  <Chip
                    key={r.id}
                    label={r.name}
                    icon={picked.includes(r.id) ? 'checkmark-circle' : 'person-outline'}
                    selected={picked.includes(r.id)}
                    onPress={() => setPicked(picked.includes(r.id) ? picked.filter((x) => x !== r.id) : [...picked, r.id])}
                  />
                ))}
              </View>
              <Row gap={12}>
                <View style={{ flex: 1 }}>
                  <Txt v="bodyStrong">{tr('Указать причину')}</Txt>
                  <Txt v="small">{tr('Родственник увидит: «{0}». Без диагноза и врача.', tr(rec.reason))}</Txt>
                </View>
                <Switch value={withReason} onValueChange={setWithReason} trackColor={{ true: t.c.primary, false: t.c.line }} thumbColor="#fff" />
              </Row>
              <Button title={tr('Отправить')} icon="send" loading={busy} disabled={!picked.length} onPress={() => void send()} />
            </>
          ) : (
            <>
              <Txt v="body">{tr('Пока некому отправить. Добавьте родственника в «Семья»: он подтвердит согласие кодом из WhatsApp.')}</Txt>
              <Button title={tr('Открыть «Семья»')} icon="people-outline" variant="secondary" onPress={() => { close(); router.push('/children'); }} />
            </>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}

/** Home: recommendations relatives sent to this patient. */
export function ScreeningInvites() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { api, tick } = useApp();
  const invites = useLoad(() => api.get<ScreeningInvite[]>('/patient/screening/invites').catch(() => [] as ScreeningInvite[]), [tick], { focus: true });
  const hide = async (id: number) => {
    try {
      await api.delete(`/patient/screening/invites/${id}`);
      void invites.refresh();
    } catch (e) {
      toast(errorText(e), { error: true });
    }
  };
  if (!invites.data?.length) return null;
  return (
    <View style={{ gap: 10, marginTop: 14 }}>
      {invites.data.map((x, i) => (
        <FadeIn key={x.id} index={i}>
          <Card tone="emerald" padding={14}>
            <Row gap={10} align="flex-start">
              <Icon name="heart-circle-outline" size={24} color={t.c.emeraldInk} />
              <View style={{ flex: 1 }}>
                <Txt v="bodyStrong" color={t.c.emeraldInk}>
                  {tr('{0} советует пройти обследование', x.fromName)}
                </Txt>
                {x.reason ? (
                  <Txt v="small" color={t.c.emeraldInk}>
                    {tr('Причина: {0}', tr(x.reason))}
                  </Txt>
                ) : null}
              </View>
            </Row>
            <Tests tests={x.tests} color={t.c.emeraldInk} />
            <Row gap={8} style={{ marginTop: 12 }}>
              <Button title={tr('Записаться')} icon="calendar-outline" size="md" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/patient/book', params: { q: x.search } })} />
              <Button title={tr('Скрыть')} variant="ghost" size="md" onPress={() => void hide(x.id)} />
            </Row>
          </Card>
        </FadeIn>
      ))}
    </View>
  );
}
