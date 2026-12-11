import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { errorText } from '@/api/client';
import type { NewsItem } from '@/api/types';
import { tr } from '@/i18n';
import { relativeDay } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { ask, Async, Badge, Button, Card, Empty, Field, IconButton, Row, Screen, Section, Txt, useToast } from '@/ui/kit';

/** The owner posts a short note for the clinic's patients: plain text, no patient data. */
export default function News() {
  const { clinicId } = useLocalSearchParams<{ clinicId: string }>();
  const toast = useToast();
  const { api } = useApp();
  const list = useLoad(() => api.get<NewsItem[]>(`/manager/clinics/${clinicId}/news`), [clinicId]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const publish = async () => {
    if (!title.trim() || !body.trim()) return toast(tr('Заполните заголовок и текст'), { error: true });
    setBusy(true);
    try {
      await api.post(`/manager/clinics/${clinicId}/news`, { title: title.trim(), body: body.trim() });
      setTitle('');
      setBody('');
      toast(tr('Новость опубликована'));
      await list.reload();
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (n: NewsItem) => {
    if (!(await ask(tr('Удалить новость?'), n.title, tr('Удалить'), true))) return;
    try {
      await api.delete(`/manager/clinics/${clinicId}/news/${n.id}`);
      await list.reload();
    } catch (e) {
      toast(errorText(e), { error: true });
    }
  };

  return (
    <Screen title={tr('Новости клиники')} back keyboard>
      <Card>
        <Field label={tr('Заголовок')} value={title} onChangeText={setTitle} maxLength={120} placeholder={tr('Например: 31 декабря работаем до 15:00')} />
        <Field label={tr('Текст')} value={body} onChangeText={setBody} multiline maxLength={1000} style={{ marginTop: 12 }} />
        <Button title={tr('Опубликовать')} onPress={publish} loading={busy} size="md" style={{ marginTop: 14 }} />
      </Card>
      <Section title={tr('Опубликовано')} />
      <Async state={list}>
        {(items) =>
          items.length ? (
            <View style={{ gap: 10 }}>
              {items.map((n) => (
                <Card key={n.id} padding={14}>
                  <Row align="flex-start">
                    <View style={{ flex: 1 }}>
                      <Txt v="small">{relativeDay(n.date.slice(0, 10))}</Txt>
                      <Txt v="bodyStrong">{n.title}</Txt>
                      <Txt v="caption" style={{ marginTop: 4 }}>
                        {n.body}
                      </Txt>
                    </View>
                    {n.demo ? <Badge label={tr('демо')} tone="amber" /> : <IconButton icon="trash-outline" size={36} onPress={() => remove(n)} label={tr('Удалить')} />}
                  </Row>
                </Card>
              ))}
            </View>
          ) : (
            <Empty icon="newspaper-outline" title={tr('Новостей пока нет')} />
          )
        }
      </Async>
    </Screen>
  );
}
