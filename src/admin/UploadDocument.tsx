import { useState, type FormEvent } from 'react'
import { call, friendlyError } from '../lib/backend'
import { REGION_IDS, REGIONS } from '../lib/regions'
import type { RegionId } from '../types'

// Manual upload: for sources that refuse automated downloads (supremecourt.gov, for example, blocks Google Apps Script).
// The administrator downloads the PDF in their own browser and uploads it here; the public source address is recorded with it.
// Keep MAX_MB in step with MAX_UPLOAD_BYTES in worker/src/ai.ts and UPLOAD_MAX_BYTES in apps-script/Config.gs.
const MAX_MB = 15
const DOC_TYPES = [['final-judgment', 'Final judgment'], ['interim-order', 'Interim order'], ['procedural-order', 'Procedural order'], ['petition', 'Petition'], ['legislation', 'Legislation'], ['other', 'Other']] as const

export interface UploadDefaults { caseId?: string | null; caseTitle?: string; caseNumber?: string; judgmentDate?: string; court?: string; region?: RegionId; sourceUrl?: string }
type Result = { ok: boolean; error?: string; duplicate?: boolean; driveFileId?: string }

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => { const s = String(r.result ?? ''); const i = s.indexOf(','); resolve(i >= 0 ? s.slice(i + 1) : '') }
    r.onerror = () => reject(new Error('The file could not be read.'))
    r.readAsDataURL(file)
  })
}

export function UploadDocument({ defaults = {}, onStored }: { defaults?: UploadDefaults; onStored?: (driveFileId: string, duplicate: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [sourceUrl, setSourceUrl] = useState(defaults.sourceUrl ?? '')
  const [region, setRegion] = useState<RegionId>(defaults.region ?? 'IN-MH')
  const [court, setCourt] = useState(defaults.court ?? '')
  const [caseTitle, setCaseTitle] = useState(defaults.caseTitle ?? '')
  const [caseNumber, setCaseNumber] = useState(defaults.caseNumber ?? '')
  const [judgmentDate, setJudgmentDate] = useState(defaults.judgmentDate ?? '')
  const [documentType, setDocumentType] = useState<string>('final-judgment')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null)
    if (!file) { setMsg({ ok: false, text: 'Choose a PDF file first.' }); return }
    if (file.size > MAX_MB * 1024 * 1024) { setMsg({ ok: false, text: `The file is larger than ${MAX_MB} MB.` }); return }
    if (!/^https:\/\//i.test(sourceUrl.trim())) { setMsg({ ok: false, text: 'Give the https address of the public page or file the document came from.' }); return }
    setBusy(true)
    try {
      const fileBase64 = await readAsBase64(file)
      const r = await call<Result>('drive.upload', {
        fileBase64, fileName: file.name, sourceUrl: sourceUrl.trim(), region, court: court.trim() || null, caseTitle: caseTitle.trim() || null,
        caseNumber: caseNumber.trim() || null, judgmentDate: judgmentDate.trim() || null, documentType, caseId: defaults.caseId ?? null,
      })
      if (r.ok && r.driveFileId) {
        setMsg({ ok: true, text: r.duplicate ? 'This file was already stored in Drive (not duplicated).' : 'Uploaded to Drive and recorded in the catalogue.' })
        onStored?.(r.driveFileId, !!r.duplicate)
      } else setMsg({ ok: false, text: `Upload failed: ${r.error ?? 'unknown error'}` })
    } catch (x) { setMsg({ ok: false, text: friendlyError(x) }) } finally { setBusy(false) }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="card grid gap-3 p-4 sm:grid-cols-2" aria-label="Upload a document by hand">
      <p className="text-sm text-muted sm:col-span-2">Use this when a court site refuses automated downloads. Download the PDF in your browser, then upload it here. PDF only, up to {MAX_MB} MB. The file stays private in Drive.</p>
      <div className="sm:col-span-2"><label className="label" htmlFor="uf">PDF file</label><input id="uf" type="file" accept="application/pdf,.pdf" className="field w-full" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="uu">Where it came from (public https address, required)</label><input id="uu" type="url" required className="field w-full" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://…" /></div>
      <div><label className="label" htmlFor="ur">Jurisdiction</label><select id="ur" className="field w-full" value={region} onChange={(e) => setRegion(e.target.value as RegionId)}>{REGION_IDS.map((r) => <option key={r} value={r}>{REGIONS[r].label}</option>)}</select></div>
      <div><label className="label" htmlFor="uc">Court (decides the Drive folder)</label><input id="uc" className="field w-full" value={court} onChange={(e) => setCourt(e.target.value)} placeholder="e.g. Supreme Court of the United States" /></div>
      <div><label className="label" htmlFor="ut">Case title</label><input id="ut" className="field w-full" value={caseTitle} onChange={(e) => setCaseTitle(e.target.value)} /></div>
      <div><label className="label" htmlFor="un">Case number</label><input id="un" className="field w-full" value={caseNumber} onChange={(e) => setCaseNumber(e.target.value)} /></div>
      <div><label className="label" htmlFor="ud">Judgment date</label><input id="ud" className="field w-full" value={judgmentDate} onChange={(e) => setJudgmentDate(e.target.value)} placeholder="YYYY-MM-DD" /></div>
      <div><label className="label" htmlFor="uy">Document type</label><select id="uy" className="field w-full" value={documentType} onChange={(e) => setDocumentType(e.target.value)}>{DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm sm:col-span-2 ${msg.ok ? 'text-ok' : 'text-warn'}`}>{msg.text}</p>}
      <div className="sm:col-span-2"><button className="btn" disabled={busy}>{busy ? 'Uploading…' : 'Upload to Drive'}</button></div>
    </form>
  )
}
