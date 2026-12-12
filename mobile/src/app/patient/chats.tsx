import { tr } from '@/i18n';
import { ChatList } from '@/ui/chatlist';
import { Screen, Txt } from '@/ui/kit';
import { SignInCard, useIsGuest } from '@/ui/signin';

export default function PatientChats() {
  const guest = useIsGuest();
  if (guest) {
    return (
      <Screen tabs>
        <Txt v="title" style={{ marginTop: 8, marginBottom: 14 }}>
          {tr('Чаты')}
        </Txt>
        <SignInCard icon="chatbubbles-outline" title={tr('Чат с клиникой и врачом')} text={tr('Войдите, чтобы написать консьержу клиники или своему врачу.')} />
      </Screen>
    );
  }
  return (
    <ChatList
      title={tr('Чаты')}
      hint={tr('Консьерж поможет с записью, документами и оплатой. Лечащему врачу можно написать после записи к нему.')}
      emptyText={tr('Запишитесь к врачу, и здесь появится чат с ним и с консьержем клиники.')}
    />
  );
}
