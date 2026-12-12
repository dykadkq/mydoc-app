/** The list of chats, the same for every role: the clinic's concierge on top, then doctors or patients. */
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { ChatThread } from '@/api/types';
import { tr } from '@/i18n';
import { hhmm, relativeDay, todayYmd, ymd } from '@/lib/format';
import { isUnread, setThreads, useChatVersion } from '@/lib/chats';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Avatar, Card, DemoBadge, Empty, Icon, Row, Screen, Skeleton, Txt } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export function ChatList({ title, hint, emptyText }: { title: string; hint?: string; emptyText: string }) {
  const { api } = useApp();
  useChatVersion();
  const list = useLoad(
    async () => {
      const l = await api.get<ChatThread[]>('/chats');
      setThreads(l);
      return l;
    },
    [],
    { focus: true },
  );
  const outdated = list.error instanceof ApiError && list.error.status === 404;

  return (
    <Screen tabs onRefresh={() => void list.refresh()} refreshing={list.refreshing}>
      <Txt v="title" style={{ marginTop: 8 }}>
        {title}
      </Txt>
      {hint ? (
        <Txt v="caption" style={{ marginTop: 4, marginBottom: 6 }}>
          {hint}
        </Txt>
      ) : null}
      {outdated ? (
        <Empty icon="cloud-upload-outline" title={tr('Чаты скоро заработают')} text={tr('Сервер клиники ещё не обновлён. Как только обновим, переписка появится здесь.')} />
      ) : (
        <Async
          state={list}
          skeleton={
            <View style={{ gap: 10, marginTop: 12 }}>
              <Skeleton height={72} radius={22} />
              <Skeleton height={72} radius={22} />
            </View>
          }
        >
          {(threads) =>
            threads.length ? (
              <Card padding={6} style={{ marginTop: 12 }}>
                {threads.map((th, i) => (
                  <FadeIn key={th.id} index={i} lift={8}>
                    <ThreadRow th={th} first={i === 0} />
                  </FadeIn>
                ))}
              </Card>
            ) : (
              <Empty icon="chatbubbles-outline" title={tr('Пока нет чатов')} text={emptyText} />
            )
          }
        </Async>
      )}
    </Screen>
  );
}

function when(iso: string) {
  const d = ymd(new Date(iso));
  return d === todayYmd() ? hhmm(iso) : relativeDay(d);
}

function ThreadRow({ th, first }: { th: ChatThread; first: boolean }) {
  const router = useRouter();
  const t = useTheme();
  const unread = isUnread(th);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/chat', params: { threadId: th.id } })}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderTopWidth: first ? 0 : 1, borderTopColor: t.c.line, opacity: pressed ? 0.7 : 1 })}
    >
      {th.kind === 'concierge' && !th.photo ? (
        <View style={{ width: 50, height: 50, borderRadius: 17, backgroundColor: t.c.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="headset" size={24} color="#fff" />
        </View>
      ) : (
        <Avatar name={th.title} photo={th.photo} size={50} radius={17} />
      )}
      <View style={{ flex: 1, gap: 1 }}>
        <Row gap={6}>
          <Txt v="bodyStrong" lines={1} style={{ flexShrink: 1 }}>
            {th.title}
          </Txt>
          {th.clinicId === 'samal' || th.clinicId === 'bereke' ? <DemoBadge /> : null}
        </Row>
        <Txt v="small" lines={1}>
          {th.subtitle}
        </Txt>
        <Txt v="caption" lines={1} color={unread ? t.c.graphite : t.c.slate} style={unread ? { fontFamily: t.font(600) } : undefined}>
          {th.last ? `${th.last.mine ? `${tr('Вы')}: ` : ''}${th.last.text}` : th.kind === 'concierge' ? tr('Задайте вопрос клинике') : tr('Напишите первым')}
        </Txt>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        {th.last ? <Txt v="small">{when(th.last.createdAt)}</Txt> : null}
        {unread ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.c.coral }} /> : null}
      </View>
    </Pressable>
  );
}
