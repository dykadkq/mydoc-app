/** Clinic and branch chips at the top of the owner's screens. */
import { useEffect } from 'react';
import { ScrollView } from 'react-native';

import type { ManagerClinic } from '@/api/types';
import { tr } from '@/i18n';
import { setManagerPlace, useManagerPlace } from '@/lib/managerClinic';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Chip } from '@/ui/kit';

export function useManagerClinics() {
  const { api } = useApp();
  const list = useLoad(() => api.get<ManagerClinic[]>('/manager/clinics'), []);
  const place = useManagerPlace();
  useEffect(() => {
    // The choice outlives a sign-out: another owner's clinic is not in this list, so start from the first one.
    if (list.data?.length && !list.data.some((c) => c.id === place.clinicId)) setManagerPlace(list.data[0].id, null);
  }, [list.data, place.clinicId]);
  const clinic = list.data?.find((c) => c.id === place.clinicId) ?? null;
  return { list, clinic, branchId: place.branchId };
}

export function ManagerBar({ clinics, clinic, branchId, branches = true }: { clinics: ManagerClinic[]; clinic: ManagerClinic | null; branchId: number | null; branches?: boolean }) {
  return (
    <>
      {clinics.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          {clinics.map((c) => (
            <Chip key={c.id} label={c.name} selected={c.id === clinic?.id} onPress={() => setManagerPlace(c.id, null)} />
          ))}
        </ScrollView>
      ) : null}
      {branches && clinic && clinic.branches.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 10 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          <Chip label={tr('Все филиалы')} icon="business-outline" selected={branchId === null} onPress={() => setManagerPlace(clinic.id, null)} />
          {clinic.branches.map((b) => (
            <Chip key={b.id} label={b.name} selected={b.id === branchId} onPress={() => setManagerPlace(clinic.id, b.id)} />
          ))}
        </ScrollView>
      ) : null}
    </>
  );
}
