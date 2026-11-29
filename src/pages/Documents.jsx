import { useRef, useState } from 'react';
import { UploadCloud, Trash2, Download } from 'lucide-react';
import { api } from '../api.js';
import { fmtSize, useLoad, useToast } from '../ui.jsx';

export default function Documents() {
  const [docs, reload] = useLoad(() => api.get('/api/documents'));
  const [busy, setBusy] = useState(false), [drag, setDrag] = useState(false);
  const input = useRef(); const toast = useToast();
  const upload = async (files) => {
    setBusy(true);
    try {
      for (const f of files) {
        if (f.size > 10e6) { toast(`${f.name} is larger than 10 MB`, 'err'); continue; }
        await api.put(`/api/documents?name=${encodeURIComponent(f.name)}`, f, { 'x-file-type': f.type || 'application/octet-stream' });
      }
      toast('Uploaded'); reload();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const remove = async (d) => {
    if (!confirm(`Delete ${d.name}? It will also be removed from any emails that use it.`)) return;
    const r = await api.del(`/api/documents/${d.id}`); toast(`Deleted${r.detached ? ` (detached from ${r.detached} emails)` : ''}`); reload();
  };
  const pick = () => input.current.click();
  const drop = (e) => { e.preventDefault(); setDrag(false); upload([...e.dataTransfer.files]); };
  const zone = (extra = '') => (
    <div className={`drop ${extra} ${drag ? 'over' : ''}`} onClick={pick}>
      <UploadCloud size={extra === 'tile' ? 22 : 34} /><strong>{busy ? 'Uploading…' : extra === 'tile' ? 'Add files' : 'Drop files here or click to upload'}</strong>
      <span className="muted small">PDF, images or Word files up to 10 MB each</span>
    </div>
  );
  return (
    <div className="page" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }} onDrop={drop}>
      <header className="page-head">
        <div><h1>Documents</h1><p className="muted">Upload your CV, transcript and other files once, then attach them to any batch.</p></div>
        <button className="btn primary" onClick={pick} disabled={busy}><UploadCloud size={16} /> {busy ? 'Uploading…' : 'Upload files'}</button>
      </header>
      <input ref={input} type="file" multiple hidden onChange={(e) => { upload([...e.target.files]); e.target.value = ''; }} />
      {!docs ? <div className="spinner" /> : docs.length === 0 ? zone('big') : (
        <div className="doc-grid">
          {docs.map((d) => (
            <div key={d.id} className="card doc-card">
              <div className="doc-ico">{(d.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase()}</div>
              <div className="doc-meta"><strong title={d.name}>{d.name}</strong><div className="muted small">{fmtSize(d.size)}</div></div>
              <div className="row-actions">
                <a className="icon-btn" href={`/api/documents/${d.id}/download`} title="Download"><Download size={17} /></a>
                <button className="icon-btn danger" onClick={() => remove(d)} title="Delete"><Trash2 size={17} /></button>
              </div>
            </div>
          ))}
          {zone('tile')}
        </div>
      )}
    </div>
  );
}
