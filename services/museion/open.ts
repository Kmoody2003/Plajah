// Asks Museion to open on Research instead of its front page. Kept tiny: the landing page and Social import it.
export const OPEN_RESEARCH = 'plajah:open-research';
export interface ResearchStart { project?: string; tab?: string; people?: boolean; join?: boolean; review?: string; /** A paper in Peer Review, or 'submit' to hand one in. */ paper?: string }
let asked: ResearchStart | null = null;
export function askResearch(s: ResearchStart = {}): void { asked = s; try { window.dispatchEvent(new CustomEvent(OPEN_RESEARCH)); } catch { /* no window */ } }
export const peekResearch = (): ResearchStart | null => asked;
export const clearResearch = (): void => { asked = null; };
/** plajah.com/?view=museion opens Research, and #review=… after it opens a reviewer's link. */
export function researchFromAddress(l: { search: string; hash: string }): ResearchStart | null {
  if (new URLSearchParams(l.search).get('view') !== 'museion') return null;
  const review = /^#review=([\w-]{4,80}\.[\w-]{20,80})$/.exec(l.hash)?.[1]; return review ? { review } : {};
}

// Leaving for Tutto, Plan or a studio keeps your place, so coming back returns to this project.
const PLACE = 'plajah.museion.place';
export interface Place { project?: string; tab?: string }
let here: Place | null = null;
export const keepPlace = (p: Place | null) => { here = p; };
export const savePlace = () => { try { sessionStorage.setItem(PLACE, JSON.stringify({ ...here, at: Date.now() })); } catch { /* private mode */ } };
export const forgetPlace = () => { try { sessionStorage.removeItem(PLACE); } catch { /* private mode */ } };
export const lastPlace = (): Place | null => { try { const p = JSON.parse(sessionStorage.getItem(PLACE) || 'null'); return p && Date.now() - p.at < 3 * 3_600_000 ? p : null; } catch { return null; } };

/** From elsewhere on Plajah: opens Museion at one paper, or at the form for handing one in ('submit'). */
export function openPaperInMuseion(paper: string): void {
  // The app's own handler asks for Research first, so the paper is asked for after it.
  window.dispatchEvent(new CustomEvent('plajah:open-experience', { detail: { slug: 'museion' } }));
  askResearch({ paper });
}
