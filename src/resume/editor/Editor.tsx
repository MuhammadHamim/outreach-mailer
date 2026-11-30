import { useEffect, useRef, useState } from 'react'
import { ask, tell } from '../core/confirm'
import * as api from '../core/api'
import { normalize, type Rec } from '../core/data'
import { pdfFile } from '../core/pdf'
import { ThemeBtn } from '../core/theme'
import { ContextMenu } from '../canvas/ContextMenu'
import { nodeId } from '../canvas/dom'
import { Inspector } from '../canvas/panels/Inspector'
import { LayersPanel } from '../canvas/panels/LayersPanel'
import { Toolbar, ZoomControl } from '../canvas/Toolbar'
import { Viewport, useZoom, type VPApi } from '../canvas/Viewport'
import { EditCtx, Paper, TEMPLATES } from '../render'
import { Icon } from '../ui/icons'
import { IconBtn, inp, pri, sec } from '../ui/kit'
import { FormPane } from './FormPane'
import { JsonModal } from './JsonModal'
import { useDesign } from './useDesign'
import { useDocument } from './useDocument'
import { SHORTCUTS, useShortcuts } from './useShortcuts'

/** Composes the editor: header, content form (normal mode), Figma-style layers / canvas / inspector (design mode). */
export function Editor({ user, init, onBack }: { user: api.User; init: Rec; onBack: () => void }) {
  const doc = useDocument(init, (r) => api.save(user.uid, r))
  const zoom = useZoom(), vp = useRef<VPApi | null>(null)
  const dz = useDesign(doc, zoom.z)
  const [tab, setTab] = useState<'edit' | 'preview'>('edit'), [json, setJson] = useState(false), [busy, setBusy] = useState(false), [bar, setBar] = useState(false)
  const [sheet, setSheet] = useState<'design' | 'layers'>('design'), [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const { rec, d } = doc, design = dz.design
  useShortcuts(doc, dz, vp, () => dz.api.pick(null))
  const [note, setNote] = useState('')
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(''), 1600) }
  const applyJson = (nd: ReturnType<typeof normalize>) => {
    doc.edit((x) => ({ ...x, basics: nd.basics, sections: nd.sections, style: nd.style, fmt: nd.fmt, layout: nd.layout }))
    if (nd.template && TEMPLATES[nd.template]) doc.patch((r) => ({ ...r, template: nd.template! }))
  }
  // one-click copy / paste of the whole resume as JSON (the JSON window stays for reading and editing)
  const copyJson = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify({ template: rec.template, ...d }, null, 2)); flash('JSON copied') } catch { setJson(true) }
  }
  const pasteJson = async () => {
    let t = ''
    try { t = await navigator.clipboard.readText() } catch { setJson(true); return } // clipboard blocked: the JSON window has a paste box
    let nd: ReturnType<typeof normalize>
    try { nd = normalize(JSON.parse(t)) } catch { tell('The clipboard does not contain valid resume JSON.'); return }
    if (!(await ask('Replace this resume with the JSON from your clipboard? You can undo with Ctrl+Z.', 'Replace'))) return
    applyJson(nd); flash('JSON pasted')
  }
  // Ctrl+S saves right away (it also autosaves)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); doc.flush().then(() => flash('Saved')) } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })
  const status = (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
      <span className={'h-1.5 w-1.5 rounded-full ' + (doc.saved ? 'bg-emerald-500' : 'animate-pulse bg-amber-500')} />{note || (doc.saved ? 'Saved' : 'Saving…')}
    </span>
  )

  const exportPdf = async (print: boolean) => {
    await dz.clearSel()
    const pdfApi = (window as any).desktopPdf // desktop app only: real text PDF + the resume data embedded for re-import
    if (print && pdfApi?.print) {
      setBusy(true)
      try {
        await new Promise((r) => setTimeout(r, 150)) // let the selection chrome disappear before printing
        const { savePdfWithData } = await import('../core/pdfImport')
        await savePdfWithData(await pdfApi.print(), rec.name, { template: rec.template, ...d })
      } catch (e) { tell('PDF export failed: ' + (e as Error).message) }
      setBusy(false); return
    }
    if (print && window.self === window.top) { const o = document.title; document.title = rec.name || 'resume'; window.print(); document.title = o; return }
    setBusy(true); try { await pdfFile(rec.name, { template: rec.template, ...d }) } catch (e) { tell('PDF export failed: ' + (e as Error).message) } setBusy(false)
  }
  const onContext = (x: number, y: number) => {
    if (!design) return
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-eid],[data-rule],[data-oid]'), id = el && nodeId(el)
    if (id && !el.dataset.locked && !dz.api.sel.includes(id)) dz.api.pick(id)
    setMenu({ x, y })
  }
  const undo = () => doc.undo() && dz.api.pick(null), redo = () => doc.redo() && dz.api.pick(null)
  const layers = <LayersPanel d={d} api={dz.api} />, inspector = <Inspector d={d} api={dz.api} z={zoom.z} />
  const pdf = (
    <button className={pri + ' !h-8 !gap-1.5 !px-3 !text-xs'} disabled={busy} onClick={() => exportPdf(true)} title="Save the resume as a PDF">
      <Icon n="download" size={14} />{busy ? 'Preparing…' : <><span className="hidden sm:inline">Download&nbsp;</span>PDF</>}
    </button>
  )
  const seg = (on: boolean, blue = false) => 'inline-flex h-7 items-center gap-1 rounded px-2.5 transition ' + (on ? (blue ? 'bg-[#0d99ff] text-white shadow-sm' : 'bg-white text-slate-900 shadow-sm') : 'text-slate-600 hover:text-slate-900')
  return (
    <div className="flex h-dvh flex-col bg-slate-50 print:block print:h-auto print:bg-white">
      <header className="ed-head relative z-40 border-b border-slate-200 bg-white px-3 py-2 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5">
            <IconBtn n="chevron" title="Back to My Resumes" aria-label="Back" onClick={async () => { if (!doc.saved) await doc.flush(); onBack() }} style={{ transform: 'rotate(90deg)' }} />
            <IconBtn n="undo" title="Undo (Ctrl+Z)" disabled={!doc.canUndo} onClick={undo} /><IconBtn n="redo" title="Redo (Ctrl+Shift+Z)" disabled={!doc.canRedo} onClick={redo} />
          </div>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800 lg:hidden">{rec.name}</span>
          <span className="lg:hidden">{status}</span>
          <div role="group" aria-label="Editing mode" className="inline-flex h-8 items-center rounded-md bg-slate-100 p-0.5 text-xs font-semibold">
            <button aria-pressed={!design} className={seg(!design)} onClick={() => dz.setDesign(false)} title="Edit the content in the form">Content</button>
            <button aria-pressed={design} className={seg(design, true)} onClick={() => dz.setDesign(true)} title="Design mode: edit visually like Figma"><Icon n="move" size={13} />Design</button>
          </div>
          {!design && <button className={sec + ' !h-8 !px-2.5 !text-xs lg:hidden'} onClick={() => setTab(tab === 'edit' ? 'preview' : 'edit')}>{tab === 'edit' ? 'Preview' : 'Edit'}</button>}
          <button className={sec + ' !h-8 !px-2.5 !text-xs lg:hidden'} aria-label="Toggle toolbar" aria-expanded={bar} onClick={() => setBar(!bar)}>{bar ? '✕' : '☰'}</button>
          <span className="lg:hidden">{pdf}</span>
          <div className={`${bar ? 'flex' : 'hidden'} w-full flex-col gap-2 lg:flex lg:w-auto lg:flex-1 lg:flex-row lg:items-center`}>
            <input className={inp + ' !h-8 !text-xs lg:max-w-48'} value={rec.name} onChange={(e) => doc.patch((r) => ({ ...r, name: e.target.value }))} aria-label="Resume name" />
            <select className={inp + ' !h-8 !text-xs lg:max-w-56'} value={rec.template} onChange={(e) => doc.patch((r) => ({ ...r, template: e.target.value }))}>{Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}</select>
            <span className="hidden lg:inline">{status}</span>
            <div className="flex flex-wrap items-center gap-1.5 lg:ml-auto">
              <ThemeBtn />
              <JsonMenu onCopy={copyJson} onPaste={pasteJson} onOpen={() => setJson(true)} />
              {window.self === window.top && <button className={sec + ' !h-8 !px-2.5 !text-xs'} disabled={busy} onClick={() => exportPdf(false)} title="Direct file download (pages as images)">PDF file</button>}
              <span className="hidden lg:inline-flex">{pdf}</span>
            </div>
          </div>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 print:block">
        {design && <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white lg:block print:hidden">{layers}</aside>}
        <aside className={`${tab === 'edit' && !design ? 'block' : 'hidden'} w-full shrink-0 space-y-4 overflow-y-auto border-r border-slate-200 bg-slate-50 p-3 ${design ? 'lg:hidden' : 'lg:block'} lg:w-[420px] print:hidden`}>
          <FormPane d={d} tpl={rec.template} up={doc.up} edit={doc.edit} />
        </aside>
        <div className={`${tab === 'preview' || design ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col lg:flex print:block`}>
          <Viewport zoom={zoom} design={design} hand={dz.hand} cursor={dz.hand ? 'grab' : dz.tool !== 'move' ? 'crosshair' : undefined} apiRef={vp} onBlank={() => dz.api.pick(null)} onContext={onContext}
            overlay={<>
              {design && <Toolbar tool={dz.tool} setTool={dz.setTool} addImg={dz.tools.addImg} addIcon={dz.tools.addIcon} addSkill={dz.tools.addSkill} />}
              <ZoomControl z={zoom.z} zoomBy={(f) => vp.current?.zoomBy(f)} fit={() => vp.current?.fit()} actual={() => vp.current?.actual()} />
              {design && <button className="absolute bottom-4 left-4 z-30 hidden h-8 w-8 place-items-center lg:grid rounded-lg border border-slate-200 bg-white text-slate-700 shadow-md hover:bg-slate-100 print:hidden" title="Keyboard shortcuts" onClick={() => tell(SHORTCUTS)}><Icon n="help" /></button>}
            </>}>
            <EditCtx.Provider value={dz.ctx}><Paper d={d} tpl={rec.template} /></EditCtx.Provider>
          </Viewport>
          {design && (
            <div className="max-h-[40dvh] shrink-0 overflow-y-auto border-t border-slate-200 bg-white lg:hidden print:hidden">
              <div className="sticky top-0 z-10 flex gap-1 border-b border-slate-200 bg-white p-1.5">{(['design', 'layers'] as const).map((s) => <button key={s} onClick={() => setSheet(s)} className={'flex-1 rounded-md py-1 text-xs font-semibold capitalize ' + (sheet === s ? 'bg-slate-100 text-slate-900' : 'text-slate-500')}>{s}</button>)}</div>
              {sheet === 'design' ? inspector : layers}
            </div>
          )}
        </div>
        {design && <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-slate-200 bg-white lg:block print:hidden">{inspector}</aside>}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} api={dz.api} onClose={() => setMenu(null)} />}
      {json && <JsonModal data={d} tpl={rec.template} onClose={() => setJson(false)}
        onApply={applyJson} />}
    </div>
  )
}

function JsonMenu({ onCopy, onPaste, onOpen }: { onCopy: () => void; onPaste: () => void; onOpen: () => void }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('mousedown', down); addEventListener('keydown', key)
    return () => { removeEventListener('mousedown', down); removeEventListener('keydown', key) }
  }, [open])
  const item = 'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100'
  const run = (f: () => void) => () => { setOpen(false); f() }
  return (
    <div ref={ref} className="relative">
      <button className={sec + ' !h-8 !gap-1 !px-2.5 !text-xs'} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="Copy, paste or edit this resume as JSON"><Icon n="code" size={14} />JSON<Icon n="chevron" size={12} /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
          <button role="menuitem" className={item} onClick={run(onCopy)}><Icon n="copy" size={14} />Copy resume as JSON</button>
          <button role="menuitem" className={item} onClick={run(onPaste)}><Icon n="page" size={14} />Paste JSON from clipboard</button>
          <button role="menuitem" className={item} onClick={run(onOpen)}><Icon n="code" size={14} />Open JSON editor…</button>
        </div>
      )}
    </div>
  )
}
