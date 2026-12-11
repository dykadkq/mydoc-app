/** Distances to branches. The phone's location is asked only when the user taps "Рядом со мной", never in the background. */
import * as Location from 'expo-location';

import { tr } from '@/i18n';

export type Point = { lat: number; lon: number };

/** Great-circle distance in metres. */
export function distance(a: Point, b: Point): number {
  const R = 6371e3;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** "450 м", "3,2 км" */
export function distanceText(m: number): string {
  if (m < 1000) return tr('{0} м', Math.round(m / 10) * 10);
  return tr('{0} км', (m / 1000).toFixed(m < 10_000 ? 1 : 0).replace('.', ','));
}

/** Where the phone is, or null when the user said no or location is off. */
export async function whereAmI(): Promise<Point | null> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
    const pos = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return { lat: pos.coords.latitude, lon: pos.coords.longitude };
  } catch {
    return null;
  }
}
