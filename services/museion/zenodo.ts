// Sends a project's pack to Zenodo as a draft, with a DOI set aside for it. Zenodo's own page publishes it, because
// publishing there can't be undone. The key goes from this browser straight to Zenodo and is never kept.
export interface Deposit { title: string; about: string; people: { name: string; orcid?: string; at?: string }[]; keywords: string[]; licence: string; file: { name: string; bytes: Uint8Array } }
export interface Draft { doi: string; page: string }
export const LICENCES: Record<string, string> = { 'cc-by-4.0': 'Reuse with credit (CC BY 4.0)', 'cc-by-sa-4.0': 'Reuse with credit, shared the same way (CC BY-SA 4.0)', 'cc-zero': 'No conditions (CC0)', 'cc-by-nc-4.0': 'Credit, and no commercial use (CC BY-NC 4.0)' };
/** Zenodo sorts people by family name, so it wants "Last, First". */
export const lastFirst = (n: string) => { const w = n.trim().split(/\s+/); return w.length < 2 || n.includes(',') ? n.trim() : `${w.at(-1)}, ${w.slice(0, -1).join(' ')}`; };
const html = (s: string) => s.split(/\n+/).filter(Boolean).map(p => `<p>${p.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`)}</p>`).join('');

export async function sendToZenodo(d: Deposit, key: string, o: { practice?: boolean; fetch?: typeof fetch; say?: (s: string) => void; signal?: AbortSignal } = {}): Promise<Draft> {
  const root = `https://${o.practice ? 'sandbox.' : ''}zenodo.org/api`, go = o.fetch ?? fetch, say = o.say ?? (() => {});
  const ask = async (url: string, init: RequestInit) => {
    if (!url.startsWith(`${root}/`)) throw new Error('Zenodo answered in a way we did not expect. Nothing was published.');
    let r: Response; try { r = await go(url, { ...init, signal: o.signal, headers: { ...init.headers, Authorization: `Bearer ${key.trim()}` } }); } catch (e: any) { throw new Error(e?.name === 'AbortError' ? 'Stopped.' : 'Zenodo could not be reached. Check your connection and try again.'); }
    const j: any = await r.json().catch(() => null); if (r.ok && j) return j;
    if (r.status === 401 || r.status === 403) throw new Error('Zenodo did not accept that key. It needs the “deposit:write” permission, and a key for the practice site only works there.');
    throw new Error(j?.errors?.[0]?.message ? `Zenodo said: ${String(j.errors[0].message).slice(0, 200)}` : r.status === 413 ? 'This project is too large for Zenodo.' : 'Zenodo did not take it. Try again later.');
  };
  say('Starting a draft…'); const draft = await ask(`${root}/deposit/depositions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const id = String(draft.id), bucket = String(draft.links?.bucket ?? ''); if (!/^\d+$/.test(id)) throw new Error('Zenodo answered in a way we did not expect. Nothing was published.');
  try {
    say('Sending the files…'); await ask(`${bucket}/${encodeURIComponent(d.file.name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: d.file.bytes as BodyInit });
    say('Filling in the details…'); const done = await ask(`${root}/deposit/depositions/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ metadata: { title: d.title, upload_type: 'dataset', description: html(d.about) || '<p>-</p>', creators: d.people.map(p => ({ name: lastFirst(p.name), ...(p.orcid ? { orcid: p.orcid } : {}), ...(p.at ? { affiliation: p.at } : {}) })), keywords: d.keywords, access_right: 'open', license: d.licence, prereserve_doi: true } }) });
    const doi = String(done.metadata?.prereserve_doi?.doi ?? draft.metadata?.prereserve_doi?.doi ?? ''); if (!/^10\.\d{4,}\/\S+$/.test(doi)) throw new Error('Zenodo made the draft but gave no DOI. Open it on Zenodo to finish.');
    return { doi, page: `https://${o.practice ? 'sandbox.' : ''}zenodo.org/uploads/${id}` };
  } catch (e) { await go(`${root}/deposit/depositions/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${key.trim()}` } }).catch(() => {}); throw e; } // a half-made draft helps nobody
}
