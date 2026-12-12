/** "Маршрут": the maps apps people in Kazakhstan use, plus copying or sharing the address. */
import * as Clipboard from 'expo-clipboard';
import { Linking, Platform, Share } from 'react-native';

import type { Branch } from '@/api/types';
import { tr } from '@/i18n';
import { ListRow, Sheet, Txt, useToast, type IconName } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

export function routeLinks(b: Branch): { label: string; hint: string; icon: IconName; url: string }[] {
  const point = b.lat != null && b.lon != null;
  // Without an address or a point a map search would look for the branch's internal name: nothing to offer.
  if (!point && !b.address) return [];
  const q = encodeURIComponent(b.address ?? b.name);
  const list = point
    ? [
        { label: tr('2ГИС'), hint: tr('Пешком, на машине или общественном транспорте'), icon: 'bus-outline' as IconName, url: `https://2gis.kz/directions/points/%7C${b.lon}%2C${b.lat}` },
        { label: tr('Яндекс Карты'), hint: tr('Маршрут от вашего места'), icon: 'car-outline' as IconName, url: `https://yandex.kz/maps/?rtext=~${b.lat}%2C${b.lon}&rtt=auto` },
        { label: 'Google Maps', hint: tr('Маршрут от вашего места'), icon: 'navigate-outline' as IconName, url: `https://www.google.com/maps/dir/?api=1&destination=${b.lat}%2C${b.lon}` },
      ]
    : [
        { label: tr('2ГИС'), hint: tr('Найти по адресу'), icon: 'bus-outline' as IconName, url: `https://2gis.kz/search/${q}` },
        { label: tr('Яндекс Карты'), hint: tr('Найти по адресу'), icon: 'car-outline' as IconName, url: `https://yandex.kz/maps/?text=${q}` },
        { label: 'Google Maps', hint: tr('Найти по адресу'), icon: 'navigate-outline' as IconName, url: `https://www.google.com/maps/search/?api=1&query=${q}` },
      ];
  if (Platform.OS === 'ios') {
    list.push({ label: tr('Apple Карты'), hint: tr('Встроенные карты iPhone'), icon: 'map-outline', url: point ? `https://maps.apple.com/?daddr=${b.lat},${b.lon}` : `https://maps.apple.com/?q=${q}` });
  }
  return list;
}

export function RouteSheet({ branch, clinicName, onClose }: { branch: Branch | null; clinicName?: string; onClose: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const b = branch;
  const open = (url: string) => {
    onClose();
    void Linking.openURL(url).catch(() => toast(tr('Не удалось открыть карты'), { error: true }));
  };
  const address = b ? [clinicName, b.name, b.address].filter(Boolean).join(', ') : '';
  return (
    <Sheet visible={!!b} onClose={onClose} title={tr('Маршрут')}>
      {b
        ? routeLinks(b).map((r) => <ListRow key={r.label} icon={r.icon} title={r.label} subtitle={r.hint} onPress={() => open(r.url)} />)
        : null}
      {b && !b.address && b.lat == null ? <Txt v="body">{tr('Адрес этого филиала клиника ещё не указала. Уточните его по телефону клиники.')}</Txt> : null}
      {b?.address ? (
        <>
          <ListRow
            icon="copy-outline"
            title={tr('Скопировать адрес')}
            subtitle={b.address}
            tint={[t.c.surfaceAlt, t.c.slate]}
            onPress={async () => {
              await Clipboard.setStringAsync(address);
              onClose();
              toast(tr('Адрес скопирован'));
            }}
          />
          <ListRow
            icon="share-outline"
            title={tr('Поделиться адресом')}
            tint={[t.c.surfaceAlt, t.c.slate]}
            onPress={() => {
              onClose();
              void Share.share({ message: address });
            }}
          />
        </>
      ) : null}
    </Sheet>
  );
}
