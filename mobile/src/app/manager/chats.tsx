import { tr } from '@/i18n';
import { ChatList } from '@/ui/chatlist';

export default function ConciergeChats() {
  return (
    <ChatList
      title={tr('Консьерж')}
      hint={tr('Вопросы пациентов о записи, документах и оплате. Пациенты видны по имени и номеру карточки, медкарта здесь не открывается.')}
      emptyText={tr('Когда пациент напишет в клинику, чат появится здесь.')}
    />
  );
}
