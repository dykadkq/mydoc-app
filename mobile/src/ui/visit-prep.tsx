import { tr } from '@/i18n';
import { visitPrep } from '@/lib/prep';
import { Card, Icon, Row, Txt } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

/** Same reminders on the last step of booking and when reopening an upcoming visit. */
export function VisitPrep({ services, child }: { services: string[]; child: boolean }) {
  const t = useTheme();
  const items = visitPrep(services, child);
  return (
    <Card tone="primary" padding={16} style={{ marginTop: 12, gap: 10 }}>
      <Txt v="bodyStrong" color={t.c.primaryInk}>{tr('Как подготовиться')}</Txt>
      {items.map((item) => (
        <FadeIn key={item.text} lift={4}>
          <Row align="flex-start">
            <Icon name={item.icon} size={19} color={t.c.primaryInk} />
            <Txt v="body" style={{ flex: 1 }}>{tr(item.text)}</Txt>
          </Row>
        </FadeIn>
      ))}
    </Card>
  );
}
