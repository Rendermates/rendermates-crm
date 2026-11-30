export const PLAYBOOK_CATEGORIES = ['Pricing', 'Competitors', 'Suppliers', 'General'];
export const PLAYBOOK_COLUMNS = [
  ['item', 'Service / Item'], ['unit', 'Unit'], ['targetRate', 'My Target Rate'],
  ['competitorRate', 'Competitor Rate'], ['notes', 'Notes']
];

export function starterSections(now) {
  const row = (id, item, unit) => ({ id, item, unit, targetRate: '', competitorRate: '', notes: 'Example placeholder — replace with your own information.' });
  return [
    { id: 'starter-pricing', title: 'Target Rates & Services', category: 'Pricing', type: 'table', rows: [
      row('starter-repairs', 'Example: plaster repairs', 'm²'), row('starter-labour', 'Example: labour', 'hr')
    ], notes: '' },
    { id: 'starter-competitors', title: 'Competitor Pricing Intel', category: 'Competitors', type: 'table', rows: [
      row('starter-competitor', 'Example: competitor service', 'm²')
    ], notes: '' },
    { id: 'starter-suppliers', title: 'Suppliers, Materials & Subbies', category: 'Suppliers', type: 'table', rows: [
      row('starter-material', 'Example: material or subcontractor', 'fixed')
    ], notes: '' },
    { id: 'starter-notes', title: 'Quoting Rules & General Notes', category: 'General', type: 'notes', rows: [],
      notes: 'Replace this placeholder with your quoting rules.\n• Record inclusions and exclusions.\n• Add business reminders and follow-up ideas.' }
  ].map(section => ({ ...section, createdAt: now, updatedAt: now }));
}

export function filterPlaybook(sections, category, search) {
  const query = search.trim().toLocaleLowerCase('en-NZ');
  return sections.filter(section => category === 'All' || section.category === category).flatMap(section => {
    const matches = value => String(value ?? '').toLocaleLowerCase('en-NZ').includes(query);
    const sectionMatch = matches(section.title) || matches(section.notes);
    const rows = sectionMatch ? section.rows : section.rows.filter(row => PLAYBOOK_COLUMNS.some(([key]) => matches(row[key])));
    return sectionMatch || rows.length ? [{ ...section, visibleRows: rows }] : [];
  });
}

function sectionVersion(section) {
  return JSON.stringify(section, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value);
}

export function changePlaybook(sections, action, now) {
  if (action.type === 'add') {
    if (sections.length >= 100) throw new Error('The Playbook supports up to 100 sections.');
    return [...sections, { ...action.section, createdAt: now, updatedAt: now }];
  }
  const index = sections.findIndex(section => section.id === action.id);
  if (index < 0) throw new Error('This section was deleted on another device.');
  if (action.type === 'move') {
    const nextIndex = index + action.direction;
    if (nextIndex < 0 || nextIndex >= sections.length) return sections;
    const next = [...sections];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    return next;
  }
  if (sectionVersion(sections[index]) !== sectionVersion(action.expected)) {
    throw new Error('This section changed on another device. Cancel and reopen the editor to use the latest version.');
  }
  if (action.type === 'delete') return sections.filter(section => section.id !== action.id);
  if (action.type !== 'update') throw new Error('Unknown Playbook change.');
  return sections.map(section => section.id === action.id ? { ...section, ...action.patch, updatedAt: now } : section);
}

export function validPlaybookRow(row) {
  return typeof row.item === 'string' && row.item.trim().length > 0 && row.item.length <= 500 &&
    typeof row.unit === 'string' && row.unit.length <= 50 &&
    ['targetRate', 'competitorRate'].every(key => row[key] === '' ||
      (Number.isFinite(Number(row[key])) && Number(row[key]) >= 0 && Number(row[key]) <= 999999999)) &&
    typeof row.notes === 'string' && row.notes.length <= 2000;
}
