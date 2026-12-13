/**
 * Protocol templates. MyDoc API v1.1 does not expose its templates yet, so these mirror
 * the three kinds named in the case: consultation, ultrasound and a certificate.
 * A filled template becomes `details` groups, the same structure /patientseeing returns.
 */

export type FieldType = 'text' | 'multiline' | 'select' | 'number' | 'date' | 'checkbox';

export type TemplateField = {
  id: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  unit?: string;
  hint?: string;
};

export type TemplateGroup = { num: number; name: string; fields: TemplateField[] };

export type ProtocolTemplate = {
  id: string;
  name: string;
  kind: 'consultation' | 'ultrasound' | 'certificate';
  groups: TemplateGroup[];
};

export const TEMPLATES: ProtocolTemplate[] = [
  {
    id: 'consult_general',
    name: 'Консультативный приём',
    kind: 'consultation',
    groups: [
      { num: 1, name: 'Жалобы', fields: [{ id: 'complaints', label: 'Жалобы', type: 'multiline', required: true }] },
      { num: 2, name: 'Анамнез', fields: [{ id: 'anamnesis', label: 'Анамнез заболевания', type: 'multiline' }] },
      {
        num: 3,
        name: 'Объективный статус',
        fields: [
          { id: 'state', label: 'Общее состояние', type: 'select', required: true, options: ['удовлетворительное', 'средней тяжести', 'тяжёлое'] },
          { id: 'temp', label: 'Температура', type: 'number', unit: '°C' },
          { id: 'bp', label: 'АД', type: 'text', hint: '120/80' },
          { id: 'pulse', label: 'Пульс', type: 'number', unit: 'уд/мин' },
          { id: 'objective', label: 'Осмотр', type: 'multiline' },
        ],
      },
      {
        num: 4,
        name: 'Диагноз',
        fields: [
          { id: 'diagnosis', label: 'Диагноз', type: 'text', required: true },
          { id: 'icd', label: 'Код МКБ-10', type: 'text', hint: 'I10' },
        ],
      },
      {
        num: 5,
        name: 'Назначения и рекомендации',
        fields: [
          { id: 'prescriptions', label: 'Назначения', type: 'multiline' },
          { id: 'recommendations', label: 'Рекомендации', type: 'multiline', required: true },
          { id: 'next_visit', label: 'Повторный приём', type: 'date' },
          // The patient then gets «Обследование для семьи» and chooses whom to tell (screening.ts, MANUAL_MARK).
          { id: 'family_screening', label: 'Рекомендовано обследование родственников', type: 'checkbox' },
        ],
      },
    ],
  },
  {
    id: 'us_abdomen',
    name: 'УЗИ органов брюшной полости',
    kind: 'ultrasound',
    groups: [
      {
        num: 1,
        name: 'Печень',
        fields: [
          { id: 'liver_size', label: 'Размер', type: 'select', required: true, options: ['не увеличена', 'увеличена'] },
          { id: 'liver_contour', label: 'Контуры', type: 'select', options: ['ровные', 'неровные'] },
          { id: 'liver_echo', label: 'Эхогенность', type: 'select', options: ['обычная', 'повышена', 'снижена'] },
          { id: 'liver_note', label: 'Описание', type: 'multiline' },
        ],
      },
      {
        num: 2,
        name: 'Желчный пузырь',
        fields: [
          { id: 'gb_shape', label: 'Форма', type: 'select', options: ['обычная', 'деформирован', 'удалён'] },
          { id: 'gb_stones', label: 'Конкременты', type: 'select', options: ['нет', 'есть'] },
        ],
      },
      { num: 3, name: 'Поджелудочная железа', fields: [{ id: 'pancreas', label: 'Состояние', type: 'select', options: ['не изменена', 'диффузные изменения'] }] },
      { num: 4, name: 'Селезёнка', fields: [{ id: 'spleen', label: 'Размер', type: 'select', options: ['не увеличена', 'увеличена'] }] },
      {
        num: 5,
        name: 'Заключение',
        fields: [
          { id: 'conclusion', label: 'Заключение', type: 'multiline', required: true },
          { id: 'us_recommendations', label: 'Рекомендации', type: 'multiline' },
        ],
      },
    ],
  },
  {
    id: 'cert_075',
    name: 'Медицинская справка (форма 075/у)',
    kind: 'certificate',
    groups: [
      {
        num: 1,
        name: 'Сведения',
        fields: [
          { id: 'purpose', label: 'Для предъявления', type: 'select', required: true, options: ['по месту работы', 'по месту учёбы', 'для водительского удостоверения', 'для занятий спортом'] },
          { id: 'valid_until', label: 'Действительна до', type: 'date' },
        ],
      },
      {
        num: 2,
        name: 'Заключение',
        fields: [
          { id: 'fit', label: 'Заключение', type: 'select', required: true, options: ['годен', 'годен с ограничениями', 'не годен'] },
          { id: 'cert_note', label: 'Примечание', type: 'multiline' },
          { id: 'no_contra', label: 'Противопоказаний не выявлено', type: 'checkbox' },
        ],
      },
    ],
  },
];

export function findTemplate(id: string): ProtocolTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

export type ProtocolDetail = { group_num: number; group_name: string; data: string };

/** Validates values against a template and builds detail groups. Throws a list of human-readable errors. */
export function buildDetails(t: ProtocolTemplate, values: Record<string, unknown>): { details: ProtocolDetail[]; errors: string[] } {
  const errors: string[] = [];
  const details: ProtocolDetail[] = [];
  for (const g of t.groups) {
    const lines: string[] = [];
    for (const f of g.fields) {
      const raw = values[f.id];
      const empty = raw === undefined || raw === null || raw === '' || raw === false;
      if (empty) {
        if (f.required) errors.push(`Заполните поле «${f.label}».`);
        continue;
      }
      let text: string;
      switch (f.type) {
        case 'number': {
          const n = Number(String(raw).replace(',', '.'));
          if (!Number.isFinite(n)) {
            errors.push(`«${f.label}» должно быть числом.`);
            continue;
          }
          text = f.unit ? `${n} ${f.unit}` : String(n);
          break;
        }
        case 'date': {
          const s = String(raw);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
            errors.push(`«${f.label}»: дата в формате ГГГГ-ММ-ДД.`);
            continue;
          }
          const [y, m, d] = s.split('-');
          text = `${d}.${m}.${y}`;
          break;
        }
        case 'select': {
          const s = String(raw);
          if (f.options && !f.options.includes(s)) {
            errors.push(`«${f.label}»: выберите значение из списка.`);
            continue;
          }
          text = s;
          break;
        }
        case 'checkbox':
          text = raw === true || raw === 'true' ? 'да' : 'нет';
          break;
        default:
          text = String(raw).trim().slice(0, 4000);
      }
      if (f.type === 'checkbox') lines.push(text === 'да' ? f.label : '');
      else lines.push(g.fields.length === 1 && f.label === g.name ? text : `${f.label}: ${text}`);
    }
    const data = lines.filter(Boolean).join('\n');
    if (data) details.push({ group_num: g.num, group_name: g.name, data });
  }
  return { details, errors };
}
