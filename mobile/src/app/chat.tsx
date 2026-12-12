import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, errorText } from '@/api/client';
import type { ChatMessage, ChatThread } from '@/api/types';
import { tr } from '@/i18n';
import { hhmm, relativeDay, ymd } from '@/lib/format';
import { markSeen } from '@/lib/chats';
import { useApp } from '@/state/app';
import { Avatar, Empty, ErrorBox, Icon, Loading, Row, TopBar, Txt, useToast } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { MAX_FONT_SCALE, useTheme } from '@/ui/theme';

type Params = { threadId?: string; clinicId?: string; doctorId?: string; patientId?: string; kind?: string };

/** One conversation. New messages are fetched every 3 seconds while the chat is open. */
export default function Chat() {
  const p = useLocalSearchParams<Params>();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { api, session } = useApp();
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const lastId = useRef(0);
  /** Messages up to this id were on screen when the chat opened: only later ones animate in. */
  const firstBatch = useRef<number | null>(null);

  // The thread comes by id from the list, or is found by clinic and doctor (patient) or patient (staff).
  useEffect(() => {
    (async () => {
      try {
        const th = await api.get<ChatThread>('/chats/thread', {
          id: p.threadId,
          clinicId: p.clinicId,
          doctorId: p.doctorId,
          patientId: p.patientId,
          kind: p.kind,
        });
        setThread(th);
      } catch (e) {
        setError(e);
      }
    })();
  }, [api, p.threadId, p.clinicId, p.doctorId, p.patientId, p.kind]);

  const pull = useCallback(async () => {
    if (!thread) return;
    try {
      const fresh = await api.get<ChatMessage[]>(`/chats/${encodeURIComponent(thread.id)}/messages`, { after: lastId.current || undefined });
      if (firstBatch.current === null) firstBatch.current = fresh.length ? fresh[fresh.length - 1].id : 0;
      if (fresh.length) {
        lastId.current = fresh[fresh.length - 1].id;
        setMessages((old) => {
          const seen = new Set(old.map((m) => m.id));
          return [...old, ...fresh.filter((m) => !seen.has(m.id))];
        });
        void markSeen(thread.id, lastId.current);
      }
    } catch (e) {
      if (!lastId.current) setError(e);
    }
  }, [api, thread]);

  useEffect(() => {
    if (!thread) return;
    void pull();
    const id = setInterval(() => {
      if (AppState.currentState === 'active') void pull();
    }, 3000);
    return () => clearInterval(id);
  }, [thread, pull]);

  const send = async () => {
    const body = text.trim();
    if (!body || !thread) return;
    setSending(true);
    try {
      const m = await api.post<ChatMessage>(`/chats/${encodeURIComponent(thread.id)}/messages`, { text: body });
      setText('');
      lastId.current = Math.max(lastId.current, m.id);
      setMessages((old) => (old.some((x) => x.id === m.id) ? old : [...old, m]));
      void markSeen(thread.id, m.id);
    } catch (e) {
      toast(errorText(e), { error: true });
    } finally {
      setSending(false);
    }
  };

  const greeting: ChatMessage | null =
    thread?.kind === 'concierge' && session?.role === 'patient'
      ? {
          id: 0,
          threadId: thread.id,
          author: 'system',
          authorName: tr('Консьерж'),
          text: tr('Здравствуйте! Я консьерж клиники «{0}». Помогу записаться или перенести приём, подскажу по документам, оплате и подготовке к анализам. Напишите, чем помочь.', thread.clinicName),
          createdAt: new Date().toISOString(),
          mine: false,
        }
      : null;
  const all = greeting ? [greeting, ...messages] : messages;

  const outdated = error instanceof ApiError && error.status === 404 && !thread;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top + 4, paddingHorizontal: 20, backgroundColor: t.c.bg }}>
        <TopBar
          title={thread?.title ?? tr('Чат')}
          right={
            thread ? (
              thread.kind === 'concierge' && !thread.photo ? (
                <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: t.c.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="headset" size={20} color="#fff" />
                </View>
              ) : (
                <Avatar name={thread.title} photo={thread.photo} size={40} radius={14} />
              )
            ) : undefined
          }
        />
        {thread ? (
          <Txt v="small" style={{ marginTop: -6, marginBottom: 8, marginLeft: 52 }} lines={1}>
            {thread.subtitle}
          </Txt>
        ) : null}
      </View>

      {outdated ? (
        <Empty icon="cloud-upload-outline" title={tr('Чаты скоро заработают')} text={tr('Сервер клиники ещё не обновлён. Как только обновим, переписка появится здесь.')} />
      ) : error && !thread ? (
        <ErrorBox error={error} />
      ) : !thread ? (
        <Loading />
      ) : (
        <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 8 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardDismissMode="interactive">
          {thread.kind === 'doctor' ? (
            <View style={{ backgroundColor: t.c.amberTint, borderRadius: 14, padding: 10, marginBottom: 6 }}>
              <Txt v="small" color={t.c.amberInk}>
                {tr('Врач отвечает в рабочее время. Если стало хуже, звоните 103.')}
              </Txt>
            </View>
          ) : null}
          {all.map((m, i) => {
            const day = ymd(new Date(m.createdAt));
            const prevDay = i ? ymd(new Date(all[i - 1].createdAt)) : '';
            return (
              <View key={`${m.id}-${i}`}>
                {day !== prevDay && m.id !== 0 ? (
                  <Txt v="small" center style={{ marginVertical: 8 }}>
                    {relativeDay(day)}
                  </Txt>
                ) : null}
                {firstBatch.current !== null && m.id > firstBatch.current ? (
                  <FadeIn lift={10}>
                    <Bubble m={m} />
                  </FadeIn>
                ) : (
                  <Bubble m={m} />
                )}
              </View>
            );
          })}
        </ScrollView>
      )}

      {thread ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 14, paddingTop: 10, paddingBottom: insets.bottom + 10, backgroundColor: t.c.surface, borderTopWidth: 1, borderTopColor: t.c.line }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={tr('Написать сообщение')}
            placeholderTextColor={t.c.mist}
            selectionColor={t.c.primary}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            multiline
            maxLength={2000}
            style={{ flex: 1, maxHeight: 120, minHeight: 44, borderRadius: 22, backgroundColor: t.c.surfaceAlt, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, fontFamily: t.font(500), fontSize: 15.5, color: t.c.graphite }}
          />
          <Pressable
            onPress={send}
            disabled={sending || !text.trim()}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: text.trim() ? t.c.primary : t.c.surfaceAlt, alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.5 : 1 }}
          >
            <Icon name="arrow-up" size={22} color={text.trim() ? '#fff' : t.c.mist} />
          </Pressable>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function Bubble({ m }: { m: ChatMessage }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: m.mine ? 'flex-end' : 'flex-start' }}>
      <View
        style={{
          maxWidth: '82%',
          backgroundColor: m.mine ? t.c.primary : t.c.surface,
          borderRadius: 20,
          borderBottomRightRadius: m.mine ? 6 : 20,
          borderBottomLeftRadius: m.mine ? 20 : 6,
          paddingHorizontal: 14,
          paddingVertical: 10,
        }}
      >
        {!m.mine ? (
          <Txt v="small" color={t.c.primaryInk} style={{ marginBottom: 2 }}>
            {m.authorName}
          </Txt>
        ) : null}
        <Txt v="body" color={m.mine ? '#FFFFFF' : t.c.graphite} selectable>
          {m.text}
        </Txt>
        {m.id !== 0 ? (
          <Row gap={4} style={{ alignSelf: 'flex-end', marginTop: 2 }}>
            <Txt v="small" color={m.mine ? '#FFFFFFB3' : t.c.mist} style={{ fontSize: 11 }}>
              {hhmm(m.createdAt)}
            </Txt>
          </Row>
        ) : null}
      </View>
    </View>
  );
}
