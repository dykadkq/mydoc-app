import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';

import type { Visit } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate, shortFio } from '@/lib/format';
import { prescriptionText } from '@/lib/records';
import { stash } from '@/lib/stash';
import { Badge, Card, Divider, Empty, Icon, Row, Txt } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

/** A dated record of the doctor's words, not a list of currently active medicines. */
export function Prescriptions({ visits, owner }: { visits: Visit[]; owner?: string }) {
  const t = useTheme();
  const router = useRouter();
  const plans = useMemo(() => visits.map((v) => ({ v, text: prescriptionText(v) })).filter((p) => p.text), [visits]);
  if (!plans.length) {
    return <Empty icon="clipboard-outline" title={tr('Назначений пока нет')} text={tr('Здесь появятся назначения и рекомендации из заключений врача.')} />;
  }

  return (
    <View style={{ gap: 12 }}>
      {plans.map(({ v, text }, i) => (
        <FadeIn key={`${v.clinicId}:${v.id}`} index={i} lift={6}>
          <Card onPress={() => router.push({ pathname: '/visit', params: { key: stash({ v, owner }) } })}>
            <Row>
              <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: t.c.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="clipboard-outline" size={21} color={t.c.primaryInk} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Txt v="bodyStrong">{fullDate(v.date)}</Txt>
                <Txt v="caption">{[shortFio(v.doctorName), v.clinicName].filter(Boolean).join(' · ')}</Txt>
              </View>
            </Row>
            <Divider />
            <Txt v="body">{text}</Txt>
            {v.inApp && <View style={{ marginTop: 10 }}><Badge label={tr('Хранится в приложении')} tone="muted" /></View>}
            <Row style={{ marginTop: 14 }}>
              <Txt v="label" color={t.c.primaryInk} style={{ flex: 1 }}>{tr('Открыть заключение')}</Txt>
              <Icon name="chevron-forward" size={16} color={t.c.primaryInk} />
            </Row>
          </Card>
        </FadeIn>
      ))}
    </View>
  );
}
