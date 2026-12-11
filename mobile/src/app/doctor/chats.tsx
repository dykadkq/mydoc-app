import { tr } from '@/i18n';
import { ChatList } from '@/ui/chatlist';

export default function DoctorChats() {
  return (
    <ChatList
      title={tr('Чаты с пациентами')}
      hint={tr('Пишут только ваши пациенты: те, кто был или записан к вам на приём.')}
      emptyText={tr('Когда пациент напишет, чат появится здесь. Начать переписку можно из карточки пациента.')}
    />
  );
}
