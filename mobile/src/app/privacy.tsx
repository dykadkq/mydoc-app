import { View } from 'react-native';

import { getLang } from '@/i18n';
import { policyFor } from '@/lib/privacy';
import { Card, Screen, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

/** The privacy policy, readable before signing in too: the first screen and the sign-in screen link here. */
export default function Privacy() {
  const t = useTheme();
  const p = policyFor(getLang());
  return (
    <Screen title={p.short} back>
      <Txt v="heading">{p.title}</Txt>
      <Txt v="caption" style={{ marginTop: 2 }}>
        {p.updated}
      </Txt>
      <View style={{ gap: 12, marginTop: 14 }}>
        {p.sections.map((s) => (
          <Card key={s.title}>
            <Txt v="bodyStrong">{s.title}</Txt>
            {s.bullets?.map((b) => (
              <View key={b} style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: t.c.primary, marginTop: 9 }} />
                <Txt v="body" style={{ flex: 1 }}>
                  {b}
                </Txt>
              </View>
            ))}
            {s.paras.map((x) => (
              <Txt key={x} v="body" style={{ marginTop: 8 }}>
                {x}
              </Txt>
            ))}
          </Card>
        ))}
      </View>
    </Screen>
  );
}
