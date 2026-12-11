/** The clinic a clinic owner is looking at, shared by the "Пульс", "Неделя" and "Ещё" tabs. */
import { useSyncExternalStore } from 'react';

let current: { clinicId: string | null; branchId: number | null } = { clinicId: null, branchId: null };
const subs = new Set<() => void>();

export function setManagerPlace(clinicId: string | null, branchId: number | null) {
  current = { clinicId, branchId };
  subs.forEach((f) => f());
}

export function useManagerPlace() {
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
