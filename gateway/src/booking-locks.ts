import { sha256Hex } from './crypto.ts';
import { HttpError } from './http.ts';
import type { Postgrest } from './supabase.ts';

/** Serialize checks and writes for the same patient or practitioner, including requests to different clinics. */
export class BookingLocks {
  private pending = new Map<string, Promise<void>>();
  private db?: Postgrest;

  constructor(db?: Postgrest) {
    this.db = db;
  }

  async run<T>(keys: string[], write: () => Promise<T>): Promise<T> {
    const waiting = keys.map((key) => this.pending.get(key));
    let release!: () => void;
    const done = new Promise<void>((resolve) => { release = resolve; });
    for (const key of keys) this.pending.set(key, done);
    try {
      await Promise.all(waiting);
      return this.db ? await this.shared(this.db, keys, write) : await write();
    } finally {
      for (const key of keys) if (this.pending.get(key) === done) this.pending.delete(key);
      release();
    }
  }

  private async shared<T>(db: Postgrest, keys: string[], write: () => Promise<T>) {
    const owner = crypto.randomUUID();
    const hashes = await Promise.all(keys.map((key) => sha256Hex(key)));
    // A single multi-row INSERT either claims every key or none. A crashed isolate leaves a short lease.
    try {
      await db.call('DELETE', '/booking_locks?expires_at=lt.now', undefined, 'return=minimal');
      const result = await db.request('POST', '/booking_locks', hashes.sort().map((key) => ({ key, owner })), 'return=minimal');
      if (result.status === 409) throw new HttpError(409, 'Запись уже оформляется. Попробуйте ещё раз.', 'booking_busy');
      if (result.status >= 300) throw new Error('Booking lock request failed');
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(503, 'Не удалось проверить расписание. Попробуйте ещё раз.', 'booking_unavailable');
    }
    try {
      return await write();
    } finally {
      // Never report a successful visit as failed merely because releasing its lease failed.
      await db.call('DELETE', `/booking_locks?owner=eq.${owner}`, undefined, 'return=minimal')
        .catch(() => console.error('Could not release booking locks'));
    }
  }
}
