import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Shared MobileBrowseChrome exports touch-safe primitives using Plajah DS tokens', () => {
  const src = read('components/ui/MobileBrowseChrome.tsx');
  assert.match(src, /export const MobileBrowseShell/);
  assert.match(src, /export const MobileCollapsibleSearch/);
  assert.match(src, /export const MobileTouchPill/);
  assert.match(src, /min-w-0 w-full overflow-x-hidden pb-28 sm:pb-24/);
  assert.match(src, /min-w-\[44px\] min-h-\[44px\]/);
  assert.match(src, /var\(--pj-grad-brand/);
  assert.match(src, /var\(--pj-text-muted/);
});

test('Reello VideoTab preserves Claude Live/Replays split intact', () => {
  const src = read('components/VideoTab.tsx');
  assert.match(src, /import \{ isFeedLive \} from '\.\.\/services\/liveFeedLiveness';/);
  assert.match(src, /const \[allLiveFeeds, setLiveFeeds\] = useState<LiveFeed\[\]>\(\[\]\);/);
  assert.match(src, /const \[liveTick, setLiveTick\] = useState\(0\);/);
  assert.match(src, /const liveFeeds = useMemo\(\(\) => allLiveFeeds\.filter\(f => isFeedLive\(f as any\)\), \[allLiveFeeds, liveTick\]\);/);
  assert.match(src, /const replayFeeds = useMemo\(/);
  assert.match(src, /const LiveFeedCard: React\.FC<\{ feed: LiveFeed; onSelect: \(\) => void; replay\?: boolean \}>/);
  assert.match(src, /Live replays/);
  assert.match(src, /\{replay \? 'Watch replay' : 'Watch Live'\}/);
});

test('Reello mobile layout enforces overflow safety, 44px targets, responsive Shorts, and readable labels', () => {
  const videoTab = read('components/VideoTab.tsx');
  const homeTop = read('components/reello/ReelloHomeTop.tsx');
  const discovery = read('components/reello/ReelloDiscoverySections.tsx');
  const watchLater = read('components/reello/WatchLaterButton.tsx');
  const sounds = read('components/reello/SoundsRail.tsx');
  const player = read('components/reello/ReelloUniversalVideoPlayer.tsx');

  // Both classic and mode-first shells prevent horizontal overflow & reserve bottom clearance
  assert.match(videoTab, /flex-1 min-h-0 min-w-0 w-full overflow-x-hidden flex flex-col/);
  assert.match(videoTab, /flex-1 min-h-0 min-w-0 w-full overflow-x-hidden pb-28 sm:pb-24/);
  assert.match(videoTab, /MobileCollapsibleSearch/);

  // Shorts viewer no longer uses fixed 380x680 that overflows 390px screens
  assert.doesNotMatch(videoTab, /style=\{\{\s*width:\s*380,\s*height:\s*680/);
  assert.match(videoTab, /w-full max-w-\[380px\] aspect-\[9\/16\]/);

  // Mobile bottom nav has safe area padding and readable >=11px labels (no text-[7px] in nav)
  assert.match(videoTab, /pb-\[max\(0\.5rem,env\(safe-area-inset-bottom\)\)\]/);
  assert.doesNotMatch(videoTab, /text-\[7px\] font-black uppercase tracking-widest">\{item\.label\}/);

  // Card action buttons & WatchLater are touch-visible on mobile with 44px targets
  assert.match(videoTab, /min-w-\[44px\] min-h-\[44px\]/);
  assert.match(videoTab, /opacity-100 sm:opacity-0 sm:group-hover:opacity-100/);
  assert.match(watchLater, /min-w-\[44px\] min-h-\[44px\]/);
  assert.match(watchLater, /opacity-100 sm:opacity-0 sm:group-hover:opacity-100/);

  // ReelloHomeTop, Discovery, SoundsRail & UniversalVideoPlayer eliminate 7-9px micro text in primary UI
  assert.doesNotMatch(homeTop, /text-\[[789]px\]/);
  assert.match(homeTop, /min-h-\[44px\]/);
  assert.doesNotMatch(discovery, /text-\[[789]px\]/);
  assert.match(discovery, /grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4/);
  assert.doesNotMatch(sounds, /text-\[[789]px\]/);
  assert.match(player, /min-w-\[48px\] min-h-\[48px\]/);
  assert.match(player, /text-\[11px\] font-bold text-white\/85 leading-none">Like</);
});

test('Cinema MoviesTVView enforces mobile hero height, 44px header/card controls, and readable metadata', () => {
  const src = read('components/MoviesTVView.tsx');

  // Root wrapper prevents horizontal overflow and keeps safe bottom clearance
  assert.match(src, /min-h-screen min-w-0 w-full bg-\[#131314\] text-white overflow-x-hidden pb-32 sm:pb-28/);

  // Sticky TaleoTabNav doesn't overflow on narrow viewports
  assert.match(src, /sticky top-16 z-40 w-full min-w-0/);

  // Fixed header back & search buttons are 44px touch targets
  assert.match(src, /aria-label="Back" className="tap min-w-\[44px\] min-h-\[44px\]/);
  assert.match(src, /aria-label="Search cinema" className="tap min-w-\[44px\] min-h-\[44px\]/);

  // Hero height bounded on mobile & arrows hidden on narrow phones
  assert.match(src, /min-h-\[460px\] h-\[68svh\] sm:h-\[78vh\]/);
  assert.match(src, /hidden sm:flex absolute left-3 top-1\/2/);

  // SectionHeader, RatingBadge, PosterCard no longer render 6.5px-9px micro text
  const sectionHeaderBlock = src.slice(src.indexOf('const SectionHeader'), src.indexOf('const MATURE_RATINGS'));
  assert.doesNotMatch(sectionHeaderBlock, /text-\[[6789]px\]/);

  const ratingBadgeBlock = src.slice(src.indexOf('const RatingBadge'), src.indexOf('const PosterCard'));
  assert.doesNotMatch(ratingBadgeBlock, /text-\[[6789]px\]/);

  const posterCardBlock = src.slice(src.indexOf('const PosterCard'), src.indexOf('const HomeView'));
  assert.doesNotMatch(posterCardBlock, /text-\[(6\.5|7|8|9)px\]/);

  // Critically acclaimed grid collapses to 1-col on phones, 2-col on sm, 3-col on foldable md
  assert.match(src, /grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4/);

  // Continue Watching & Watchlist remove buttons are touch-accessible on mobile
  assert.match(src, /aria-label="Remove from Continue Watching"[\s\S]{0,220}min-w-\[44px\] min-h-\[44px\][\s\S]{0,220}opacity-100 sm:opacity-0/);
  assert.match(src, /aria-label="Remove from Watchlist"[\s\S]{0,260}min-w-\[44px\] min-h-\[44px\][\s\S]{0,220}opacity-100 sm:opacity-0/);
});

test('Lorea BookTab enforces overflow safety, 44px touch controls, stacked phone book stage, and legible labels', () => {
  const src = read('components/BookTab.tsx');

  // Both WritersDesk and main Lorea landing root enforce min-w-0, overflow-x-hidden, and bottom clearance
  assert.match(src, /flex-1 min-w-0 w-full overflow-x-hidden pb-32 sm:pb-28/);
  assert.match(src, /lorea-landing-root relative min-w-0 w-full overflow-x-hidden flex-1 pb-32 sm:pb-28/);

  // Scoped CSS touch target floors
  assert.match(src, /\.lorea-landing-root \.playbtn\{[^}]*width:44px;height:44px/);
  assert.match(src, /\.lorea-landing-root \.turnbtn\{[^}]*min-height:44px/);
  assert.match(src, /\.lorea-landing-root \.pills button\{[^}]*min-height:44px/);
  assert.match(src, /\.lorea-landing-root \.arrows button\{width:44px;height:44px/);
  assert.match(src, /\.lorea-landing-root \.rdrfoot button\{width:44px;height:44px/);
  assert.match(src, /\.lorea-landing-root \.dir\{min-height:44px/);

  // Phone layout fixes stacked 3D book clipping and wraps player bar
  assert.match(src, /\.lorea-landing-root \.bk\{aspect-ratio:auto\}/);
  assert.match(src, /\.lorea-landing-root \.base\{position:relative;grid-template-columns:1fr/);
  assert.match(src, /\.lorea-landing-root \.player\{[^}]*flex-wrap:wrap/);

  // No 9px pill override on phones, no sub-10px Tailwind micro text, & overflow-safe doors grid
  assert.doesNotMatch(src, /\.pills button\{[^}]*font-size:9px/);
  assert.doesNotMatch(src, /text-\[[6789](\.[0-9]+)?px\]/);
  assert.match(src, /minmax\(min\(100%,250px\),1fr\)/);

  // Pantheon spotlight controls use 44px touch targets on phones
  assert.match(src, /min-w-\[44px\] min-h-\[44px\][\s\S]{0,280}aria-label="Previous Master"/);
  assert.match(src, /min-w-\[44px\] min-h-\[44px\][\s\S]{0,280}aria-label="Next Master"/);
});

test('Elevate components enforce overflow safety, bottom clearance, 44px targets, and clean phone stacking', () => {
  const vellum = read('components/elevate/vellum.tsx');
  const typeTabs = read('components/elevate/ElevateTypeTabs.tsx');
  const memberHub = read('components/elevate/ChurchMemberHub.tsx');
  const gateway = read('components/elevate/ElevateGateway.tsx');
  const ops = read('components/elevate/ElevateOps.tsx');
  const pillar = read('components/elevate/ElevateScopePillar.tsx');
  const shelves = read('components/elevate/OrgMediaShelves.tsx');
  const newsRail = read('components/elevate/OrgNewsRail.tsx');

  // EvScope guards horizontal overflow and clears bottom dock
  assert.match(vellum, /ev-scope min-w-0 w-full overflow-x-hidden pb-28 sm:pb-20/);
  assert.match(vellum, /minmax\(min\(100%, 280px\), 1fr\)/);
  assert.match(vellum, /minmax\(min\(100%, 145px\), 1fr\)/);
  assert.match(vellum, /min-w-\[44px\] min-h-\[44px\]/);

  // ElevateTypeTabs keeps 44px tabs, 11px eyebrows, and bottom clearance
  assert.match(typeTabs, /min-h-\[44px\] h-11 sm:h-12/);
  assert.match(typeTabs, /pb-28 sm:pb-24/);
  assert.doesNotMatch(typeTabs, /text-\[[789]px\]/);

  // ChurchMemberHub uses responsive 1-col -> lg 2-col grid and safe sticky offset
  assert.match(memberHub, /my-2 min-w-0 w-full overflow-x-hidden pb-28 sm:pb-20/);
  assert.match(memberHub, /sticky top-\[92px\] sm:top-\[52px\]/);
  assert.match(memberHub, /grid-cols-1 \$\{homeOn \? 'lg:grid-cols-\[minmax\(0,1fr\)_380px\]' : ''\}/);
  assert.doesNotMatch(memberHub, /text-\[[789]px\]/);
  assert.doesNotMatch(memberHub, /text-\[9\.5px\]/);

  // ElevateGateway renders as mobile bottom sheet with stacked form grids & 44px targets
  assert.match(gateway, /items-end sm:items-center/);
  assert.match(gateway, /min-h-\[48px\]/);
  assert.match(gateway, /grid-cols-1 sm:grid-cols-3 gap-2/);
  assert.doesNotMatch(gateway, /text-\[[789]px\]/);

  // ElevateOps prevents overflow, reserves bottom clearance, and keeps 44px+ targets
  assert.match(ops, /min-w-0 w-full overflow-x-hidden bg-\[#0b0214\]/);
  assert.match(ops, /pb-28 sm:pb-24/);
  assert.match(ops, /min-h-\[48px\]/);
  assert.doesNotMatch(ops, /text-\[[789]px\]/);

  // Pillar, shelves, and news rail meet touch & typography baselines
  assert.match(pillar, /min-h-\[44px\]/);
  assert.doesNotMatch(shelves, /text-\[[789]px\]/);
  assert.match(shelves, /no-scrollbar/);
  assert.match(newsRail, /overflow-x-hidden/);
  assert.match(newsRail, /min-w-\[28px\] min-h-\[28px\]/);
});
