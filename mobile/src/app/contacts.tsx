import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import type { Branch } from '@/api/types';
import { tr } from '@/i18n';
import { getBranches, getClinics } from '@/lib/catalog';
import { distance, whereAmI, type Point } from '@/lib/geo';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { BranchCard, type BranchItem } from '@/ui/clinic';
import { Async, Chip, Row, Screen, Txt, useToast } from '@/ui/kit';
import { BranchMap, type MapPin } from '@/ui/map';
import { FadeIn } from '@/ui/motion';
import { RouteSheet } from '@/ui/route';


/** Every branch of the patient's clinics on one map: open now or not, how far, a route in the maps app, a call. */
export default function Contacts() {
  const p = useLocalSearchParams<{ clinicId?: string; branchId?: string }>();
  const toast = useToast();
  const { api } = useApp();
  const [me, setMe] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);
  const [selected, setSelected] = useState<string | null>(p.clinicId && p.branchId ? `${p.clinicId}:${p.branchId}` : null);
  const [route, setRoute] = useState<BranchItem | null>(null);

  const data = useLoad(async () => {
    const clinics = await getClinics(api);
    const rows = await Promise.all(clinics.map(async (clinic) => ({ clinic, branches: await getBranches(api, clinic.id).catch(() => [] as Branch[]) })));
    return rows.flatMap(({ clinic, branches }) => branches.map((branch) => ({ clinic, branch, key: `${clinic.id}:${branch.id}` })));
  }, []);

  const items: BranchItem[] = useMemo(() => {
    const list = (data.data ?? []).map((it) => ({
      ...it,
      meters: me && it.branch.lat != null && it.branch.lon != null ? distance(me, { lat: it.branch.lat, lon: it.branch.lon }) : undefined,
    }));
    // The asked-for branch first, then the nearest ones when the location is known.
    return list.sort((a, b) => (a.key === selected ? -1 : b.key === selected ? 1 : (a.meters ?? Infinity) - (b.meters ?? Infinity)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.data, me]);

  const pins: MapPin[] = items
    .filter((it) => it.branch.lat != null && it.branch.lon != null)
    .map((it) => ({ key: it.key, lat: it.branch.lat!, lon: it.branch.lon!, label: `${it.clinic.name}, ${it.branch.name}` }));

  const locate = async () => {
    setLocating(true);
    const point = await whereAmI();
    setLocating(false);
    if (point) setMe(point);
    else toast(tr('Разрешите доступ к геопозиции, чтобы найти ближайший филиал'), { error: true });
  };

  return (
    <Screen title={tr('Адреса и маршруты')} back onRefresh={() => void data.refresh()} refreshing={data.refreshing}>
      <Async state={data}>
        {() => (
          <>
            {pins.length ? (
              <FadeIn>
                <BranchMap pins={pins} me={me} selected={selected} onSelect={setSelected} />
              </FadeIn>
            ) : null}
            <Row gap={8} style={{ marginTop: 12, marginBottom: 6 }}>
              <Chip icon="locate-outline" label={locating ? tr('Ищем вас…') : me ? tr('Ближайшие сверху') : tr('Рядом со мной')} selected={!!me} onPress={locate} />
            </Row>
            <View style={{ gap: 12, marginTop: 6 }}>
              {items.map((it, i) => (
                <FadeIn key={it.key} index={i}>
                  <BranchCard item={it} number={pins.findIndex((p2) => p2.key === it.key) + 1} selected={selected === it.key} onSelect={() => setSelected(it.key)} onRoute={() => setRoute(it)} />
                </FadeIn>
              ))}
            </View>
            <Txt v="small" style={{ marginTop: 16 }}>
              {tr('Карта: © участники OpenStreetMap.')}
            </Txt>
          </>
        )}
      </Async>
      <RouteSheet branch={route?.branch ?? null} clinicName={route?.clinic.name} onClose={() => setRoute(null)} />
    </Screen>
  );
}
