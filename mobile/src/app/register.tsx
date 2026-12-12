import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { errorText } from '@/api/client';
import type { SessionDto } from '@/api/types';
import { tr } from '@/i18n';
import { clearCache } from '@/lib/cache';
import { unstash } from '@/lib/stash';
import { useApp } from '@/state/app';
import { BrandMark } from '@/ui/brand';
import { Button, Chip, Empty, Field, Gap, Row, Screen, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

/**
 * After the WhatsApp code proved a number nobody knows: who the person is. The first booking opens the card in the
 * clinic from these answers, so they are the ones a medical card needs: name, date of birth, sex, and the IIN if
 * the person wants the clinic to match the card with others.
 */
export default function Register() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const data = unstash<{ ticket: string; phone: string }>(key);
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, signIn, hasPin, setPinPrompt } = useApp();
  const [fio, setFio] = useState('');
  const [birth, setBirth] = useState('');
  const [sex, setSex] = useState<'female' | 'male' | null>(null);
  const [iin, setIin] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) {
    return (
      <Screen back>
        <Empty icon="time-outline" title={tr('Подтверждение номера устарело')} text={tr('Запросите код в WhatsApp ещё раз.')} />
      </Screen>
    );
  }

  const submit = async () => {
    const m = birth.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (fio.trim().split(/\s+/).length < 2) return setError(tr('Укажите фамилию и имя.'));
    if (!m) return setError(tr('Дата рождения в формате ДД.ММ.ГГГГ.'));
    if (!sex) return setError(tr('Укажите пол.'));
    if (iin && iin.replace(/\D/g, '').length !== 12) return setError(tr('ИИН: 12 цифр, или оставьте поле пустым.'));
    if (!consent) return setError(tr('Нужно согласие с политикой конфиденциальности.'));
    setError(null);
    setBusy(true);
    try {
      const s = await api.post<SessionDto>('/auth/register', {
        ticket: data.ticket,
        fio: fio.trim(),
        birthDate: `${m[3]}-${m[2]}-${m[1]}`,
        sex,
        iin: iin.replace(/\D/g, ''),
        consent: true,
      });
      clearCache();
      await signIn(s);
      toast(tr('Готово, вы зарегистрированы. Карточка в клинике откроется при первой записи.'));
      if (!hasPin) setPinPrompt('setup');
      router.replace('/');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back keyboard>
      <BrandMark size={52} />
      <Txt v="display" style={{ marginTop: 18 }}>
        {tr('Регистрация в приложении')}
      </Txt>
      <Txt v="caption" style={{ marginTop: 6 }}>
        {tr('Номера {0} в приложении ещё нет. Он уже подтверждён кодом, осталось заполнить данные для медицинской карты: клиника заведёт её при первой записи.', data.phone)}
      </Txt>
      <Gap h={20} />
      <Field label={tr('Фамилия, имя, отчество')} value={fio} onChangeText={setFio} autoCapitalize="words" autoComplete="name" textContentType="name" placeholder={tr('Иванова Анна Сергеевна')} />
      <Field
        label={tr('Дата рождения')}
        value={birth}
        onChangeText={(s) => {
          // 15031995 → 15.03.1995 as the person types.
          const d = s.replace(/\D/g, '').slice(0, 8);
          setBirth([d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('.'));
        }}
        keyboardType="number-pad"
        placeholder={tr('дд.мм.гггг')}
        style={{ marginTop: 12 }}
      />
      <Txt v="small" style={{ marginTop: 14, marginBottom: 8, marginLeft: 4 }}>
        {tr('Пол')}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label={tr('Женский')} selected={sex === 'female'} onPress={() => setSex('female')} />
        <Chip label={tr('Мужской')} selected={sex === 'male'} onPress={() => setSex('male')} />
      </View>
      <Field
        label={tr('ИИН, по желанию')}
        value={iin}
        onChangeText={(s) => setIin(s.replace(/\D/g, '').slice(0, 12))}
        keyboardType="number-pad"
        placeholder="000000000000"
        style={{ marginTop: 14 }}
      />
      <Txt v="small" style={{ marginTop: 6, marginLeft: 4 }}>
        {tr('С ИИН клиника найдёт вашу карточку, если вы у неё уже лечились.')}
      </Txt>
      <Row gap={12} style={{ marginTop: 18 }}>
        <Switch value={consent} onValueChange={setConsent} trackColor={{ true: t.c.primary, false: t.c.line }} thumbColor="#fff" accessibilityLabel={tr('Согласие с политикой конфиденциальности')} />
        <Pressable onPress={() => router.push('/privacy')} style={{ flex: 1 }} accessibilityRole="link">
          <Txt v="small">
            {tr('Согласен на обработку персональных данных по')} <Txt v="small" color={t.c.primaryInk}>{tr('политике конфиденциальности')}</Txt>
          </Txt>
        </Pressable>
      </Row>
      {error ? (
        <Txt v="small" color={t.c.red} style={{ marginTop: 14 }}>
          {error}
        </Txt>
      ) : null}
      <Button title={tr('Зарегистрироваться')} onPress={submit} loading={busy} style={{ marginTop: 18 }} />
    </Screen>
  );
}
