/** Branch cards: open now or not, how far, a route in the maps app, a call. Used on the contacts screen and the home screen. */
import { Linking, View } from 'react-native';

import type { Branch, ClinicRef } from '@/api/types';
import { tr } from '@/i18n';
import { distanceText } from '@/lib/geo';
import { openState } from '@/lib/hours';
import { Badge, Button, Card, DemoBadge, Icon, Row, Txt } from '@/ui/kit';
import { Tap } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export type BranchItem = { clinic: ClinicRef; branch: Branch; key: string; meters?: number };

const dial = (phone: string) => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => {});

export function BranchCard({ item, number, selected, onSelect, onRoute }: { item: BranchItem; number: number; selected: boolean; onSelect: () => void; onRoute: () => void }) {
  const t = useTheme();
  const { clinic, branch: b, meters } = item;
  const status = openState(b.hours);
  const whatsapp = () => b.whatsapp && void Linking.openURL(`https://wa.me/${b.whatsapp.replace(/\D/g, '')}`).catch(() => {});
  return (
    <Tap onPress={onSelect} scaleTo={0.99} style={{ backgroundColor: t.c.surface, borderRadius: 22, padding: 16, borderWidth: 1.6, borderColor: selected ? t.c.primary : 'transparent' }}>
      <Row align="flex-start" gap={12}>
        {number > 0 ? (
          <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: selected ? t.c.coral : t.c.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Txt v="label" color="#fff">
              {number}
            </Txt>
          </View>
        ) : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Row gap={6}>
            <Txt v="bodyStrong" style={{ flexShrink: 1 }}>
              {b.name}
            </Txt>
            {b.demo || clinic.mode === 'demo' ? <DemoBadge /> : null}
          </Row>
          <Txt v="small">{clinic.name}</Txt>
        </View>
        {meters !== undefined ? <Badge label={distanceText(meters)} tone="primary" icon="walk-outline" /> : null}
      </Row>

      <View style={{ marginTop: 12, gap: 6 }}>
        {b.address ? (
          <Row gap={8} align="flex-start">
            <Icon name="location-outline" size={17} color={t.c.slate} />
            <Txt v="body" style={{ flex: 1 }} selectable>
              {b.address}
            </Txt>
          </Row>
        ) : (
          <Txt v="caption">{tr('Адрес филиала уточняйте по телефону клиники: в MyDoc его пока нет.')}</Txt>
        )}
        {b.hours ? (
          <Row gap={8} align="flex-start">
            <Icon name="time-outline" size={17} color={t.c.slate} />
            <View style={{ flex: 1, gap: 4 }}>
              <Txt v="caption">{b.hours}</Txt>
              {status ? <Badge label={status.label} tone={status.open ? 'emerald' : 'muted'} /> : null}
            </View>
          </Row>
        ) : null}
      </View>

      <Row gap={8} style={{ marginTop: 14 }}>
        <Button title={tr('Маршрут')} icon="navigate" size="md" onPress={onRoute} style={{ flex: 1 }} />
        {b.phone ? <Button title={tr('Позвонить')} icon="call-outline" size="md" variant="tint" onPress={() => dial(b.phone!)} style={{ flex: 1 }} /> : null}
        {b.whatsapp ? (
          <Tap onPress={whatsapp} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="WhatsApp" style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: t.c.emeraldTint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="logo-whatsapp" size={21} color={t.c.emeraldInk} />
          </Tap>
        ) : null}
      </Row>
    </Tap>
  );
}

/** The patient's own branch on the home screen: open or closed, a route and a call in one tap. */
export function ClinicCard({ clinic, branch, onRoute, onAll }: { clinic: ClinicRef; branch: Branch; onRoute: () => void; onAll: () => void }) {
  const t = useTheme();
  const status = openState(branch.hours);
  return (
    <Card padding={16}>
      <Row gap={12} align="flex-start">
        <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: t.c.emeraldTint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="business" size={22} color={t.c.emeraldInk} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="bodyStrong">{branch.name}</Txt>
          <Txt v="small">{branch.address ?? clinic.name}</Txt>
          {status ? (
            <View style={{ marginTop: 4 }}>
              <Badge label={status.label} tone={status.open ? 'emerald' : 'muted'} />
            </View>
          ) : null}
        </View>
      </Row>
      <Row gap={8} style={{ marginTop: 14 }}>
        <Button title={tr('Маршрут')} icon="navigate" size="md" variant="tint" onPress={onRoute} style={{ flex: 1 }} />
        {branch.phone ? (
          <Button title={tr('Позвонить')} icon="call-outline" size="md" variant="secondary" onPress={() => dial(branch.phone!)} style={{ flex: 1 }} />
        ) : (
          <Button title={tr('Все адреса')} size="md" variant="secondary" onPress={onAll} style={{ flex: 1 }} />
        )}
      </Row>
    </Card>
  );
}
