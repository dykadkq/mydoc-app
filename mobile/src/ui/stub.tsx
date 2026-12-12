/** The line that says a section runs on a stub: MyDoc's API has no such method yet. */
import { tr } from '@/i18n';
import { Card, Icon, Row, Txt } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

export function StubNote({ text }: { text: string }) {
  const t = useTheme();
  return (
    <Card tone="amber" padding={12} style={{ marginTop: 12 }}>
      <Row gap={10} align="flex-start">
        <Icon name="flask-outline" size={18} color={t.c.amberInk} />
        <Txt v="small" color={t.c.amberInk} style={{ flex: 1 }}>
          {tr(text)}
        </Txt>
      </Row>
    </Card>
  );
}
