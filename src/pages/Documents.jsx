import { useEffect, useMemo, useRef, useState } from 'react';
import {
  UploadCloud, Trash2, Download, Eye, Pencil, Copy, Search, LayoutGrid, List, X,
  ChevronLeft, ChevronRight, Paperclip, FileText,
} from 'lucide-react';
import { api } from '../api.js';
import { Empty, Modal, copyText, fmtSize, fmtTime, useLoad, useToast } from '../ui.jsx';

const VIEW_KEY = 'om_docs_view';
const ext = (n = '') => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
const kindOf = (d) => {
  const e = ext(d.name), m = d.mime || '';
  if (m === 'application/pdf' || e === 'pdf') return 'pdf';
  if (m.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(e)) return 'image';
  if (['doc', 'docx', 'odt', 'rtf'].includes(e)) return 'word';
  if (m.startsWith('text/') || ['txt', 'md'].includes(e)) return 'text';
  return 'other';
};
// must match PREVIEWABLE on the server
const canPreview = (d) => /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)(;|$)/i.test(d.mime || '');
const KINDS = [['pdf', 'PDF'], ['image', 'Images'], ['word', 'Word'], ['text', 'Text'], ['other', 'Other']];
const SORTS = [['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z'], ['size', 'Largest first'], ['type', 'Type']];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function Documents() {
  const [docs, reload, , setDocs] = useLoad(() => api.get('/api/documents'));
  const [usage, setUsage] = useState({}); // document id -> number of emails that attach it
  const [busy, setBusy] = useState(null), [drag, setDrag] = useState(false);
  const [q, setQ] = useState(''), [kind, setKind] = useState(''), [sort, setSort] = useState('new');
  const [view, setView] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'grid'; } catch { return 'grid'; } });
  const [sel, setSel] = useState(new Set()), [edit, setEdit] = useState(null), [prev, setPrev] = useState(null);
  const input = useRef(), skipBlur = useRef(false);
  const toast = useToast();

  const loadUsage = () =>
    api.get('/api/emails').then((es) => {
      const m = {};
      es.forEach((e) => (e.attachments || []).forEach((id) => { m[id] = (m[id] || 0) + 1; }));
      setUsage(m);
    }).catch(() => {});
  useEffect(() => { loadUsage(); }, []); // eslint-disable-line
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch { /* ignore */ } }, [view]);

  const upload = async (files) => {
    files = files.filter(Boolean);
    if (!files.length) return;
    let ok = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.size > 10e6) { toast(`${f.name} is larger than 10 MB`, 'err'); continue; }
      setBusy({ i: i + 1, n: files.length, name: f.name });
      try {
        await api.put(`/api/documents?name=${encodeURIComponent(f.name)}`, f, { 'x-file-type': f.type || 'application/octet-stream' });
        ok++;
      } catch (e) { toast(`${f.name}: ${e.message}`, 'err'); }
    }
    setBusy(null);
    if (ok) { toast(ok === 1 ? 'Uploaded' : `${ok} files uploaded`); reload(); }
  };
  // Ctrl+V with a file or screenshot in the clipboard uploads it
  useEffect(() => {
    const onPaste = (e) => {
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      const fs = [...(e.clipboardData?.files || [])];
      if (!fs.length) return;
      e.preventDefault();
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      upload(fs.map((f) => (/^image\.\w+$/i.test(f.name) ? new File([f], `pasted-${stamp}.${ext(f.name)}`, { type: f.type }) : f)));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []); // eslint-disable-line

  const commitRename = async (d, value) => {
    setEdit(null);
    const name = value.trim();
    if (!name || name === d.name) return;
    try {
      const r = await api.patch(`/api/documents/${d.id}`, { name });
      setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, name: r.name } : x)));
      setPrev((p) => (p && p.id === d.id ? { ...p, name: r.name } : p));
      toast('Renamed');
    } catch (e) { toast(e.message, 'err'); }
  };
  const removeDocs = async (list) => {
    const used = list.reduce((a, d) => a + (usage[d.id] || 0), 0);
    const what = list.length === 1 ? `“${list[0].name}”` : `${list.length} files`;
    const tail = used ? ` It is attached to ${plural(used, 'email')} and will be removed from ${used === 1 ? 'it' : 'them'}.` : '';
    if (!confirm(`Delete ${what}?${tail}`)) return;
    let detached = 0;
    for (const d of list) {
      try { detached += (await api.del(`/api/documents/${d.id}`)).detached || 0; } catch (e) { toast(e.message, 'err'); }
    }
    toast(`Deleted${detached ? ` (detached from ${plural(detached, 'email')})` : ''}`);
    setSel(new Set()); setPrev(null); reload(); loadUsage();
  };
  const copyName = async (d) => ((await copyText(d.name)) ? toast('Name copied') : toast('Could not copy', 'err'));
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const kinds = useMemo(() => {
    const c = {};
    (docs || []).forEach((d) => { const k = kindOf(d); c[k] = (c[k] || 0) + 1; });
    return c;
  }, [docs]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    const by = {
      new: (a, b) => b.createdAt - a.createdAt,
      old: (a, b) => a.createdAt - b.createdAt,
      name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
      size: (a, b) => b.size - a.size,
      type: (a, b) => kindOf(a).localeCompare(kindOf(b)) || a.name.localeCompare(b.name),
    };
    return (docs || []).filter((d) => (!kind || kindOf(d) === kind) && (!n || d.name.toLowerCase().includes(n))).sort(by[sort]);
  }, [docs, q, kind, sort]);
  const total = (docs || []).reduce((a, d) => a + (d.size || 0), 0);
  const allSel = shown.length > 0 && shown.every((d) => sel.has(d.id));
  const go = (dir) => {
    if (!prev) return;
    const i = shown.findIndex((d) => d.id === prev.id);
    const n = shown[i + dir];
    if (n) setPrev(n);
  };

  const pick = () => input.current.click();
  const drop = (e) => { e.preventDefault(); setDrag(false); upload([...e.dataTransfer.files]); };
  const zone = (extra = '') => (
    <div className={`drop ${extra} ${drag ? 'over' : ''}`} onClick={pick} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && pick()}>
      <UploadCloud size={extra === 'tile' ? 22 : 34} />
      <strong>{busy ? `Uploading ${busy.i}/${busy.n}…` : extra === 'tile' ? 'Add files' : 'Drop files here, click to upload, or paste with Ctrl+V'}</strong>
      <span className="muted small">PDF, images or Word files up to 10 MB each</span>
    </div>
  );

  const rename = (d) => <input
    className="dm-rename" autoFocus defaultValue={d.name} aria-label="New file name"
    onFocus={(e) => { const dot = e.target.value.lastIndexOf('.'); e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length); }}
    onKeyDown={(e) => {
      if (e.key === 'Enter') { skipBlur.current = true; commitRename(d, e.target.value); }
      if (e.key === 'Escape') { skipBlur.current = true; setEdit(null); }
    }}
    onBlur={(e) => { if (skipBlur.current) { skipBlur.current = false; return; } commitRename(d, e.target.value); }}
  />;

  return (
    <div className="page" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }} onDrop={drop}>
      <header className="page-head">
        <div>
          <h1>Documents</h1>
          <p className="muted">Upload your CV, transcript and other files once, then attach them to any batch.
            {docs?.length > 0 && <> · {plural(docs.length, 'file')} · {fmtSize(total)}</>}</p>
        </div>
        <button className="btn primary" onClick={pick} disabled={!!busy}>
          <UploadCloud size={16} /> {busy ? `Uploading ${busy.i}/${busy.n}…` : 'Upload files'}
        </button>
      </header>
      <input ref={input} type="file" multiple hidden onChange={(e) => { upload([...e.target.files]); e.target.value = ''; }} />

      {!docs ? <div className="spinner" /> : docs.length === 0 ? zone('big') : (
        <>
          <div className="dm-controls">
            <div className="dm-bar">
              <div className="input-icon grow">
                <Search size={16} />
                <input placeholder="Search files" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search files" />
                {q && <button className="dm-clear" onClick={() => setQ('')} aria-label="Clear search" title="Clear"><X size={14} /></button>}
              </div>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort files">
                {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <div className="seg" role="group" aria-label="Layout">
                <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')} title="Grid" aria-pressed={view === 'grid'}><LayoutGrid size={16} /></button>
                <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')} title="List" aria-pressed={view === 'list'}><List size={16} /></button>
              </div>
            </div>
            <div className="status-tabs">
              <button className={!kind ? 'on' : ''} onClick={() => setKind('')}>All <b>{docs.length}</b></button>
              {KINDS.filter(([k]) => kinds[k]).map(([k, l]) => (
                <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(kind === k ? '' : k)}>{l} <b>{kinds[k]}</b></button>
              ))}
            </div>
          </div>

          {sel.size > 0 && (
            <div className="bulkbar">
              <span><b>{sel.size}</b> selected</span>
              <button className="btn small" onClick={() => setSel(allSel ? new Set() : new Set(shown.map((d) => d.id)))}>{allSel ? 'Unselect all' : `Select all ${shown.length}`}</button>
              <button className="btn danger-o" onClick={() => removeDocs((docs || []).filter((d) => sel.has(d.id)))}><Trash2 size={16} /> Delete</button>
              <button className="icon-btn" onClick={() => setSel(new Set())} aria-label="Clear selection"><X size={16} /></button>
            </div>
          )}

          {shown.length === 0 ? (
            <section className="card"><Empty icon={<FileText size={28} />} title="No files match">Try a different search or filter.</Empty></section>
          ) : (
            <div className={view === 'list' ? 'dm-list' : 'dm-grid'}>
              {shown.map((d) => {
                const k = kindOf(d), used = usage[d.id] || 0;
                return (
                  <div key={d.id} className={`card dm-card ${sel.has(d.id) ? 'sel' : ''} ${sel.size ? 'selecting' : ''}`}>
                    <input type="checkbox" className="dm-check" checked={sel.has(d.id)} onChange={() => toggle(d.id)} aria-label={`Select ${d.name}`} />
                    <button className={`dm-thumb k-${k}`} onClick={() => setPrev(d)} aria-label={`Open ${d.name}`}>
                      {k === 'image' && canPreview(d) ? <img src={`/api/documents/${d.id}/preview`} alt="" loading="lazy" /> : <span>{(ext(d.name) || 'file').slice(0, 4).toUpperCase()}</span>}
                    </button>
                    <div className="dm-meta">
                      {edit === d.id ? rename(d) : <strong title={`${d.name} (double-click to rename)`} onDoubleClick={() => setEdit(d.id)}>{d.name}</strong>}
                      <span className="muted small">{fmtSize(d.size)} · {fmtTime(d.createdAt, undefined, true)}</span>
                      {used > 0 && <span className="dm-used" title="Deleting this file detaches it from those emails"><Paperclip size={11} /> {plural(used, 'email')}</span>}
                    </div>
                    <div className="dm-actions">
                      <button className="icon-btn" onClick={() => setPrev(d)} title="Preview" aria-label="Preview"><Eye size={16} /></button>
                      <button className="icon-btn" onClick={() => setEdit(d.id)} title="Rename" aria-label="Rename"><Pencil size={16} /></button>
                      <button className="icon-btn" onClick={() => copyName(d)} title="Copy file name" aria-label="Copy file name"><Copy size={16} /></button>
                      <a className="icon-btn" href={`/api/documents/${d.id}/download`} title="Download" aria-label="Download"><Download size={16} /></a>
                      <button className="icon-btn danger" onClick={() => removeDocs([d])} title="Delete" aria-label="Delete"><Trash2 size={16} /></button>
                    </div>
                  </div>
                );
              })}
              {zone('tile')}
            </div>
          )}
        </>
      )}

      {prev && (
        <Preview
          doc={prev}
          pos={shown.findIndex((d) => d.id === prev.id)}
          count={shown.length}
          used={usage[prev.id] || 0}
          onClose={() => setPrev(null)}
          onGo={go}
          onCopy={() => copyName(prev)}
          onRename={() => { setEdit(prev.id); setPrev(null); }}
          onDelete={() => removeDocs([prev])}
        />
      )}
    </div>
  );
}

