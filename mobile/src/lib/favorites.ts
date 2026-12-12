/**
 * Favourite doctors, kept on this phone: the ones a patient goes back to, so the long list need not be scrolled.
 * Keys are clinic:doctor, as a doctor has a different number in every clinic.
 */
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

const KEY = 'mydoc.favorites';
let current = new Set<string>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

void SecureStore.getItemAsync(KEY)
  .then((raw) => {
    if (raw) {
      current = new Set(JSON.parse(raw) as string[]);
      emit();
    }
  })
  .catch(() => {});

export const favKey = (clinicId: string, doctorId: number) => `${clinicId}:${doctorId}`;

export function toggleFavorite(key: string) {
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  current = next;
  emit();
  void SecureStore.setItemAsync(KEY, JSON.stringify([...next])).catch(() => {});
}

export function useFavorites(): Set<string> {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => current,
  );
}
