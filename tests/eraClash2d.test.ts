import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const HTML_PATH = path.resolve(process.cwd(), 'public/games/era-clash/index.html');
const RIG_PATH = path.resolve(process.cwd(), 'public/games/era-clash/rig2d.js');

function extractInlineScripts(html: string): string[] {
  const out: string[] = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[1].trim()) out.push(m[1]);
  }
  return out;
}

test('era-clash 2d HTML inline scripts parse with valid syntax', () => {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const scripts = extractInlineScripts(html);
  assert.ok(scripts.length >= 1, 'Expected inline script block in era-clash/index.html');
  for (let i = 0; i < scripts.length; i++) {
    assert.doesNotThrow(() => new vm.Script(scripts[i], { filename: `era-clash-inline-${i}.js` }));
  }
});

test('era-clash 2d rig2d parses cleanly and all 15 warriors define unique fighting styles and signature moves', () => {
  const rigSrc = fs.readFileSync(RIG_PATH, 'utf8');
  assert.doesNotThrow(() => new vm.Script(rigSrc, { filename: 'rig2d.js' }));

  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const expectedIds = [
    'samurai', 'viking', 'knight', 'jaguar', 'monk', 'gladiator',
    'shaka', 'nzinga', 'amanirenas', 'lapulapu', 'hangtuah',
    'naresuan', 'tecumseh', 'lautaro', 'zumbi',
  ];

  // Extract SIG_STYLES literal safely and verify every character has distinct moves + valid frame data
  const m = html.match(/var\s+SIG_STYLES\s*=\s*(\{[\s\S]*?\n\s{4}\});/);
  assert.ok(m, 'SIG_STYLES block must be present in public/games/era-clash/index.html');
  const sigStyles = vm.runInNewContext(`(${m[1]})`) as Record<string, {
    styleName: string;
    passiveDesc: string;
    exName: string;
    slots: Record<string, { id: string; base: string; name: string; dmg: number; startup: number; active: number; recovery: number; range: number }>;
  }>;

  const seenMoveIds = new Set<string>();
  for (const id of expectedIds) {
    const entry = sigStyles[id];
    assert.ok(entry, `Missing SIG_STYLES entry for ${id}`);
    assert.ok(entry.styleName.length > 4, `${id} styleName should be populated`);
    assert.ok(entry.exName.length > 3, `${id} exName should be populated`);
    const slots = Object.values(entry.slots);
    assert.ok(slots.length >= 2, `${id} must have at least 2 signature special slots`);
    for (const sp of slots) {
      assert.ok(!seenMoveIds.has(sp.id), `Duplicate signature move id ${sp.id}`);
      seenMoveIds.add(sp.id);
      assert.ok(sp.dmg > 0 && sp.startup > 0 && sp.active > 0 && sp.recovery > 0 && sp.range > 80);
    }
  }
});

test('era-clash 2d: every signature move has its own choreography, every warrior their own throws and stance', () => {
  const dir = path.resolve(process.cwd(), 'public/games/era-clash');
  const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
  for (const f of ['motion2d.js', 'rig2d.js', 'arts2d.js', 'fx2d.js', 'arena25.js', 'netplay.js', 'training.js']) {
    assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }));
  }
  const box: any = { window: {} };
  vm.runInNewContext(read('motion2d.js'), box);
  const motion = box.window.EraMotion;
  const html = read('index.html');
  const sig = vm.runInNewContext(`(${html.match(/var\s+SIG_STYLES\s*=\s*(\{[\s\S]*?\n\s{4}\});/)![1]})`) as Record<string, any>;
  const stances = new Set<string>();
  for (const id of Object.keys(sig)) {
    for (const sp of Object.values<any>(sig[id].slots)) assert.ok(motion.MOVES[sp.id], `${id}: ${sp.id} has no animation of its own`);
    assert.ok(motion.THROWS[id], `${id} has no throws`);
    stances.add(JSON.stringify(motion.STANCE[id]));
  }
  assert.equal(stances.size, Object.keys(sig).length, 'two warriors share a stance');
  // new moves must be registered before netplay marks the static tables, and the arena wraps the finished renderer
  const order = ['motion2d.js', 'rig2d.js', 'arts2d.js', 'netplay.js', 'training.js', 'fx2d.js', 'arena25.js'].map((f) => html.indexOf(`<script src="${f}"`));
  assert.ok(order.every((p, i) => p > 0 && (i === 0 || p > order[i - 1])), 'script order');
});

test('era-clash 2d: the fight never depends on which side of the wire it runs on', () => {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  // under rollback both machines run the whole fight; a role check in it is a desync (supers and brutalities once had one)
  for (const line of html.split('\n').filter((l) => /startCine\(att, def\)|var isBrutal/.test(l) && /net\.role/.test(l))) assert.match(line, /!net\.rb/);
});

test('era-clash Zumbi tale: missions fit the campaign format, and every film caption can be read in its time', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'public/games/era-clash/tale-zumbi.js'), 'utf8');
  const noop = () => undefined;
  const sandbox: any = { CAMPAIGNS: [], document: { createElement: () => ({ getContext: () => ({}) }) }, addEventListener: noop,
    showStory: noop, render: noop, startBrawl: noop, stepBrawl: noop, drawHazards: noop, drawCrowd: noop, drawBrawlHud: noop, finishBrawl: noop };
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);
  const tale = sandbox.CAMPAIGNS[0];
  assert.equal(tale.warrior, 'zumbi');
  assert.equal(tale.chapters.length, 4);
  for (const ch of tale.chapters) {
    assert.ok(ch.goal && ch.story.length === 2 && ch.foes.length >= 5, ch.title);
    for (const at of [0, 1, 2, 'won']) assert.ok(ch.beats.some((b: any) => b.at === at), `${ch.title}: no line at ${at}`);
  }
  for (const [i, shot] of sandbox.EraTale.FILM.entries()) {
    let end = 0;
    for (const [from, to, , words] of shot.caps) {
      assert.ok(from >= end && to <= shot.d, `shot ${i}: caption overlaps or outlasts the shot`);
      assert.ok(words.length / (to - from) <= 20, `shot ${i}: "${words}" is too fast to read`);
      end = to;
    }
  }
});
