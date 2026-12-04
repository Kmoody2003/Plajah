// Licence handling for content shown from the wger exercise API.
// wger text and images carry their own author and licence per item; CC BY and
// CC BY-SA require the author, the licence (with link) and a note of changes.

export interface WgerLicense { name: string; url: string; }

export interface WgerCredit {
  authors: string[];
  license: WgerLicense;
  sourceUrl: string;
  title?: string;
}

export interface WgerImage { url: string; credit: WgerCredit; }

export interface WgerText {
  name?: string;
  description: string;
  credit?: WgerCredit;
  changes?: string;
}

// Ids as returned by https://wger.de/api/v2/license/
const LICENSES: Record<number, WgerLicense> = {
  1: { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0/' },
  2: { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  3: { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  4: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  5: { name: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
};

const ENGLISH = 2;
const DESCRIPTION_LIMIT = 200;

const exercisePage = (id: number) => `https://wger.de/en/exercise/${id}/view`;

const names = (...values: unknown[]): string[] => [
  ...new Set(values.flat().map(v => String(v ?? '').trim()).filter(Boolean)),
];

const hostOf = (url: string): string => {
  try { return new URL(url).hostname; } catch { return ''; }
};

// An image that names some other website as its origin may have been copied
// from there, whatever licence the uploader picked. Only these are accepted.
const ORIGIN_HOSTS = ['commons.wikimedia.org', 'wger.de'];
const AUTHOR_PAGE_HOSTS = [...ORIGIN_HOSTS, 'www.flickr.com'];

// Authors that give nobody to credit, or point at a source of unknown rights.
const UNUSABLE_AUTHOR = /^(anonymous|unknown|gemini|chatgpt|dall-?e|midjourney)$|free-exercise-db/i;

const isShowableImage = (img: any): boolean => {
  const author = String(img?.license_author ?? '').trim();
  if (!img?.image || img.is_ai_generated || !LICENSES[img.license]) return false;
  if (!author || UNUSABLE_AUTHOR.test(author)) return false;
  const originsOk = [img.license_object_url, img.license_derivative_source_url]
    .every(u => !u || ORIGIN_HOSTS.includes(hostOf(u)));
  const authorPageOk = !img.license_author_url || AUTHOR_PAGE_HOSTS.includes(hostOf(img.license_author_url));
  return originsOk && authorPageOk;
};

/** The main image if it can be credited, otherwise the next one that can. */
export const pickWgerImage = (item: any): WgerImage | undefined => {
  const img = [...(item?.images ?? [])]
    .sort((a, b) => Number(b.is_main) - Number(a.is_main))
    .find(isShowableImage);
  if (!img) return undefined;
  return {
    url: img.image,
    credit: {
      authors: names(img.license_author, img.author_history),
      license: LICENSES[img.license],
      sourceUrl: img.license_object_url || exercisePage(item.id),
      title: img.license_title || undefined,
    },
  };
};

// Parses rather than regex-strips, so entities such as &amp; keep their character.
const toPlainText = (html: string): string => {
  const spaced = html.replace(/<\/(p|li|h\d|div)>|<br\s*\/?>/gi, '$& ');
  const text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '';
  return text.replace(/\s+/g, ' ').trim();
};

/** English name and description, with the credit for that translation. */
export const wgerText = (item: any): WgerText => {
  const t = item?.translations?.find((x: any) => x.language === ENGLISH);
  const license = t && LICENSES[t.license];
  // Without a known licence there are no terms to show the text under.
  if (!license) return { description: '' };

  const html = String(t.description ?? '');
  const full = toPlainText(html);
  const shortened = full.length > DESCRIPTION_LIMIT;
  const changes = [
    /<[a-z]/i.test(html) && 'formatting removed',
    shortened && 'shortened',
  ].filter(Boolean).join(', ');

  return {
    name: t.name,
    description: shortened ? `${full.slice(0, DESCRIPTION_LIMIT).trimEnd()}…` : full,
    credit: {
      authors: names(t.license_author, t.author_history),
      license,
      sourceUrl: t.license_object_url || exercisePage(item.id),
    },
    changes: full && changes ? changes : undefined,
  };
};
