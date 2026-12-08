/*
 * Connect + note's saved notes (1.16.0), Kano's kano_li_templates.js: names
 * trimmed, the same name in any case is one note (the first kept), sorted by
 * name. apply() is Kano's kanoLiApplyTemplateOperation without the storage:
 * the worker runs it as one read-modify-write at a time (connect/worker.js),
 * so a panel's old copy never wipes a note saved in another window.
 */
(() => {
  const clean = name => String(name || '').replace(/\s+/g, ' ').trim();

  function normalize(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const t of raw) {
      const name = clean(t && t.name).slice(0, 60);
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({name, text: String((t && t.text) || '').slice(0, 20000), updatedAt: String((t && t.updatedAt) || '')});
    }
    return out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }

  function upsert(list, name, text) {
    const n = clean(name).slice(0, 60);
    const all = normalize(list);
    if (!n) return all;
    const now = new Date().toISOString();
    const i = all.findIndex(t => t.name.toLowerCase() === n.toLowerCase());
    if (i >= 0) all[i] = {name: all[i].name, text: String(text || ''), updatedAt: now};
    else all.push({name: n, text: String(text || ''), updatedAt: now});
    return normalize(all);
  }

  function remove(list, name) {
    const key = clean(name).toLowerCase();
    return normalize(list).filter(t => t.name.toLowerCase() !== key);
  }

  /** One change to the saved notes: {type: 'save' | 'delete' | 'select', name, text}. */
  function apply(saved, operation) {
    let templates = normalize(saved.templates);
    let selected = String(saved.selected || '');
    const op = operation && typeof operation === 'object' ? operation : {};
    const name = clean(op.name);
    if (op.type === 'save' && name) {
      templates = upsert(templates, name, String(op.text || ''));
      selected = templates.find(t => t.name.toLowerCase() === name.toLowerCase().slice(0, 60))?.name || selected;
    } else if (op.type === 'delete' && name) {
      templates = remove(templates, name);
      if (selected.toLowerCase() === name.toLowerCase()) selected = '';
    } else if (op.type === 'select') {
      const match = templates.find(t => t.name.toLowerCase() === name.toLowerCase());
      if (name && !match) throw new Error('That saved note no longer exists.');
      selected = match?.name || '';
    } else if (op.type === 'save') {
      throw new Error('Enter a name to save this note.');
    } else {
      throw new Error('The companion does not know this change to saved notes.');
    }
    return {templates, selected};
  }

  globalThis.hyplugLiTemplates = {normalize, upsert, remove, apply};
})();
