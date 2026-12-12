import { createGateway } from './config.ts';
import { HttpError } from './http.ts';
import { DEMO_ACCOUNTS } from './mydoc/fixtures.ts';
import { addDays, hhmmToSec, todayLocal, weekday } from './time.ts';

/**
 * Local only. Use the same booking rules as the app, never the operator's environment or cloud data.
 * The two demo calendars change every midnight. Find a real conflict, or seed one Samal visit
 * where both clinics have room, keeping a second slot available for the audience to choose.
 */
export async function createRehearsal(now: () => number = Date.now) {
  const today = todayLocal(now());
  for (const traffic of ['1', '0']) {
    const instance = createGateway({ DEMO_TRAFFIC: traffic }, { now });
    const { gateway } = instance;
    await instance.ready();
    const aliya = DEMO_ACCOUNTS.find((a) => a.phone === '77000000001')!;
    const login = await gateway.patientLogin(aliya.phone, aliya.password);
    const patient = await gateway.authenticate(login.token);
    for (let n = 1; n <= 7; n++) {
      const date = addDays(today, n);
      if (![1, 3].includes(weekday(date))) continue; // Monday and Wednesday are shared shifts.
      const samal = await gateway.slots('samal', 1, 102, 7, date);
      const bereke = await gateway.slots('bereke', 1, 701, 23, date);
      const preview = async (time: string) => {
        try {
          await gateway.previewBooking(patient, 'bereke', { branchId: 1, doctorId: 23, serviceId: 701, date, time });
          return null;
        } catch (e) {
          if (!(e instanceof HttpError) || e.code !== 'booking_overlap') throw e;
          return e.details as { reason: string; from?: string; alternatives: { date: string; time: string }[] };
        }
      };
      const free: string[] = [];
      for (const time of bereke.times) {
        const hit = await preview(time);
        if (!hit) free.push(time);
        if (hit?.reason === 'patient' && hit.from === time && hit.alternatives[0]?.date === date) {
          return { ...instance, date, time, alternatives: hit.alternatives };
        }
      }
      const time = free.find((t) => samal.times.includes(t) && free.some((u) => Math.abs(hhmmToSec(t) - hhmmToSec(u)) >= 20 * 60));
      if (!time) continue;
      await gateway.book(patient, 'samal', { branchId: 1, doctorId: 7, serviceId: 102, date, time }, null);
      const hit = await preview(time);
      if (hit?.reason === 'patient' && hit.alternatives[0]?.date === date) {
        return { ...instance, date, time, alternatives: hit.alternatives };
      }
    }
  }
  throw new Error('Нет общей смены в двух демо-клиниках.');
}
