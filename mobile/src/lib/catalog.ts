/** Clinics, branches, services, doctors and free times, with the short cache in front of the gateway. */
import type { Api } from '@/api/client';
import type { Branch, ClinicRef, Doctor, Service, Slots } from '@/api/types';
import { cached } from '@/lib/cache';

export type Place = { clinic: ClinicRef; branch: Branch };

export const getClinics = (api: Api) => cached('clinics', 60_000, () => api.get<ClinicRef[]>('/patient/clinics'));

export const getBranches = (api: Api, clinicId: string) => cached(`branches:${clinicId}`, 300_000, () => api.get<Branch[]>(`/clinics/${clinicId}/branches`));

export const getServices = (api: Api, p: { clinicId: string; branchId: number; doctorId?: number }) =>
  cached(`services:${p.clinicId}:${p.branchId}:${p.doctorId ?? ''}`, 120_000, () =>
    api.get<Service[]>(`/clinics/${p.clinicId}/branches/${p.branchId}/services`, { doctorId: p.doctorId }),
  );

export const getDoctors = (api: Api, p: { clinicId: string; branchId: number; serviceId?: number }) =>
  cached(`doctors:${p.clinicId}:${p.branchId}:${p.serviceId ?? ''}`, 120_000, () =>
    api.get<Doctor[]>(`/clinics/${p.clinicId}/branches/${p.branchId}/doctors`, { serviceId: p.serviceId }),
  );

export const getSlots = (api: Api, p: { clinicId: string; branchId: number; serviceId: number; doctorId: number; date?: string }) =>
  cached(`slots:${p.clinicId}:${p.branchId}:${p.serviceId}:${p.doctorId}:${p.date ?? 'near'}`, 30_000, () =>
    api.get<Slots>(`/clinics/${p.clinicId}/branches/${p.branchId}/slots`, { serviceId: p.serviceId, doctorId: p.doctorId, date: p.date }),
  );

/** The service shown on a doctor's card when no filter is set: a consultation if there is one, else the first. */
export function mainService(list: Service[]): Service | undefined {
  return list.find((s) => /консульт|при[её]м|осмотр/i.test(s.name)) ?? list[0];
}

/** The first clinic where the patient has a card, and its first branch. */
export async function defaultPlace(api: Api): Promise<Place> {
  const clinics = await getClinics(api);
  const clinic = clinics.find((c) => c.hasCard) ?? clinics[0];
  if (!clinic) throw new Error('no clinics');
  const branches = await getBranches(api, clinic.id);
  if (!branches.length) throw new Error('no branches');
  return { clinic, branch: branches[0] };
}
