// Reads references from a Zotero library, from this browser straight to Zotero. A private library needs its owner's key, which is never kept.
import { readBib, type Ref } from './refs';
/** Takes "groups/123", "users/123", a zotero.org address, or a plain group number. */
export function zoteroPlace(s: string): string | null { const t = s.trim(), m = /(groups|users)\/(\d{1,12})(?:\/|$|\?)/.exec(t.includes('zotero.org') || /^(groups|users)\//.test(t) ? `${t}/` : ''); return m ? `${m[1]}/${m[2]}` : /^\d{1,12}$/.test(t) ? `groups/${t}` : null; }
export async function readZotero(where: string, key = '', o: { fetch?: typeof fetch; say?: (n: number) => void } = {}): Promise<Ref[]> {
  const place = zoteroPlace(where), go = o.fetch ?? fetch; if (!place) throw new Error('Paste the address of a Zotero group, such as zotero.org/groups/123456, or “users/” and your user number.');
  const all: Ref[] = []; for (let start = 0; start < 3000; start += 100) {
    let r: Response; try { r = await go(`https://api.zotero.org/${place}/items/top?format=bibtex&limit=100&start=${start}`, { headers: { 'Zotero-API-Version': '3', ...(key.trim() ? { 'Zotero-API-Key': key.trim() } : {}) } }); } catch { throw new Error('Zotero could not be reached. Check your connection and try again.'); }
    if (r.status === 403) throw new Error('That library is private. Add a Zotero key that can read it.'); if (r.status === 404) throw new Error('Zotero has no library there.'); if (r.status === 429) throw new Error('Zotero is busy. Wait a minute and try again.'); if (!r.ok) throw new Error('Zotero is not answering right now. Try again later.');
    const got = readBib(await r.text()), total = Number(r.headers.get('Total-Results')); all.push(...got); o.say?.(all.length); if (start + 100 >= (Number.isFinite(total) ? total : 0)) break;
  }
  return all;
}
