import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { Visit } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate } from '@/lib/format';
import { unstash } from '@/lib/stash';
import { Badge, Button, Card, DemoBadge, Empty, Row, Screen, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';
import { shareVisitPdf } from '@/ui/visits';

export default function VisitScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const t = useTheme();
  const toast = useToast();
  const data = unstash<{ v: Visit; owner?: string }>(key);
  const [busy, setBusy] = useState(false);

  if (!data) {
    return (
      <Screen back title={tr('Заключение врача')}>
        <Empty icon="document-text-outline" title={tr('Откройте заключение из медкарты')} />
      </Screen>
    );
  }
  const { v, owner } = data;

  const share = async () => {
    setBusy(true);
    try {
      await shareVisitPdf(v, owner);
    } catch {
      toast(tr('Не получилось подготовить PDF. Попробуйте ещё раз.'), { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title={tr('Заключение врача')} footer={<Button title={tr('Отправить или сохранить PDF')} icon="share-outline" onPress={share} loading={busy} />}>
      <Card tone="primary">
        <Row>
          <Txt v="small" color={t.c.primaryInk} style={{ flex: 1 }}>
            {fullDate(v.date)}
          </Txt>
          {v.demo ? <DemoBadge /> : null}
          {v.inApp ? <Badge label={tr('Хранится в приложении')} tone="muted" /> : null}
        </Row>
        <Txt v="heading" color={t.c.primaryInk} style={{ marginTop: 4 }}>
          {v.services.length ? v.services.join(', ') : tr('Приём врача')}
        </Txt>
        <Txt v="caption" color={t.c.primaryInk} style={{ marginTop: 6 }}>
          {v.doctorName}
        </Txt>
        <Txt v="caption" color={t.c.primaryInk}>
          {v.clinicName}, {v.branchName}
        </Txt>
      </Card>
      {v.inApp ? (
        <Txt v="caption" style={{ marginTop: 10 }}>
          {tr('Протокол хранится в приложении: MyDoc пока не принимает протоколы через API. Когда примет, протокол переедет туда.')}
        </Txt>
      ) : null}
      <View style={{ gap: 10, marginTop: 12 }}>
        {v.sections.map((s, i) => (
          <Card key={`${i}${s.title}`}>
            <Txt v="small" color={t.c.primaryInk} style={{ textTransform: 'uppercase', letterSpacing: 0.4 }}>
              {s.title}
            </Txt>
            <Txt v="body" style={{ marginTop: 6 }} selectable>
              {s.text}
            </Txt>
          </Card>
        ))}
      </View>
      <Txt v="small" style={{ marginTop: 14 }}>
        {tr('Электронная копия заключения из МИС MyDoc. Оригинал с подписью и печатью выдаёт клиника.')}
      </Txt>
    </Screen>
  );
}
