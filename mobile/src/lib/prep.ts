/**
 * «Как подготовиться»: a short reminder before a visit, picked by words in the service names.
 * General advice only, the clinic's own rules win; the sheet says so. Strings go through tr() for Kazakh.
 */
import { tr } from '@/i18n';

type Rule = { match: RegExp; tips: string[] };

const RULES: Rule[] = [
  {
    match: /узи.*(брюш|печен|желч|поджелуд)|брюшн/i,
    tips: ['Натощак: не ешьте 6–8 часов до исследования, воду пить можно.', 'Накануне откажитесь от газированных напитков, бобовых и капусты.'],
  },
  { match: /узи.*почек|почк/i, tips: ['За 40 минут до исследования выпейте 0,5–1 л воды.'] },
  { match: /малого таза|мочевого пузыря/i, tips: ['Мочевой пузырь должен быть наполнен: за час выпейте около литра воды и не ходите в туалет.'] },
  { match: /скрининг|беремен/i, tips: ['Возьмите обменную карту и результаты прошлых исследований.'] },
  { match: /075|справк/i, tips: ['Возьмите удостоверение личности.', 'Для справки 075/у нужна фотография 3×4.'] },
  {
    match: /экг|кардио/i,
    tips: ['За 2 часа до приёма не пейте кофе и не курите.', 'Придите на 10 минут раньше, чтобы отдохнуть перед замером давления и ЭКГ.', 'Возьмите прошлые ЭКГ и список лекарств, которые принимаете.'],
  },
  { match: /оак|кров|хгч|(^|\s)лг(\s|$)|биохим/i, tips: ['Кровь сдают натощак: 8–12 часов без еды, воду пить можно.', 'Накануне без жирной еды, алкоголя и тяжёлых тренировок.'] },
  { match: /оам|анализ мочи/i, tips: ['Нужна утренняя порция мочи в стерильном контейнере из аптеки.'] },
  { match: /мазок|цитолог|впч/i, tips: ['За 2 дня до мазка не используйте вагинальные средства и не проводите спринцевание.'] },
  { match: /педиатр|детск/i, tips: ['Возьмите свидетельство о рождении ребёнка и прививочный паспорт.'] },
];

/** Tips for these services, without repeats; empty when nothing special is needed. */
export function visitPrep(serviceNames: string[]): string[] {
  const text = serviceNames.join(' · ');
  const out: string[] = [];
  for (const r of RULES) if (r.match.test(text)) for (const tip of r.tips) if (!out.includes(tip)) out.push(tip);
  return out.map((tip) => tr(tip));
}
