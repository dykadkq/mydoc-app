/** Which clinic and branch the catalogue shows, and the sheet to change them. */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import type { Branch, ClinicRef } from '@/api/types';
import { tr } from '@/i18n';
import { getBranches, getClinics, type Place } from '@/lib/catalog';
import { useApp } from '@/state/app';
import { DemoBadge, Icon, Loading, Row, Sheet, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

export function PlaceButton({ place, onPress }: { place: Place | null; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: t.c.surface, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 11, opacity: pressed ? 0.8 : 1 })}
    >
      <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: t.c.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="business-outline" size={19} color={t.c.primaryInk} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt v="bodyStrong" lines={1}>
          {place?.clinic.name ?? tr('Загружаем клиники…')}
        </Txt>
        <Txt v="small" lines={1}>
          {place?.branch.address ? `${place.branch.name} · ${place.branch.address}` : (place?.branch.name ?? ' ')}
        </Txt>
      </View>
      {place?.clinic.mode === 'demo' ? <DemoBadge /> : null}
      <Icon name="chevron-down" size={18} color={t.c.slate} />
    </Pressable>
  );
}

export function PlaceSheet({ visible, onClose, current, onPick }: { visible: boolean; onClose: () => void; current: Place | null; onPick: (p: Place) => void }) {
  const t = useTheme();
  const { api } = useApp();
  const [data, setData] = useState<{ clinic: ClinicRef; branches: Branch[] }[] | null>(null);

  useEffect(() => {
    if (!visible || data) return;
    (async () => {
      const clinics = await getClinics(api);
      const rows = await Promise.all(clinics.map(async (clinic) => ({ clinic, branches: await getBranches(api, clinic.id).catch(() => [] as Branch[]) })));
      setData(rows);
    })().catch(() => setData([]));
  }, [visible, data, api]);

  return (
    <Sheet visible={visible} onClose={onClose} title={tr('Клиника и филиал')}>
      {!data ? (
        <Loading compact />
      ) : (
        data.map(({ clinic, branches }) => (
          <View key={clinic.id} style={{ marginBottom: 10 }}>
            <Row gap={8} style={{ marginTop: 6, marginBottom: 4 }}>
              <Txt v="bodyStrong" style={{ flexShrink: 1 }}>
                {clinic.name}
              </Txt>
              {clinic.mode === 'demo' ? <DemoBadge /> : null}
            </Row>
            {!clinic.hasCard ? (
              <Txt v="small" style={{ marginBottom: 4 }}>
                {tr('Первая запись: карточка создастся по ИИН')}
              </Txt>
            ) : null}
            {branches.map((b) => {
              const on = current?.clinic.id === clinic.id && current.branch.id === b.id;
              return (
                <Pressable
                  key={b.id}
                  onPress={() => {
                    onPick({ clinic, branch: b });
                    onClose();
                  }}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, opacity: pressed ? 0.7 : 1 })}
                >
                  <Icon name="location-outline" size={20} color={t.c.primaryInk} />
                  <View style={{ flex: 1 }}>
                    <Txt v="body">{b.name}</Txt>
                    {b.address ? <Txt v="small">{b.address}</Txt> : null}
                  </View>
                  {on ? <Icon name="checkmark-circle" size={22} color={t.c.primary} /> : null}
                </Pressable>
              );
            })}
          </View>
        ))
      )}
    </Sheet>
  );
}
