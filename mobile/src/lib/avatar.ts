/**
 * The user's own photo, kept on this phone only: never sent to the gateway or to a clinic.
 * Picked from the gallery or the camera, cropped square, shrunk to 320 px and saved in the app's files.
 * Each account on the phone has its own (a doctor who is also a patient may keep two).
 */
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import type { SessionDto } from '@/api/types';

const KEY = 'mydoc.avatars';
/** Account key → file name in the app's documents folder. */
let files: Record<string, string> = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

void SecureStore.getItemAsync(KEY)
  .then((raw) => {
    if (raw) {
      files = JSON.parse(raw) as Record<string, string>;
      emit();
    }
  })
  .catch(() => {});

/** Guests have no photo: there is nobody to show. */
export const avatarKey = (s: Pick<SessionDto, 'role' | 'name'> | null | undefined): string | null =>
  s && s.role !== 'guest' ? `${s.role}:${s.name}` : null;

const save = (next: Record<string, string>) => {
  files = next;
  emit();
  void SecureStore.setItemAsync(KEY, JSON.stringify(next)).catch(() => {});
};

const fileOf = (name: string) => new File(Paths.document, name);

export class AvatarDenied extends Error {}

/** Opens the gallery or the camera; false when the person changed their mind. */
export async function pickAvatar(key: string, from: 'library' | 'camera'): Promise<boolean> {
  if (from === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new AvatarDenied('camera');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (r.canceled || !r.assets[0]) return false;

  const image = await ImageManipulator.manipulate(r.assets[0].uri).resize({ width: 320 }).renderAsync();
  const shrunk = await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  // A new name each time: the image cache would otherwise keep showing the old photo under the same address.
  const name = `avatar-${Date.now()}.jpg`;
  await new File(shrunk.uri).copy(fileOf(name));
  const old = files[key];
  save({ ...files, [key]: name });
  if (old) removeFile(old);
  return true;
}

export function removeAvatar(key: string) {
  const old = files[key];
  if (!old) return;
  const { [key]: _gone, ...rest } = files;
  save(rest);
  removeFile(old);
}

function removeFile(name: string) {
  try {
    const f = fileOf(name);
    if (f.exists) f.delete();
  } catch {
    // A missing file is already what we wanted.
  }
}

/** The photo's address for <Avatar photo>, or null. */
export function useAvatar(key: string | null): string | null {
  const map = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => files,
  );
  const name = key ? map[key] : undefined;
  return name ? fileOf(name).uri : null;
}
