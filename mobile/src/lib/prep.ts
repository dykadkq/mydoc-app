/** The catalogue supplies names, not individual fasting or medication instructions. */
const tips = {
  id: { icon: 'id-card-outline', text: 'Возьмите удостоверение личности.' },
  child: { icon: 'people-outline', text: 'Возьмите своё удостоверение и документ ребёнка.' },
  consult: { icon: 'documents-outline', text: 'Подготовьте прошлые заключения и список лекарств, которые принимаете.' },
  results: { icon: 'documents-outline', text: 'Возьмите направление и прошлые результаты, если они есть.' },
  blood: { icon: 'water-outline', text: 'Уточните в лаборатории, нужно ли сдавать кровь натощак. Если да, удобнее выбрать утро.' },
  abdomen: { icon: 'restaurant-outline', text: 'Уточните в клинике, нужно ли прийти на УЗИ натощак и можно ли пить воду.' },
  bladder: { icon: 'water-outline', text: 'Спросите в клинике, нужно ли наполнять мочевой пузырь перед УЗИ.' },
  pregnancy: { icon: 'book-outline', text: 'Возьмите обменную карту, если она есть.' },
  certificate: { icon: 'camera-outline', text: 'Уточните, нужна ли для справки 075/у фотография 3×4.' },
  otherCertificate: { icon: 'document-text-outline', text: 'Уточните в клинике, какие документы нужны для справки.' },
  ecg: { icon: 'pulse-outline', text: 'Возьмите прошлые ЭКГ и список лекарств, которые принимаете.' },
  urine: { icon: 'flask-outline', text: 'Уточните в лаборатории, как собрать и когда доставить образец мочи.' },
  swab: { icon: 'flask-outline', text: 'Заранее спросите в клинике, как подготовиться к взятию мазка.' },
  pediatric: { icon: 'book-outline', text: 'Возьмите прививочный паспорт ребёнка, если он есть.' },
} as const;

type Tip = keyof typeof tips;

const rules: [RegExp, Tip][] = [
  [/(?:узи|ультразвук|ультразвуков).*(?:брюш|обп|печ[её]н|ж[её]лч|поджелуд)/i, 'abdomen'],
  [/(?:узи|ультразвук|ультразвуков).*(?:поч(?:ек|к)|малого таза|мочевого пузыря|омт)/i, 'bladder'],
  [/беремен|пренатальн|акушерск/i, 'pregnancy'],
  [/(^|\D)075(?!\d)/i, 'certificate'],
  [/справк/i, 'otherCertificate'],
  [/экг|электрокардиогра|кардиолог/i, 'ecg'],
  [/(?:^|[^а-яё])(?:оак|хгч|лг)(?![а-яё])|биохим|кров[иь](?![а-яё])|глюкоз|липидограм/i, 'blood'],
  [/(?:^|[^а-яё])оам(?![а-яё])|анализ мочи/i, 'urine'],
  [/маз(?:ок|ка|ки)|цитолог|впч/i, 'swab'],
  [/педиатр/i, 'pediatric'],
];

/** Match each service separately so unrelated names cannot form a new instruction together. */
export function visitPrep(services: string[], child = false) {
  const pediatric = services.some((name) => /педиатр|детск(?:ий|ая|ое|ого|ому)|для детей/i.test(name));
  const selected = new Set<Tip>([child || pediatric ? 'child' : 'id']);
  for (const name of services) {
    for (const [pattern, key] of rules) if (pattern.test(name)) selected.add(key);
  }
  if (selected.has('certificate')) selected.delete('otherCertificate');
  if (selected.size === 1) {
    selected.add(services.some((name) => /при[её]м|осмотр|консультац/i.test(name)) ? 'consult' : 'results');
  }
  return [...selected].map((key) => tips[key]);
}
