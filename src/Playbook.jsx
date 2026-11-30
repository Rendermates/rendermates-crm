import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, ChevronDown, Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { doc, onSnapshot, runTransaction } from 'firebase/firestore';
import { db } from './firebase';
import { useCrmAccess } from './crm-access-context';
import { manages } from '../crm-automation/domain';
import { PLAYBOOK_CATEGORIES, PLAYBOOK_COLUMNS, changePlaybook, filterPlaybook, starterSections, validPlaybookRow } from './playbook';
import './CRMWorkspace.css';
import './Playbook.css';

function Dialog({ title, onClose, children, busy }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} className="crm-modal playbook-dialog" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} aria-labelledby="playbook-dialog-title">
    <div className="crm-section-heading"><h2 id="playbook-dialog-title">{title}</h2>
      <button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={17} /></button>
    </div>{children}
  </dialog>;
}

function Section({ section, visibleRows, expanded, onToggle, onMove, first, last, busy, onEdit, onDelete, onRow, onDeleteRow, onSave }) {
  const [editing, setEditing] = useState(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  return <article className="playbook-card">
    <div className="playbook-section-header">
      <button type="button" className="playbook-disclosure" aria-expanded={expanded} aria-controls={`section-${section.id}`} onClick={onToggle}>
        <ChevronDown size={18} style={{ transform: expanded ? undefined : 'rotate(-90deg)' }} />
        <span><strong>{section.title}</strong><span className="playbook-meta">
          <span className={`playbook-badge category-${section.category.toLowerCase()}`}>{section.category}</span>
          <span>{section.type === 'table' ? 'Table' : 'Notes'}</span>
          <span>Last updated <time dateTime={section.updatedAt}>{new Date(section.updatedAt).toLocaleDateString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', year: 'numeric' })}</time></span>
        </span></span>
      </button>
      <div className="playbook-icon-actions">
        <button type="button" aria-label={`Move ${section.title} up`} title="Move up" disabled={busy || first} onClick={() => onMove(-1)}><ArrowUp size={16} /></button>
        <button type="button" aria-label={`Move ${section.title} down`} title="Move down" disabled={busy || last} onClick={() => onMove(1)}><ArrowDown size={16} /></button>
        <button type="button" aria-label={`Edit title of ${section.title}`} title="Edit title and category" disabled={busy} onClick={onEdit}><Edit2 size={16} /></button>
        <button type="button" className="danger" aria-label={`Delete section ${section.title}`} title="Delete section" disabled={busy} onClick={onDelete}><Trash2 size={16} /></button>
      </div>
    </div>
    <div id={`section-${section.id}`} hidden={!expanded} className="playbook-section-content">
      {section.type === 'table' ? <>
        <div className="playbook-table-scroll" role="region" aria-label={`${section.title} pricing table`} tabIndex={0}>
          <table><thead><tr>{PLAYBOOK_COLUMNS.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}<th scope="col">Actions</th></tr></thead>
            <tbody>{visibleRows.map(row => <tr key={row.id}>
              {PLAYBOOK_COLUMNS.map(([key]) => <td key={key} className={key === 'notes' ? 'playbook-row-notes' : undefined}>
                {key === 'targetRate' || key === 'competitorRate' ? (row[key] === '' ? '—' : Number(row[key]).toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })) : row[key] || '—'}
              </td>)}
              <td><div className="playbook-row-actions"><button type="button" disabled={busy} onClick={() => onRow(row)} aria-label={`Edit row ${row.item}`}>Edit</button>
                <button type="button" className="danger" disabled={busy} onClick={() => onDeleteRow(row)} aria-label={`Delete row ${row.item}`}>Delete</button></div></td>
            </tr>)}
            {!visibleRows.length && <tr><td colSpan={6} className="playbook-empty">No rows to show. Add a row or adjust your search.</td></tr>}</tbody>
          </table>
        </div>
        <button type="button" className="playbook-add-row" disabled={busy} onClick={() => onRow(null)}><Plus size={16} /> Add Row</button>
      </> : editing ? <form onSubmit={async event => {
        event.preventDefault(); setError('');
        try { await onSave(editing, { notes }); setEditing(null); } catch (err) { setError(err.message); }
      }}>
        <label className="crm-field"><span>Notes content</span><textarea autoFocus rows={8} maxLength={20000} value={notes} disabled={busy} onChange={e => setNotes(e.target.value)} /></label>
        {error && <p role="alert" className="crm-error">{error}</p>}
        <div className="crm-actions"><button type="button" disabled={busy} onClick={() => { setEditing(null); setError(''); }}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save notes'}</button></div>
      </form> : <>
        <div className="playbook-notes">{section.notes || 'No notes yet. Click Edit to add your notes.'}</div>
        <button type="button" disabled={busy} onClick={() => { setEditing(section); setNotes(section.notes); setError(''); }} aria-label={`Edit notes in ${section.title}`}><Edit2 size={14} /> Edit</button>
      </>}
    </div>
  </article>;
}

