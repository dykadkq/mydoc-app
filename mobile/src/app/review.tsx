import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { errorText } from '@/api/client';
import { BAD_TAGS, GOOD_TAGS, TAG_LABELS } from '@/api/types';
import { tr } from '@/i18n';
import { relativeDay, shortFio } from '@/lib/format';
import { useApp } from '@/state/app';
import { Button, Chip, Field, Icon, Row, Screen, Txt, useToast } from '@/ui/kit';
import { SelectionPop } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

/** Stars, a few tags and a comment. The author is kept only as a salted hash on the gateway. */
export default function Review() {
  const p = useLocalSearchParams<{ clinicId: string; id: string; doctorName: string; date: string; rating?: string }>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, bump } = useApp();
  const [rating, setRating] = useState(Number(p.rating) || 0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const pool = rating >= 4 ? GOOD_TAGS : rating ? BAD_TAGS : [];

  const send = async () => {
    setBusy(true);
    try {
      await api.post(`/patient/clinics/${p.clinicId}/appointments/${p.id}/review`, { rating, tags: tags.filter((x) => (pool as readonly string[]).includes(x)), comment: comment.trim() });
      toast(tr('Спасибо, отзыв увидит руководитель клиники, без вашего имени.'));
      bump();
      router.back();
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={tr('Как прошёл приём?')} back keyboard footer={<Button title={tr('Отправить отзыв')} onPress={send} loading={busy} disabled={!rating} />}>
      <Txt v="caption">
        {shortFio(p.doctorName)}, {relativeDay(p.date).toLowerCase()}
      </Txt>
      <Row gap={10} style={{ marginTop: 18, justifyContent: 'center' }}>
        {[1, 2, 3, 4, 5].map((s) => (
          <Pressable key={s} onPress={() => setRating(s)} hitSlop={6}>
            <SelectionPop selected={s <= rating}>
              <Icon name={s <= rating ? 'star' : 'star-outline'} size={44} color={s <= rating ? '#F5B301' : t.c.mist} />
            </SelectionPop>
          </Pressable>
        ))}
      </Row>
      {pool.length ? (
        <>
          <Txt v="small" style={{ marginTop: 22, marginBottom: 8 }}>
            {rating >= 4 ? tr('Что понравилось?') : tr('Что пошло не так?')}
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {pool.map((tag) => (
              <Chip key={tag} label={tr(TAG_LABELS[tag])} selected={tags.includes(tag)} onPress={() => setTags(tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag])} />
            ))}
          </View>
        </>
      ) : null}
      <Field label={tr('Комментарий')} value={comment} onChangeText={setComment} multiline maxLength={500} placeholder={tr('Необязательно')} style={{ marginTop: 20 }} />
      <Txt v="small" style={{ marginTop: 12 }}>
        {tr('Оценку можно поменять в течение 30 дней после приёма.')}
      </Txt>
    </Screen>
  );
}
