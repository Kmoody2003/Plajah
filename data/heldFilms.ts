// data/heldFilms.ts — films held back until their rights (or a right copy) are settled. Kenne, 2026-12-27:
// admins and people who already had an account keep them; nobody who joins later, and no signed-out visitor,
// gets them. Settled one? Take its line out. Need to hold another? Add its catalog id.
import { ARCHIVE_FILM_ITEMS } from '../services/filmIngestSources';

/** Accounts made before this moment keep the held films. */
export const HELD_FILMS_FROM = Date.UTC(2026, 11, 27, 16, 9, 39);

export const HELD_FILMS: ReadonlySet<string> = new Set([
  'anim-fantasmagorie-1908',
  'anim-princess-iron-fan-1941',
  'anim-starevich-mascot-1933',
  'anim-tale-of-the-fox-1937',
  'anime-chagama-ondo-1935',
  'anime-gullivers-travels-beyond-moon-1965',
  'anime-haru-no-uta-1931',
  'anime-momotaro-sea-eagles-1943',
  'anime-monkey-and-crabs-1927',
  'anime-spider-and-tulip-1943',
  'anime-white-snake-enchantress-1958',
  'christensen-mysterious-x-1914',
  'christensen-seven-footprints-1929',
  'corman-house-of-usher-1960',
  'europeana-polygoon-newsreel-1931',
  'halperin-supernatural-1933',
  'harvey-shake-hands-danger-1980',
  'ia-carnival-of-souls-1962',
  'ia-night-of-living-dead-1968',
  'intl-automovil-gris-1919',
  'intl-goddess-1934',
  'intl-i-was-born-but-1932',
  'intl-princess-iron-fan-1941',
  'intl-rashomon-1950',
  'intl-spring-small-town-1948',
  'intl-street-angel-1937',
  'intl-tokyo-story-1953',
  'intl-ugetsu-1953',
  'intl-vampyr-1932',
  'kofa-aimless-bullet-1961',
  'lang-m-1931',
  'lang-mabuse-1922',
  'lang-nibelungen-1924',
  'melies-conquest-pole-1912',
  'murnau-last-laugh-1924',
  'murnau-tabu-1931',
  'tv-anime-8th-man-1963',
  'tv-betty-boop-fleischer',
  'tv-beverly-hillbillies',
  'tv-bonanza',
  'tv-colonel-march',
  'tv-dragnet',
  'tv-golden-age-toons',
  'tv-thriller-karloff',
  'us-39-steps-1935',
  'us-jamaica-inn-1939',
  'us-lady-vanishes-1938',
  'vertov-enthusiasm-1931',
]);

// The Internet Archive items behind them, so a link to the item itself is held too. An item that a cleared
// film also uses stays open.
const items = new Set([...HELD_FILMS].map(id => ARCHIVE_FILM_ITEMS[id]).filter(Boolean));
for (const [film, item] of Object.entries(ARCHIVE_FILM_ITEMS)) if (!HELD_FILMS.has(film)) items.delete(item);

/** Is this catalog id, `public_domain_` record id or Internet Archive item one of the held films? */
export function isHeldFilm(id?: string | null): boolean {
  const clean = String(id || '').replace(/^public_domain_/, '').trim();
  return !!clean && (HELD_FILMS.has(clean) || items.has(clean));
}

/** A film record from anywhere in the app: a catalog film, an album or a video. */
export const isHeldRecord = (r: any): boolean => !!r && (isHeldFilm(r.identifier) || isHeldFilm(r.archiveIdentifier) || isHeldFilm(r.id));

/** Who keeps them. A guest session is not an account, and an account with no known date counts as new. */
export function keepsHeldFilms(who: { admin?: boolean; guest?: boolean; createdAt?: number } | null): boolean {
  if (!who) return false;
  if (who.admin) return true;
  return !who.guest && Number.isFinite(who.createdAt) && who.createdAt! > 0 && who.createdAt! < HELD_FILMS_FROM;
}
