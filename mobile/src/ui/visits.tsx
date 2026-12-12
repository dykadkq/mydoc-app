/** Conclusions of doctors: a list item, and the PDF copy a patient can send or keep. */
import { useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { View } from 'react-native';

import type { Visit } from '@/api/types';
import { tr } from '@/i18n';
import { fullDate, relativeDay, shortFio } from '@/lib/format';
import { stash } from '@/lib/stash';
import { Badge, Card, Icon, Row, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

export function VisitRow({ v, owner }: { v: Visit; owner?: string }) {
  const router = useRouter();
  const t = useTheme();
  const summary = v.sections.find((s) => /заключ|диагноз/i.test(s.title))?.text ?? v.sections[0]?.text ?? '';
  return (
    <Card onPress={() => router.push({ pathname: '/visit', params: { key: stash({ v, owner }) } })} padding={14}>
      <Row gap={12} align="flex-start">
        <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: t.c.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="document-text-outline" size={22} color={t.c.primaryInk} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="bodyStrong" lines={1}>
            {v.services.length ? v.services.join(', ') : tr('Приём врача')}
          </Txt>
          <Txt v="small" lines={1}>
            {relativeDay(v.date)} · {shortFio(v.doctorName)} · {v.branchName}
          </Txt>
          {v.inApp ? (
            <View style={{ flexDirection: 'row', marginTop: 4 }}>
              <Badge label={tr('Хранится в приложении')} tone="muted" />
            </View>
          ) : null}
          {summary ? (
            <Txt v="caption" lines={2} style={{ marginTop: 4 }}>
              {summary}
            </Txt>
          ) : null}
        </View>
        <Icon name="chevron-forward" size={18} color={t.c.mist} />
      </Row>
    </Card>
  );
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>');

/** The electronic copy of a conclusion: clinic header, visit data, every section, and a note on what it is. */
export async function shareVisitPdf(v: Visit, owner?: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"/>
<style>
  body { font-family: -apple-system, Roboto, Helvetica, Arial, sans-serif; color: #1E1C2D; margin: 32px; font-size: 13px; }
  .head { display: flex; justify-content: space-between; border-bottom: 3px solid #6B5FD3; padding-bottom: 12px; }
  .clinic { font-size: 20px; font-weight: 800; }
  .muted { color: #5F5C75; }
  h1 { font-size: 18px; margin: 22px 0 6px; }
  table { border-collapse: collapse; margin: 10px 0 8px; }
  td { padding: 3px 18px 3px 0; vertical-align: top; }
  h2 { font-size: 14px; color: #5144C0; margin: 18px 0 4px; }
  p { margin: 0; line-height: 1.5; }
  .note { margin-top: 28px; padding: 10px 12px; background: #EEECFC; border-radius: 8px; color: #4E42B8; font-size: 11px; }
</style></head><body>
  <div class="head"><div><div class="clinic">${esc(v.clinicName)}</div><div class="muted">${esc(v.branchName)}</div></div>
  <div class="muted" style="text-align:right">MyDoc<br/>${esc(fullDate(v.date))}</div></div>
  <h1>${esc(tr('Заключение врача'))}</h1>
  <table>
    ${owner ? `<tr><td class="muted">${esc(tr('Пациент'))}</td><td>${esc(owner)}</td></tr>` : ''}
    <tr><td class="muted">${esc(tr('Дата приёма'))}</td><td>${esc(fullDate(v.date))}</td></tr>
    <tr><td class="muted">${esc(tr('Врач'))}</td><td>${esc(v.doctorName)}</td></tr>
    ${v.services.length ? `<tr><td class="muted">${esc(tr('Услуги'))}</td><td>${esc(v.services.join(', '))}</td></tr>` : ''}
  </table>
  ${v.sections.map((s) => `<h2>${esc(s.title)}</h2><p>${esc(s.text)}</p>`).join('')}
  <div class="note">${esc(tr('Электронная копия заключения из МИС MyDoc. Оригинал с подписью и печатью выдаёт клиника.'))}${
    v.demo ? `<br/>${esc(tr('Демо-клиника: все данные вымышленные.'))}` : ''
  }</div>
</body></html>`;
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: tr('Заключение врача') });
  }
}
