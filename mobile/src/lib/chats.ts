/**
 * Chat threads for the badge on the "Чаты" tab. The list is polled every 20 s while the app is open;
 * what the user has already read is kept on the phone (last seen message per thread).
 */
import * as SecureStore from 'expo-secure-store';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { ChatThread } from '@/api/types';
import { useApp } from '@/state/app';

const KEY = 'mydoc.chatseen';
let seen: Record<string, number> = {};
let seenLoaded = false;
let threads: ChatThread[] = [];
const subs = new Set<() => void>();

const emit = () => subs.forEach((f) => f());

export function subscribeChats(f: () => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

async function loadSeen() {
  if (seenLoaded) return;
  seenLoaded = true;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (raw) seen = JSON.parse(raw) as Record<string, number>;
  } catch {
    seen = {};
  }
}

export function setThreads(list: ChatThread[]) {
  threads = list;
  emit();
}

export function isUnread(th: ChatThread): boolean {
  return !!th.last && !th.last.mine && th.last.id > (seen[th.id] ?? 0);
}

export async function markSeen(threadId: string, lastId: number) {
  await loadSeen();
  if ((seen[threadId] ?? 0) >= lastId) return;
  seen = { ...seen, [threadId]: lastId };
  emit();
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(seen));
  } catch {
    // Not critical: the badge may show again after a restart.
  }
}

const unreadCount = () => threads.filter(isUnread).length;

/** Threads with new messages from the other side. A gateway without chats answers 404: the badge stays empty. */
export function useUnread(): number {
  const { api, session } = useApp();
  const count = useSyncExternalStore(subscribeChats, unreadCount);
  useEffect(() => {
    if (!session) return;
    let alive = true;
    const poll = async () => {
      await loadSeen();
      try {
        const list = await api.get<ChatThread[]>('/chats');
        if (alive) setThreads(list);
      } catch {
        // Offline or an older gateway: keep the last known list.
      }
    };
    void poll();
    const id = setInterval(() => {
      if (AppState.currentState === 'active') void poll();
    }, 20_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [api, session]);
  return count;
}

/** Re-renders when threads or read marks change. */
export function useChatVersion(): number {
  return useSyncExternalStore(subscribeChats, () => threads.length + Object.keys(seen).length * 1000 + threads.reduce((a, t) => a + (t.last?.id ?? 0), 0));
}
