import test from 'node:test';
import assert from 'node:assert/strict';
import { starterSections, changePlaybook, filterPlaybook, validPlaybookRow } from '../src/playbook.js';

const now = '2026-11-30T00:00:00Z';
const later = '2026-11-30T01:00:00Z';

test('starter sections have unique editable IDs, correct categories, types and blank example rates', () => {
  const sections = starterSections(now);
  assert.deepEqual(sections.map(s => s.category), ['Pricing', 'Competitors', 'Suppliers', 'General']);
  assert.deepEqual(sections.map(s => s.rows.length), [2, 1, 1, 0]);
  assert.deepEqual(sections.map(s => s.type), ['table', 'table', 'table', 'notes']);
  assert.equal(new Set(sections.flatMap(s => [s.id, ...s.rows.map(row => row.id)])).size, 8);
  assert.ok(sections.every(s => s.createdAt === now && s.updatedAt === now));
  assert.ok(sections.flatMap(s => s.rows).every(row => row.targetRate === '' && row.competitorRate === '' && validPlaybookRow(row)));
});

test('live search finds titles, notes, units and row content and filters nonmatching rows', () => {
  const sections = starterSections(now);
  assert.equal(filterPlaybook(sections, 'All', '').length, 4);
  assert.equal(filterPlaybook(sections, 'Pricing', '').length, 1);
  assert.equal(filterPlaybook(sections, 'All', '  LABOUR ').at(0).visibleRows.length, 1);
  assert.equal(filterPlaybook(sections, 'All', 'hr').at(0).visibleRows[0].unit, 'hr');
  assert.equal(filterPlaybook(sections, 'All', 'inclusions').at(0).type, 'notes');
  assert.equal(filterPlaybook(sections, 'Pricing', 'competitor').length, 0);
  assert.equal(filterPlaybook(sections, 'All', 'Target Rates').at(0).visibleRows.length, 2);
  const priced = [{ ...sections[0], rows: [{ ...sections[0].rows[0], targetRate: 123.45, competitorRate: 150 }] }];
  assert.equal(filterPlaybook(priced, 'All', '123.45').length, 1);
  assert.equal(filterPlaybook(priced, 'All', '150').length, 1);
  assert.equal(filterPlaybook([{ ...priced[0], rows: [{ ...priced[0].rows[0], targetRate: 0 }] }], 'All', '0').length, 1);
  assert.equal(filterPlaybook(sections, 'All', 'no-match').length, 0);
});

test('add, edit, reorder and delete preserve unrelated sections and timestamps', () => {
  const original = starterSections(now);
  const added = changePlaybook(original, { type: 'add', section: { id: 'new', title: 'New', category: 'General', type: 'notes', rows: [], notes: '' } }, later);
  assert.equal(added.length, 5);
  assert.equal(added[4].createdAt, later);
  const edited = changePlaybook(added, { type: 'update', id: 'starter-notes', expected: added[3], patch: { notes: 'Line 1\n• Line 2' } }, later);
  assert.equal(edited[3].notes, 'Line 1\n• Line 2');
  assert.equal(edited[3].updatedAt, later);
  assert.deepEqual(edited[0], original[0]);
  const moved = changePlaybook(edited, { type: 'move', id: 'new', direction: -1 }, later);
  assert.equal(moved[3].id, 'new');
  assert.deepEqual(moved[3], added[4]);
  assert.deepEqual(changePlaybook(original, { type: 'move', id: original[0].id, direction: -1 }, later), original);
  const deleted = changePlaybook(moved, { type: 'delete', id: 'new', expected: moved[3] }, later);
  assert.equal(deleted.length, 4);
  assert.equal(original[3].notes.includes('placeholder'), true);
});

test('stale section updates or deletions cannot overwrite changes on another device', () => {
  const sections = starterSections(now);
  const current = changePlaybook(sections, { type: 'update', id: sections[0].id, expected: sections[0], patch: { title: 'Changed remotely' } }, later);
  for (const type of ['update', 'delete']) {
    assert.throws(() => changePlaybook(current, { type, id: sections[0].id, expected: sections[0], patch: { notes: 'Stale' } }, later), /another device/);
  }
  assert.throws(() => changePlaybook([], { type: 'delete', id: sections[0].id, expected: sections[0] }, later), /deleted/);
});

test('database map field order does not cause false conflicts on edits or deletion', () => {
  const original = starterSections(now)[0];
  const reorder = value => Array.isArray(value) ? value.map(reorder) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().reverse().map(key => [key, reorder(value[key])])) : value;
  const stored = reorder(original);
  assert.notEqual(JSON.stringify(stored), JSON.stringify(original));
  assert.deepEqual(stored, original);
  const edited = changePlaybook([stored], { type: 'update', id: original.id, expected: original, patch: { title: 'Andy. Dunedin' } }, later);
  assert.equal(edited[0].title, 'Andy. Dunedin');
  assert.deepEqual(edited[0].rows, original.rows);
  assert.deepEqual(changePlaybook([stored], { type: 'delete', id: original.id, expected: original }, later), []);
  for (const changed of [
    { ...stored, notes: 'Remote notes' },
    { ...stored, rows: stored.rows.map((row, index) => index ? row : { ...row, targetRate: 90 }) },
    { ...stored, rows: [...stored.rows].reverse() }
  ]) {
    assert.throws(() => changePlaybook([changed], { type: 'update', id: original.id, expected: original, patch: { title: 'Stale' } }, later), /another device/);
  }
});

test('rows accept blank or zero rates and reject invalid or negative numbers', () => {
  const row = starterSections(now)[0].rows[0];
  assert.ok(validPlaybookRow({ ...row, targetRate: '0', competitorRate: '123.45' }));
  for (const value of ['-1', 'invalid', Infinity, '1e100']) assert.equal(validPlaybookRow({ ...row, targetRate: value }), false);
  assert.equal(validPlaybookRow({ ...row, item: '  ' }), false);
});

test('deleting every section keeps an empty Playbook, rather than restoring starters', () => {
  let sections = starterSections(now);
  for (const section of [...sections]) sections = changePlaybook(sections, { type: 'delete', id: section.id, expected: section }, later);
  assert.deepEqual(sections, []);
  assert.deepEqual(changePlaybook([], { type: 'add', section: { id: 'own', title: 'Own', category: 'General', type: 'notes', notes: '', rows: [] } }, later).map(s => s.id), ['own']);
});
