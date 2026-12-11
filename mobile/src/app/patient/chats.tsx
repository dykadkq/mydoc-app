import { tr } from '@/i18n';
import { ChatList } from '@/ui/chatlist';

export default function PatientChats() {
  return (
    <ChatList
      title={tr('Чаты')}
      hint={tr('Консьерж поможет с записью, документами и оплатой. Лечащему врачу можно написать после записи к нему.')}
      emptyText={tr('Запишитесь к врачу, и здесь появится чат с ним и с консьержем клиники.')}
    />
  );
}
