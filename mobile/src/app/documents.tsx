import * as Print from 'expo-print';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { View } from 'react-native';

import { errorText } from '@/api/client';
import type { PatientDocument, Visit } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate } from '@/lib/format';
import { stash } from '@/lib/stash';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Card, Empty, Icon, ListRow, Screen, Section, Txt, useToast } from '@/ui/kit';
import { StubNote } from '@/ui/stub';
import { useTheme } from '@/ui/theme';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Documents: the doctors' conclusions (real, from MyDoc) and the papers signed with the clinic (a stub: MyDoc has no
 * document method). With `kind=us` it lists the ultrasound conclusions, where the scans themselves will go.
 */
export default function Documents() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, session } = useApp();
  const us = kind === 'us';
  const data = useLoad(async () => {
    const [visits, docs] = await Promise.all([api.get<Visit[]>('/patient/visits'), us ? Promise.resolve([] as PatientDocument[]) : api.get<PatientDocument[]>('/patient/documents')]);
    return { visits: us ? visits.filter((v) => /узи|ультразвук/i.test([...v.services, ...v.sections.map((s) => s.title)].join(' '))) : visits, docs };
  }, [us]);

  const share = async (d: PatientDocument) => {
    try {
      const html = `<html><body style="font-family:-apple-system,Roboto,sans-serif;padding:32px;color:#1d1b29">
        <p style="color:#6b6880">${esc(d.clinicName)}</p><h2>${esc(d.title)}</h2>
        <p>№ ${esc(d.number)} от ${esc(fullDate(d.date))}</p><p>${esc(session?.name ?? '')}</p><p>${esc(d.text)}</p>
        <p style="color:#a35b00;margin-top:32px">${esc(tr('Заглушка: в API MyDoc пока нет метода документов.'))}</p></body></html>`;
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: d.title });
    } catch (e) {
      toast(errorText(e), { error: true });
    }
  };

  return (
    <Screen title={us ? tr('Снимки УЗИ') : tr('Документы')} back>
      {us ? <StubNote text="Изображения с аппарата УЗИ появятся, когда клиника подключит архив снимков: в API MyDoc такого метода пока нет. Ниже ваши заключения УЗИ." /> : null}
      <Async state={data}>
        {({ visits, docs }) => (
          <>
            <Section title={us ? tr('Заключения УЗИ') : tr('Заключения врачей')} />
            {visits.length ? (
              <Card padding={6}>
                {visits.map((v) => (
                  <ListRow
                    key={`${v.clinicId}${v.id}`}
                    icon={us ? 'pulse-outline' : 'document-text-outline'}
                    title={v.services.length ? v.services.join(', ') : tr('Приём врача')}
                    subtitle={`${fullDate(v.date)} · ${v.clinicName}`}
                    onPress={() => router.push({ pathname: '/visit', params: { key: stash({ v, owner: session?.name }) } })}
                  />
                ))}
              </Card>
            ) : (
              <Empty icon="document-text-outline" title={us ? tr('Заключений УЗИ пока нет') : tr('Заключений пока нет')} />
            )}
            {!us && docs.length > 0 ? (
              <>
                <Section title={tr('Договоры и согласия')} />
                <StubNote text="Заглушка: в API MyDoc пока нет метода документов. Так они будут выглядеть, когда клиника начнёт их отдавать." />
                <View style={{ gap: 10, marginTop: 12 }}>
                  {docs.map((d) => (
                    <Card key={d.id} onPress={() => void share(d)}>
                      <View style={{ flexDirection: 'row', gap: 12 }}>
                        <Icon name={d.kind === 'contract' ? 'reader-outline' : 'shield-checkmark-outline'} size={22} color={t.c.primaryInk} />
                        <View style={{ flex: 1 }}>
                          <Txt v="bodyStrong">{tr(d.title)}</Txt>
                          <Txt v="small">
                            № {d.number} · {fullDate(d.date)} · {d.clinicName}
                          </Txt>
                        </View>
                        <Icon name="share-outline" size={20} color={t.c.mist} />
                      </View>
                    </Card>
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
      </Async>
    </Screen>
  );
}