function Preview({ doc, pos, count, used, onClose, onGo, onCopy, onRename, onDelete }) {
  const url = `/api/documents/${doc.id}/preview`, k = kindOf(doc);
  const [text, setText] = useState(null);
  useEffect(() => {
    const key = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') onGo(-1);
      if (e.key === 'ArrowRight') onGo(1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onGo]);
  useEffect(() => {
    setText(null);
    if (k === 'text' && canPreview(doc)) fetch(url).then((r) => r.text()).then(setText).catch(() => setText('Could not load this file.'));
  }, [doc.id]); // eslint-disable-line
  return (
    <Modal
      wide
      title={doc.name}
      onClose={onClose}
      footer={
        <>
          <div className="dm-nav">
            <button className="icon-btn" onClick={() => onGo(-1)} disabled={pos <= 0} aria-label="Previous file" title="Previous (←)"><ChevronLeft size={18} /></button>
            <span className="muted small">{pos + 1} / {count}</span>
            <button className="icon-btn" onClick={() => onGo(1)} disabled={pos >= count - 1} aria-label="Next file" title="Next (→)"><ChevronRight size={18} /></button>
          </div>
          <button className="btn" onClick={onCopy}><Copy size={16} /> Copy name</button>
          <button className="btn" onClick={onRename}><Pencil size={16} /> Rename</button>
          <a className="btn" href={`/api/documents/${doc.id}/download`}><Download size={16} /> Download</a>
          <button className="btn danger-o" onClick={onDelete}><Trash2 size={16} /> Delete</button>
        </>
      }
    >
      <p className="muted small dm-pinfo">{fmtSize(doc.size)} · uploaded {fmtTime(doc.createdAt, undefined, true)}{used > 0 && <> · attached to {plural(used, 'email')}</>}</p>
      {!canPreview(doc) ? (
        <div className="dm-nopreview"><FileText size={36} /><strong>No preview for this file type</strong><span className="muted">Word files and other formats open in their own app. Use Download.</span></div>
      ) : k === 'image' ? (
        <div className="dm-imgwrap"><img src={url} alt={doc.name} /></div>
      ) : k === 'text' ? (
        <pre className="dm-text">{text ?? 'Loading…'}</pre>
      ) : (
        <iframe className="dm-frame" src={url} title={doc.name} />
      )}
    </Modal>
  );
}
