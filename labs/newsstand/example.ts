// Made-up outlets, people and stories for looking at the screens. None of it is real, and none of it is saved.
import type { Article } from '../../types';
import type { Periodical, PeriodicalIssue, PeriodicalKind } from '../../services/publication/types';
import type { PaperCard } from '../../services/museion/review';
const pic = (p: string) => `/public/${p}.jpg`, H = 3_600_000, now = Date.now();
export const PUBS: Periodical[] = ([
  ['ledger', 'The Riverside Ledger', 'newspaper', 'Reporting on the river towns', 'broadsheet', ''], ['fallow', 'Fallow', 'magazine', 'A quarterly about land and the people on it', 'magazine', ''],
  ['relay', 'Relay', 'newspaper', 'Machines, and who they work for', 'daily', ''], ['porch', 'Porch Light', 'newsletter', 'One letter every Sunday about the block', 'letter', ''],
] as const).map(([id, name, kind, tagline, look, accent]) => ({
  id, name, kind: kind as PeriodicalKind, tagline, slug: id, ownerId: id === 'ledger' ? 'you' : 'other', tier: 'pro', frequency: 'monthly', access: 'FREE', editors: [], createdAt: now, updatedAt: now,
  sections: ['City', 'Schools', 'Work', 'Culture', 'Opinion'], printProductId: kind === 'magazine' ? 'magazine-letter-saddle' : 'newspaper-tabloid',
  staff: [{ uid: 'you', name: 'Sam Okafor', role: 'editor-in-chief' }, { uid: 'u2', name: 'Lena Brandt', role: 'managing-editor' }, { uid: 'u3', name: 'Marcus Webb', role: 'reporter' }, { name: 'Ines Duarte', role: 'design-editor' }],
  correctionsPolicy: 'We correct errors of fact promptly and in public. Corrections run with the story online and in the next print issue.', contactEmail: 'desk@example.com', publisherLegalName: `${name} Press`,
  site: { look, ...(accent ? { accent } : {}), about: `${name} is an example outlet made up for this test page.`, ...(id === 'ledger' ? { notice: 'Know something we should look into? Write to the city desk.' } : {}) },
}));
const S: [string, string, string, string, string][] = [
  ['The bridge that took nine years and three mayors', 'Every delay had a reason. Put together, the reasons tell a different story.', 'City', 'Marcus Webb', 'dossier/ford/recon/recon-rouge-1927'],
  ['A night on the last assembly line', 'The plant closes in March. The third shift is still making its numbers.', 'Work', 'Lena Brandt', 'dossier/ford/recon/recon-highland-line-workers'],
  ['What the orchard remembers', 'Four generations kept the same notebook. It turns out to be a climate record.', 'Culture', 'Ines Duarte', 'academia/cherry'],
  ['School board votes to keep all six libraries open', 'Parents packed the room for a third week.', 'Schools', 'Marcus Webb', ''],
  ['The people who still set type by hand', 'In a basement on Fourth Street, the ink never quite dries.', 'Culture', 'Sam Okafor', 'dossier/ford/recon/recon-independent-press'],
  ['Who owns the empty lots on Mercer Street?', 'We checked 212 deeds. Eleven names came up again and again.', 'City', 'Marcus Webb', 'dossier/ford/recon/recon-model-t-street'],
  ['Stop calling it a shortage', 'There are plenty of nurses. There are not enough jobs worth keeping.', 'Opinion', 'Priya Raman', ''],
  ['The forest came back on its own', 'Nobody planted it. Now three towns want to manage it.', 'Work', 'Lena Brandt', 'backdrops/forest-01'],
  ['A teacher, a bus and 40 miles of gravel', 'The route takes two hours each way. She has not missed a day.', 'Schools', 'Ines Duarte', 'academia/baobab'],
  ['Where the trams used to run', 'The rails are still under the road, if you know where to look.', 'City', 'Sam Okafor', 'dossier/ford/recon/recon-ford-road-engine'],
  ['Letters: on the price of bread', 'Readers write back, at length.', 'Opinion', 'Readers', ''], ['An almanac for people who rent', 'What to plant when the garden is a windowsill.', 'Culture', 'Ines Duarte', 'academia/willow'],
];
export const ARTICLES: Article[] = PUBS.flatMap((p, n) => S.map(([title, subtitle, section, authorName, img], i) => ({
  id: `${p.id}-${i}`, title, subtitle, section, authorName, authorId: `a${i}`, coverImage: img ? pic(img) : undefined, blocks: [], timestamp: now - (i * 9 + n * 5) * H, publishedAt: now - (i * 9 + n * 5) * H, isPublic: true, likesCount: 0, commentsCount: 0, readTime: 4 + (i % 7), publicationId: p.id, status: 'PUBLISHED',
}) as Article)).sort((a, b) => a.timestamp - b.timestamp);
/** For the front page: one telling of each story. */
export const FRONT = [...S.keys()].map(i => ({ ...ARTICLES.find(a => a.id === `${PUBS[i % 4].id}-${i}`)!, publishedAt: now - i * 9 * H }));
const issue = (pub: string, number: number, i: number, coverLine: string, status: PeriodicalIssue['status'] = 'published'): PeriodicalIssue => { const p = PUBS.find(x => x.id === pub)!, d = new Date(now + (status === 'published' ? -number * 9 : 26) * 24 * H); return {
  id: `iss_${pub}_${number}`, ownerId: p.ownerId, publicationId: pub, publicationName: p.name, tier: 'pro', kind: p.kind!, volume: 2, number, date: d.toISOString().slice(0, 10), coverLine, status, flatplan: [], approvals: [], staffUids: ['you'], isPublic: true, createdAt: now, updatedAt: now,
  stories: S.slice(i, i + 4).map(([headline, dek, section, byline, img], k) => ({ id: `ar:${pub}-${i + k}`, source: 'article', headline, dek, byline, body: `${dek} ${'This is example text, standing in for a story. '.repeat(40)}`, section: section === 'City' ? 'News' : 'Features', approved: true, imageUrl: img ? pic(img) : undefined })),
}; };
export const ISSUES = [issue('fallow', 3, 2, 'What the orchard remembers'), issue('ledger', 7, 0, 'Nine years, three mayors'), issue('relay', 12, 1, 'The last line'), issue('porch', 31, 8, 'Forty miles of gravel'), issue('ledger', 6, 5, 'Who owns Mercer Street?'), issue('fallow', 2, 7, 'The forest came back'), issue('ledger', 8, 3, 'The library vote', 'planning')];
const st = (label: string, stage: string) => ({ label, stage }) as PaperCard['standing'];
export const PAPERS = ([['Sleep and shift work in river-town factories', 'medicine', 'PAPER', 'R. Adeyemi', st('Reviewed by three people', 'REVIEWED')], ['Low-cost sensors for tracking nitrate in small streams', 'environment', 'PREPRINT', 'T. Lindqvist', st('In review', 'IN_REVIEW')], ['We tried to repeat the 2019 seed study and could not', 'biology', 'REPLICATION', 'M. Castellano', st('Waiting for a first review', 'WAITING')]] as const).map(([title, discipline, kind, authorName, standing], i) => ({ id: `p${i}`, title, discipline, kind, authorName, updatedAt: now - i * 40 * H, versions: 1, hasData: true, standing, mine: false }) as PaperCard);