export default function Playbook() {
  const access = useCrmAccess();
  const allowed = manages(access.role);
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [open, setOpen] = useState({});
  const [searchClosed, setSearchClosed] = useState({});
  const [editor, setEditor] = useState(null);
  const [confirmation, setConfirmation] = useState(null);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    let stop = () => {};
    const ref = doc(db, 'crmPlaybook', 'main');
    (async () => {
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) {
          const now = new Date().toISOString();
          transaction.set(ref, { sections: starterSections(now), updatedAt: now });
        }
      });
      if (!active) return;
      stop = onSnapshot(ref, snapshot => {
        if (!active) return;
        if (!snapshot.exists()) { setLoadError('The Playbook was removed. Reload to initialize it again.'); setLoading(false); return; }
        setSections(snapshot.data().sections);
        setLoading(false); setLoadError('');
      }, () => { if (active) { setLoading(false); setLoadError('Could not load the Playbook. Check your connection and that the Playbook database rules have been deployed.'); } });
    })().catch(() => {
      if (active) { setLoading(false); setLoadError('Could not load the Playbook. Check your connection and that the Playbook database rules have been deployed.'); }
    });
    return () => { active = false; stop(); };
  }, [allowed, attempt]);

  async function mutate(action) {
    setBusy(true); setError(''); setNotice('');
    try {
      await runTransaction(db, async transaction => {
        const ref = doc(db, 'crmPlaybook', 'main');
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) throw new Error('The Playbook no longer exists. Reload before saving.');
        const now = new Date().toISOString();
        transaction.update(ref, { sections: changePlaybook(snapshot.data().sections, action, now), updatedAt: now });
      });
      setNotice('Playbook saved.');
    } finally { setBusy(false); }
  }
  const saveSection = (original, patch) => mutate({ type: 'update', id: original.id, expected: original, patch });
  const perform = action => mutate(action).catch(err => setError(err.message));
  const visible = filterPlaybook(sections, category, search);
  const expanded = id => search.trim() ? !searchClosed[id] : Boolean(open[id]);
  const allExpanded = visible.length > 0 && visible.every(section => expanded(section.id));
  const closeEditor = () => { setEditor(null); setError(''); };
  const input = (key, value) => setEditor(previous => ({ ...previous, values: { ...previous.values, [key]: value } }));

  if (!allowed) return null;
  return <section className="playbook" aria-label="Playbook">
    <div className="playbook-heading"><div><h2><BookOpen size={23} /> Playbook</h2><p>Your shared pricing strategy, market intelligence and business notes. Admins and managers only.</p></div></div>
    {loading ? <p role="status">Loading Playbook…</p> : loadError ? <div role="alert" className="crm-error">{loadError} <button type="button" onClick={() => { setLoading(true); setLoadError(''); setAttempt(value => value + 1); }}>Retry</button></div> : <>
      <div className="playbook-controls">
        <label className="playbook-search"><Search size={18} /><input aria-label="Search Playbook" placeholder="Search titles, notes and table rows…" value={search} onChange={e => { setSearch(e.target.value); setSearchClosed({}); }} /></label>
        <button type="button" onClick={() => {
          if (search.trim()) setSearchClosed(Object.fromEntries(visible.map(section => [section.id, allExpanded])));
          else setOpen(previous => ({ ...previous, ...Object.fromEntries(visible.map(section => [section.id, !allExpanded])) }));
        }}>{allExpanded ? 'Collapse All' : 'Expand All'}</button>
        <button type="button" className="primary" disabled={busy} onClick={() => {
          setError(''); setEditor({ kind: 'section', original: null, values: { title: '', category: 'Pricing', type: 'table' } });
        }}><Plus size={16} /> Add Section</button>
      </div>
      <div className="playbook-filters" aria-label="Playbook categories">{['All', ...PLAYBOOK_CATEGORIES].map(value => <button type="button" key={value} aria-pressed={category === value} onClick={() => { setCategory(value); setSearchClosed({}); }}>{value}</button>)}</div>
      <div className="playbook-status" role="status">{busy ? 'Saving…' : notice}</div>
      {error && !editor && !confirmation && <p role="alert" className="crm-error">{error}</p>}
      {!visible.length && <div className="playbook-card playbook-empty">{sections.length ? 'No matching sections. Try another search or category.' : 'No sections yet. Add a section to start your Playbook.'}</div>}
      {visible.map(section => {
        const original = sections.find(item => item.id === section.id);
        const index = sections.indexOf(original);
        return <Section key={section.id} section={original} visibleRows={section.visibleRows} expanded={expanded(section.id)}
          onToggle={() => search.trim() ? setSearchClosed(previous => ({ ...previous, [section.id]: !previous[section.id] })) : setOpen(previous => ({ ...previous, [section.id]: !previous[section.id] }))}
          first={index === 0} last={index === sections.length - 1} busy={busy}
          onMove={direction => perform({ type: 'move', id: section.id, direction })}
          onEdit={() => { setError(''); setEditor({ kind: 'section', original, values: { title: original.title, category: original.category, type: original.type } }); }}
          onDelete={() => { setError(''); setConfirmation({ title: `Delete “${section.title}”?`, text: 'This permanently deletes the section and all its rows or notes.', action: { type: 'delete', id: section.id, expected: original } }); }}
          onRow={row => { setError(''); setEditor({ kind: 'row', original, rowId: row?.id, values: row || { item: '', unit: '', targetRate: '', competitorRate: '', notes: '' } }); }}
          onDeleteRow={row => { setError(''); setConfirmation({ title: `Delete “${row.item}”?`, text: 'This permanently deletes this row.', action: { type: 'update', id: section.id, expected: original, patch: { rows: original.rows.filter(item => item.id !== row.id) } } }); }}
          onSave={saveSection} />;
      })}
    </>}
    {editor && <Dialog title={editor.kind === 'row' ? editor.rowId ? 'Edit row' : 'Add row' : editor.original ? 'Edit section' : 'Add section'} onClose={closeEditor} busy={busy}>
      <form onSubmit={async event => {
        event.preventDefault(); setError('');
        try {
          const values = editor.values;
          if (editor.kind === 'section') {
            if (!values.title.trim()) throw new Error('Enter a section title.');
            if (editor.original) await saveSection(editor.original, { title: values.title.trim(), category: values.category });
            else {
              const id = crypto.randomUUID();
              await mutate({ type: 'add', section: { id, title: values.title.trim(), category: values.category, type: values.type, rows: [], notes: '' } });
              setCategory('All'); setSearch(''); setOpen(previous => ({ ...previous, [id]: true }));
            }
          } else {
            if (!validPlaybookRow(values)) throw new Error('Enter an item and valid non-negative rates, or leave rates blank.');
            const row = { ...values, id: editor.rowId || crypto.randomUUID(), item: values.item.trim(),
              targetRate: values.targetRate === '' ? '' : Number(values.targetRate), competitorRate: values.competitorRate === '' ? '' : Number(values.competitorRate) };
            const rows = editor.rowId ? editor.original.rows.map(old => old.id === editor.rowId ? row : old) : [...editor.original.rows, row];
            await saveSection(editor.original, { rows });
          }
          closeEditor();
        } catch (err) { setError(err.message); }
      }}>
        <fieldset disabled={busy}>
          {editor.kind === 'section' ? <>
            <label className="crm-field"><span>Section Title</span><input autoFocus required maxLength={200} value={editor.values.title} onChange={e => input('title', e.target.value)} /></label>
            <label className="crm-field"><span>Category</span><select value={editor.values.category} onChange={e => input('category', e.target.value)}>{PLAYBOOK_CATEGORIES.map(value => <option key={value}>{value}</option>)}</select></label>
            {!editor.original && <label className="crm-field"><span>Section Type</span><select value={editor.values.type} onChange={e => input('type', e.target.value)}><option value="table">Pricing Table</option><option value="notes">Freeform Notes</option></select></label>}
          </> : PLAYBOOK_COLUMNS.map(([key, label], index) => <label className="crm-field" key={key}><span>{label}{key.includes('Rate') ? ' (NZD)' : ''}</span>
            {key === 'notes' ? <textarea rows={3} maxLength={2000} value={editor.values[key]} onChange={e => input(key, e.target.value)} /> :
              <input autoFocus={index === 0} required={key === 'item'} type={key.includes('Rate') ? 'number' : 'text'} min={key.includes('Rate') ? '0' : undefined} max={key.includes('Rate') ? '999999999' : undefined} step={key.includes('Rate') ? '0.01' : undefined}
                maxLength={key === 'unit' ? 50 : 500} placeholder={key === 'unit' ? 'e.g. m², hr, day, fixed' : undefined} value={editor.values[key]} onChange={e => input(key, e.target.value)} />}
          </label>)}
          {error && <p role="alert" className="crm-error">{error}</p>}
          <div className="crm-actions"><button type="button" onClick={closeEditor}>Cancel</button><button type="submit" className="primary">{busy ? 'Saving…' : 'Save'}</button></div>
        </fieldset>
      </form>
    </Dialog>}
    {confirmation && <Dialog title={confirmation.title} busy={busy} onClose={() => { setConfirmation(null); setError(''); }}>
      <p>{confirmation.text}</p>
      {error && <p role="alert" className="crm-error">{error}</p>}
      <div className="crm-actions"><button type="button" disabled={busy} onClick={() => { setConfirmation(null); setError(''); }}>Cancel</button>
        <button type="button" className="danger" disabled={busy} onClick={async () => {
          try { await mutate(confirmation.action); setConfirmation(null); } catch (err) { setError(err.message); }
        }}>{busy ? 'Deleting…' : 'Delete'}</button></div>
    </Dialog>}
  </section>;
}
