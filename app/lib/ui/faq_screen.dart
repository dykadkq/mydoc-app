import 'package:material_ui/material_ui.dart';

import 'theme.dart';
import 'widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Questions patients ask the front desk most, answered in place.
List<(String, String)> get faq => [
  (
    tr('Как записаться к врачу?'),
    tr('На главной нажмите «Записаться» или выберите врача в списке. Выберите услугу, день и время и подтвердите. Запись сразу попадает в журнал клиники, звонить в регистратуру не нужно.'),
  ),
  (
    tr('Как перенести или отменить запись?'),
    tr('Откройте запись во вкладке «Записи» и нажмите «Перенести» или «Отменить запись». В приложении это можно сделать не позднее чем за 2 часа до приёма, позже — по телефону клиники.'),
  ),
  (
    tr('Нужное время занято. Что делать?'),
    tr('Нажмите «Сообщить, если освободится». Если кто-то отменит запись, приложение предложит это окно первым, а клиника напишет в WhatsApp.'),
  ),
  (
    tr('Где заключение врача?'),
    tr('Во вкладке «Медкарта». Его можно отправить PDF-файлом, например другому врачу или себе на почту: кнопка «Отправить или сохранить PDF».'),
  ),
  (
    tr('Как записать ребёнка?'),
    tr('Если в карте ребёнка в клинике указан ваш номер, он появится в профиле в разделе «Дети». Записать его можно сразу, а медкарта откроется после того, как клиника подтвердит, что вы законный представитель.'),
  ),
  (
    tr('Как войти без пароля?'),
    tr('На экране входа выберите «Код в WhatsApp»: клиника пришлёт одноразовый код на ваш номер. Он действует 5 минут.'),
  ),
  (
    tr('Кто видит мои данные?'),
    tr('Ваши записи и заключения видят врачи вашей клиники. Руководитель клиники видит только общие цифры и отзывы, без имён и телефонов. Медицинские данные хранятся в системе клиники MyDoc, приложение их не копирует.'),
  ),
  (
    tr('Как оставить отзыв?'),
    tr('После приёма на главной появится карточка «Как прошёл приём?». Оценку можно поставить и в истории записей, в течение 30 дней после визита.'),
  ),
  (
    tr('Как оплатить приём?'),
    tr('Сейчас оплата проходит в клинике. Стоимость услуг видно при записи и в карточке записи.'),
  ),
  (
    tr('Как добраться до клиники?'),
    tr('В профиле откройте «Контакты и как добраться»: там адрес, часы работы, карта и маршрут в 2ГИС, Яндекс или Google Картах.'),
  ),
];

class FaqScreen extends StatelessWidget {
  const FaqScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('Частые вопросы'))),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
        children: [
          for (final (q, a) in faq) ...[
            Panel(
              padding: EdgeInsets.zero,
              child: Theme(
                // No divider lines around an opened answer.
                data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                child: ExpansionTile(
                  tilePadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
                  childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  shape: const RoundedRectangleBorder(),
                  iconColor: Brand.primaryInk,
                  collapsedIconColor: Brand.slate,
                  title: Text(q, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                  expandedAlignment: Alignment.centerLeft,
                  children: [Text(a, style: T.body.copyWith(color: Brand.slate))],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          const SizedBox(height: 6),
          Text(tr('Не нашли ответ? Позвоните в клинику: телефон есть в разделе «Контакты и как добраться».'), textAlign: TextAlign.center, style: T.caption),
        ],
      ),
    );
  }
}
