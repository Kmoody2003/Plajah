// compactRules — shrinks the *compiled* size of a minified Firestore rules file without changing what
// it allows. Firebase enforces two hard limits per Firestore database:
//   • 256,000 compiled executable bytes (separate from the 256 KiB source cap minifyRules checks)
//   • ~500 functions declared in the same lexical scope ("Ruleset is too complex to compile")
//
// Every transform is a pure semantic equivalence (pure aliases, dead deny-only leaf pruning, sibling
// leaf match folding, lexical scope sinking/splitting, method canonicalization, and dense 1–2 char
// naming). `expandRules` + `allowSet` verify the compacted output matches the source grant-for-grant
// on every build (resolved full match path + atomic method + normalized condition).
//
// Transforms, in order:
//   0. Fold match tree: drop dead pure-deny leaf matches (when no ancestor recursive wildcard grants
//      anything), nest duplicate prefix subcollection matches (/users/{u}/sub -> inside /users/{u}),
//      and collapse identical sibling leaf matches into one `match /{c}/{d}` guarded by `c in [...]`.
//   1. AST idiom helpers: collapse high-frequency map/field/type checks (resource.data.k == uid/val,
//      request.resource.data.k == resource.data.k, affectedKeys().hasOnly/hasAny, optional/required
//      field type & length checks, .get(k, v)) into a small set of pure parameterized helpers.
//   2. Document path helpers: get/exists/getAfter/existsAfter(/databases/$(database)/documents/…)
//   3. Field getters, base aliases (cQ, cR, cUid, cDiff), and high-gain string literal helpers.
//   4. Single-match function sinking: move functions referenced by only one top-level match block
//      inside that match block to relieve top-level scope complexity.
//   5. Parameterized expression templates (templatize) for remaining repeated sub-expressions.
//   6. Service-scope splitting: lift generated pure helpers (no `database` / DB-dependent calls)
//      into `service cloud.firestore { … }` so functions split cleanly across two scopes.
//   7. Allow canonicalization: merge identical conditions per block, drop `if false`, collapse
//      `create, update, delete` -> `write` and `get, list` -> `read`.
//   8. Dense 1–2 char identifier renaming (`[a-zA-Z]`) for functions, plus lexically-reused 1-char
//      names for match wildcards and function parameters.
//
// The readable firestore.rules is never touched; only the deploy artifact is compacted.

import { parseExpr, print, weight, walk } from './rulesExpr.mjs';

const KEYWORDS = new Set([
  'rules_version', 'service', 'match', 'allow', 'if', 'function', 'return', 'let', 'true', 'false', 'null',
  'in', 'is', 'request', 'resource', 'database', 'math', 'timestamp', 'duration', 'latlng', 'hashing', 'path',
  'debug', 'int', 'float', 'string', 'bool', 'bytes', 'list', 'map', 'number', 'constraint', 'get', 'exists',
  'getAfter', 'existsAfter', 'cloud', 'firestore', 'read', 'write', 'create', 'update', 'delete', 'list',
  'documents', 'databases',
]);
const RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'do', 'else', 'enum', 'export', 'extends',
  'finally', 'for', 'if', 'import', 'in', 'instanceof', 'is', 'let', 'new', 'return', 'super', 'switch', 'this',
  'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'implements', 'interface', 'package',
  'private', 'protected', 'public', 'static', 'await', 'async', 'of', 'fn', 'func', 'def', 'del', 'not',
  'and', 'or', 'as', 'from', 'end', 'nil', 'now', 'size', 'at', 'by', 'on', 'no', 'to',
]);
const GLOBALS = new Set([
  'request', 'resource', 'database', 'true', 'false', 'null', 'string', 'int', 'float', 'bool', 'bytes',
  'list', 'map', 'number', 'timestamp', 'duration', 'path', 'latlng', 'constraint', 'math', 'hashing',
]);
const ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

// ── tokenizer: keeps the whitespace before each token so output preserves line structure ───────────
function tokenize(src) {
  const toks = [];
  let i = 0, ws = '';
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { ws += c; i++; continue; }
    let j = i + 1, kind = 'p';
    if (c === '"' || c === "'") {
      kind = 's';
      while (j < n && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      j++;
    } else if (/[A-Za-z_]/.test(c)) {
      kind = 'id';
      while (j < n && /\w/.test(src[j])) j++;
    } else if (/\d/.test(c)) {
      kind = 'n';
      while (j < n && /[\d.]/.test(src[j])) j++;
    } else {
      const two = src.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) j = i + 2;
    }
    toks.push({ ws, t: src.slice(i, j), k: kind });
    ws = ''; i = j;
  }
  return { toks, tail: ws };
}
const emit = ({ toks, tail }) => toks.map(x => x.ws + x.t).join('') + tail;
const T = (t, ws = '') => ({ ws, t, k: /^[A-Za-z_]/.test(t) ? 'id' : /^["']/.test(t) ? 's' : /^\d/.test(t) ? 'n' : 'p' });

function seqAt(toks, i, words) {
  for (let k = 0; k < words.length; k++) if (!toks[i + k] || toks[i + k].t !== words[k]) return false;
  return true;
}
const prevIs = (toks, i, t) => i > 0 && toks[i - 1].t === t;
function closeDelim(toks, open, o = '(', c = ')') {
  let d = 0;
  for (let k = open; k < toks.length; k++) {
    if (toks[k].t === o) d++;
    else if (toks[k].t === c) { d--; if (d === 0) return k; }
  }
  return -1;
}
const closeParen = (toks, open) => closeDelim(toks, open, '(', ')');

function findBlockOpen(toks, matchIdx) {
  for (let j = matchIdx + 1; j < toks.length; j++) {
    if (toks[j].t === '{' && toks[j - 1]?.t === '/') {
      while (j < toks.length && toks[j].t !== '}') j++;
      continue;
    }
    if (toks[j].t === '{') return j;
  }
  return -1;
}

const RRD = ['request', '.', 'resource', '.', 'data'];
const RD = ['resource', '.', 'data'];
const UID = ['request', '.', 'auth', '.', 'uid'];
const DIFF = ['request', '.', 'resource', '.', 'data', '.', 'diff', '(', 'resource', '.', 'data', ')', '.', 'affectedKeys', '(', ')'];
const PATH = ['/', 'databases', '/', '$', '(', 'database', ')', '/', 'documents', '/'];

const DEFAULTS = { maxTemplates: 130, maxParams: 2, minGetterUses: 8, minLitGain: 45 };

// ── Pass 0: structural match-tree folding (pure-deny leaf drop, prefix nesting, sibling folding) ───
function parsePathSegs(toks, start, end) {
  // Parse `/seg1/seg2/...` between `match` and `{` into segment objects: { lit } | { wild, recursive }
  const segs = [];
  let i = start;
  while (i < end) {
    if (toks[i].t === '/') { i++; continue; }
    if (toks[i].t === '{') {
      const close = closeDelim(toks, i, '{', '}');
      if (close < 0 || close >= end) return null;
      const inner = toks.slice(i + 1, close).map(x => x.t).join('');
      const rec = inner.endsWith('=**');
      const name = rec ? inner.slice(0, -3) : inner;
      segs.push({ wild: name, recursive: rec });
      i = close + 1;
      continue;
    }
    // Literal segment can contain hyphens (tokenized as id, '-', id, ...)
    let lit = '';
    while (i < end && toks[i].t !== '/' && toks[i].t !== '{') { lit += toks[i].t; i++; }
    if (lit) segs.push({ lit });
  }
  return segs;
}

function fmtSegs(segs) {
  return segs.map(s => '/' + (s.wild ? `{${s.wild}${s.recursive ? '=**' : ''}}` : s.lit)).join('');
}

function parseStatements(toks, start, end) {
  // Split a block's direct children into [{ kind: 'match'|'function'|'allow'|'other', ... }]
  const items = [];
  let i = start;
  while (i < end) {
    const t = toks[i].t;
    if (t === 'match') {
      const open = findBlockOpen(toks, i);
      if (open < 0 || open >= end) break;
      const close = closeDelim(toks, open, '{', '}');
      if (close < 0 || close >= end) break;
      const segs = parsePathSegs(toks, i + 1, open);
      const children = parseStatements(toks, open + 1, close);
      items.push({ kind: 'match', segs, children, toks: toks.slice(i, close + 1) });
      i = close + 1;
    } else if (t === 'function') {
      let open = i;
      while (open < end && toks[open].t !== '{') open++;
      const close = closeDelim(toks, open, '{', '}');
      if (close < 0 || close >= end) break;
      items.push({ kind: 'function', name: toks[i + 1]?.t || '', toks: toks.slice(i, close + 1) });
      i = close + 1;
    } else if (t === 'allow') {
      let j = i;
      let d = 0;
      for (; j < end; j++) {
        const x = toks[j].t;
        if (x === '(' || x === '[' || x === '{') d++;
        else if (x === ')' || x === ']' || x === '}') d--;
        else if (x === ';' && d === 0) break;
      }
      const slice = toks.slice(i, j + 1);
      const colon = slice.findIndex(x => x.t === ':');
      const methods = colon > 0 ? slice.slice(1, colon).filter(x => x.k === 'id').map(x => x.t) : [];
      const isIf = colon > 0 && slice[colon + 1]?.t === 'if';
      const cond = isIf ? slice.slice(colon + 2, -1) : null;
      items.push({ kind: 'allow', methods, cond, toks: slice });
      i = j + 1;
    } else {
      items.push({ kind: 'other', toks: [toks[i]] });
      i++;
    }
  }
  return items;
}

function renameTokensInNode(toks, from, to) {
  if (from === to) return toks;
  return toks.map((x, i) => (
    x.k === 'id' && x.t === from && !prevIs(toks, i, '.') && !prevIs(toks, i, '/') && toks[i + 1]?.t !== '('
      ? { ...x, t: to } : x
  ));
}

function emitNode(node) {
  if (node.kind === 'match') {
    const inner = node.children.map(emitNode).join('\n');
    return `\nmatch ${fmtSegs(node.segs)} {\n${inner}\n}`;
  }
  return '\n' + node.toks.map((x, i) => (i === 0 ? x.t : x.ws + x.t)).join('');
}

function hasLiveAllow(items) {
  return items.some(it => it.kind === 'allow' && (!it.cond || it.cond.map(x => x.t).join(' ') !== 'false'));
}

function foldMatchTree(toks, foldMeta, opts = {}) {
  const anchor = toks.findIndex((x, i) => x.t === 'match' && seqAt(toks, i + 1, ['/', 'databases', '/', '{', 'database', '}', '/', 'documents', '{']));
  if (anchor < 0) return toks;
  const open = anchor + 9;
  const close = closeDelim(toks, open, '{', '}');
  if (close < 0) return toks;

  const rootChildren = parseStatements(toks, open + 1, close);
  const allIds = new Set(toks.filter(x => x.k === 'id').map(x => x.t));
  let foldSeq = 0;
  const freshWild = (p) => { let s = `${p}${++foldSeq}`; while (allIds.has(s)) s = `${p}${++foldSeq}`; allIds.add(s); return s; };

  function processBlock(children, ancestorHasRecursiveAllow, isTopLevel) {
    // 1. Recursively process nested match blocks; drop dead pure-deny leaf matches when safe.
    let list = [];
    for (const it of children) {
      if (it.kind !== 'match') { list.push(it); continue; }
      const segsHaveRec = it.segs && it.segs.some(s => s.recursive);
      const childAncestorRec = ancestorHasRecursiveAllow || (segsHaveRec && hasLiveAllow(it.children));
      it.children = processBlock(it.children, childAncestorRec, false);
      const hasSubMatch = it.children.some(c => c.kind === 'match');
      const hasFn = it.children.some(c => c.kind === 'function');
      if (!hasSubMatch && !hasFn && !hasLiveAllow(it.children) && !ancestorHasRecursiveAllow) {
        foldMeta.droppedDeny++;
        continue;
      }
      list.push(it);
    }

    // 2. At top-level, nest `/P/{w}/rest...` into an existing top-level `/P/{w0}` when safe.
    if (isTopLevel) {
      const singleParents = new Map(); // lit -> match node
      for (const it of list) {
        if (it.kind === 'match' && it.segs?.length === 2 && it.segs[0].lit && it.segs[1].wild && !it.segs[1].recursive) {
          if (!singleParents.has(it.segs[0].lit)) singleParents.set(it.segs[0].lit, it);
        }
      }
      const parentLocalFns = new Map();
      for (const [lit, p] of singleParents) {
        parentLocalFns.set(lit, new Set(p.children.filter(c => c.kind === 'function').map(c => c.name)));
      }
      const next = [];
      for (const it of list) {
        if (it.kind === 'match' && it.segs?.length > 2 && it.segs[0].lit && it.segs[1].wild && !it.segs[1].recursive && singleParents.has(it.segs[0].lit)) {
          const parent = singleParents.get(it.segs[0].lit);
          const localFns = parentLocalFns.get(it.segs[0].lit);
          const subText = emitNode(it);
          const subToks = tokenize(subText).toks;
          // Never nest if the sub-block calls a function name that the parent block locally shadows,
          // or declares a wildcard colliding with the parent's wildcard.
          const shadowsFn = subToks.some((x, k) => x.k === 'id' && localFns.has(x.t) && subToks[k + 1]?.t === '(' && !prevIs(subToks, k, '.'));
          const pWild = parent.segs[1].wild;
          const myWild = it.segs[1].wild;
          const restWilds = new Set(it.segs.slice(2).filter(s => s.wild).map(s => s.wild));
          const wildClash = restWilds.has(pWild) || (myWild !== pWild && subToks.some(x => x.k === 'id' && x.t === pWild));
          if (!shadowsFn && !wildClash) {
            const renamed = myWild === pWild ? it : (() => {
              const rToks = renameTokensInNode(tokenize(emitNode({ ...it, segs: it.segs.slice(2) })).toks, myWild, pWild);
              return parseStatements(rToks, 0, rToks.length)[0];
            })();
            if (renamed && renamed.kind === 'match') {
              renamed.segs = it.segs.slice(2);
              parent.children.push(renamed);
              foldMeta.nested++;
              continue;
            }
          }
        }
        next.push(it);
      }
      list = next;
      // Re-run leaf sibling folding inside any parent that gained nested subcollections!
      for (const p of singleParents.values()) {
        p.children = foldIdenticalLeaves(p.children, freshWild, foldMeta);
      }
    }

    // 3. Fold identical 2-segment leaf matches `match /lit/{doc} { allow ... }` into one `match /{c}/{d}`!
    if (!opts.noFoldSiblings) {
      list = foldIdenticalLeaves(list, freshWild, foldMeta);
    }
    return list;
  }

  const folded = processBlock(rootChildren, false, true);
  const newBody = folded.map(emitNode).join('');
  const bodyToks = tokenize(newBody).toks;
  return [...toks.slice(0, open + 1), ...bodyToks, ...toks.slice(close)];
}

function foldIdenticalLeaves(list, freshWild, foldMeta) {
  const groups = new Map();
  const rest = [];
  for (const it of list) {
    const isSimpleLeaf = it.kind === 'match'
      && it.segs?.length === 2
      && it.segs[0].lit && /^[A-Za-z0-9_-]+$/.test(it.segs[0].lit)
      && it.segs[1].wild && !it.segs[1].recursive
      && it.children.every(c => c.kind === 'allow' && c.cond);
    if (!isSimpleLeaf) { rest.push(it); continue; }
    const docW = it.segs[1].wild;
    // Canonicalize allows (drop false, sort grants so allow order doesn't prevent folding)
    const grants = [];
    for (const a of it.children) {
      const condToks = renameTokensInNode(a.cond, docW, '__DOC__');
      const cStr = condToks.map(x => x.t).join(' ');
      if (cStr === 'false') continue;
      grants.push(`${[...a.methods].sort().join(',')}:${cStr}`);
    }
    if (!grants.length) { rest.push(it); continue; }
    const key = [...grants].sort().join('||');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }

  const mergedAllows = [];
  const colW = freshWild('cCol');
  const docW = freshWild('cDoc');
  for (const [, arr] of groups) {
    if (arr.length < 2) { rest.push(arr[0]); continue; }
    const cols = arr.map(x => `'${x.segs[0].lit}'`).join(', ');
    const sample = arr[0];
    const sampleW = sample.segs[1].wild;
    for (const a of sample.children) {
      const cToks = renameTokensInNode(a.cond, sampleW, docW);
      const cRaw = cToks.map((x, i) => (i === 0 ? x.t : x.ws + x.t)).join('');
      const cTrim = cToks.map(x => x.t).join(' ');
      if (cTrim === 'false') continue;
      const condText = cTrim === 'true'
        ? `${colW} in [${cols}]`
        : `${colW} in [${cols}] && (${cRaw})`;
      const stmt = `allow ${a.methods.join(', ')}: if ${condText};`;
      const parsed = parseStatements(tokenize(stmt).toks, 0, tokenize(stmt).toks.length)[0];
      mergedAllows.push(parsed);
    }
    foldMeta.foldedCols += arr.length;
    foldMeta.foldedGroups++;
  }
  if (mergedAllows.length) {
    rest.push({ kind: 'match', segs: [{ wild: colW, recursive: false }, { wild: docW, recursive: false }], children: mergedAllows });
  }
  return rest;
}

// ── expression spans helper ───────────────────────────────────────────────────────────────────────
function exprSpans(toks) {
  const spans = [];
  const nestedFns = new Set();
  let depth = 0, docDepth = -1;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i].t;
    if (t === 'match' && seqAt(toks, i + 1, ['/', 'databases', '/', '{', 'database', '}', '/', 'documents', '{'])) docDepth = depth + 1;
    if (t === 'function' && toks[i + 1]?.k === 'id' && docDepth > 0 && depth > docDepth) nestedFns.add(toks[i + 1].t);
    if (t === '{') depth++;
    else if (t === '}') depth--;
    if (docDepth < 0 || depth < docDepth) continue;
    let start = -1;
    if (t === 'if') { let k = i - 1; while (k >= 0 && toks[k].t !== 'allow' && toks[k].t !== ';' && toks[k].t !== '{' && toks[k].t !== '}') k--; if (k >= 0 && toks[k].t === 'allow') start = i + 1; }
    if (t === 'return') start = i + 1;
    if (start < 0) continue;
    let d = 0, k = start;
    for (; k < toks.length; k++) {
      const x = toks[k].t;
      if (x === '(' || x === '[' || x === '{') d++;
      else if (x === ')' || x === ']' || x === '}') d--;
      else if (x === ';' && d === 0) break;
    }
    spans.push([start, k]);
  }
  return { spans, nestedFns };
}

// ── Pass 1: AST idiom collapsing into pure parameterized helpers ──────────────────────────────────
const isPureId = (n) => n && n.type === 'id' && !KEYWORDS.has(n.t);
const isStrLit = (n) => n && n.type === 'lit' && /^['"]/.test(n.t);
const isNumLit = (n) => n && n.type === 'lit' && /^\d/.test(n.t);
const isBoolNullLit = (n) => n && n.type === 'id' && (n.t === 'true' || n.t === 'false' || n.t === 'null');
const isPureAtom = (n) => isPureId(n) || isStrLit(n) || isNumLit(n) || isBoolNullLit(n);
const unwrap = (n) => (n && n.type === 'group' ? unwrap(n.e) : n);
const isChain = (n, parts) => {
  for (let i = parts.length - 1; i >= 1; i--) {
    if (!n || n.type !== 'member' || n.name !== parts[i]) return false;
    n = n.e;
  }
  return !!n && n.type === 'id' && n.t === parts[0];
};
const isReqData = (n) => isChain(n, ['request', 'resource', 'data']);
const isResData = (n) => isChain(n, ['resource', 'data']);
const isAuthUid = (n) => isChain(n, ['request', 'auth', 'uid']);
const isAffectedKeys = (n) => (
  n && n.type === 'call' && n.args.length === 0 && n.e.type === 'member' && n.e.name === 'affectedKeys'
  && n.e.e.type === 'call' && n.e.e.args.length === 1 && isResData(n.e.e.args[0])
  && n.e.e.e.type === 'member' && n.e.e.e.name === 'diff' && isReqData(n.e.e.e.e)
);
const isKeysCall = (n, pred) => n && n.type === 'call' && n.args.length === 0 && n.e.type === 'member' && n.e.name === 'keys' && pred(n.e.e);

function applyAstIdioms(toks, fresh, helpers, opts = {}) {
  if (opts.skip?.includes('idioms')) return toks;
  const { spans } = exprSpans(toks);
  const parsed = [];
  for (const [a, b] of spans) {
    try {
      const { e, end } = parseExpr(toks, a, x => x.t === ';');
      if (end !== b) continue;
      const orig = toks.slice(a, b).map(x => x.t).join(' ');
      const back = tokenize(print(e)).toks.map(x => x.t).join(' ');
      if (orig !== back) continue;
      parsed.push({ a, b, e });
    } catch { /* leave untouched */ }
  }

  // Helper catalog: { key, params, body } — only emitted if used >= 2 times!
  const defs = {
    hO:   { params: ['ks'], body: 'request.resource.data.diff(resource.data).affectedKeys().hasOnly(ks)' },
    hA:   { params: ['ks'], body: 'request.resource.data.diff(resource.data).affectedKeys().hasAny(ks)' },
    qKO:  { params: ['ks'], body: 'request.resource.data.keys().hasOnly(ks)' },
    rKO:  { params: ['ks'], body: 'resource.data.keys().hasOnly(ks)' },
    kE:   { params: ['k'],  body: 'request.resource.data[k] == resource.data[k]' },
    gE:   { params: ['k', 'v'], body: 'request.resource.data.get(k, v) == resource.data.get(k, v)' },
    rU:   { params: ['k'],  body: 'resource.data[k] == request.auth.uid' },
    qU:   { params: ['k'],  body: 'request.resource.data[k] == request.auth.uid' },
    iR:   { params: ['k'],  body: 'request.auth.uid in resource.data[k]' },
    iQ:   { params: ['k'],  body: 'request.auth.uid in request.resource.data[k]' },
    rEq:  { params: ['k', 'v'], body: 'resource.data[k] == v' },
    qEq:  { params: ['k', 'v'], body: 'request.resource.data[k] == v' },
    rG:   { params: ['k', 'v'], body: 'resource.data.get(k, v)' },
    qG:   { params: ['k', 'v'], body: 'request.resource.data.get(k, v)' },
    oS:   { params: ['d', 'k'], body: '!(k in d) || d[k] is string' },
    oSL:  { params: ['d', 'k', 'n'], body: '!(k in d) || (d[k] is string && d[k].size() < n)' },
    oSLE: { params: ['d', 'k', 'n'], body: '!(k in d) || (d[k] is string && d[k].size() <= n)' },
    oB:   { params: ['d', 'k'], body: '!(k in d) || d[k] is bool' },
    oN:   { params: ['d', 'k'], body: '!(k in d) || d[k] is number' },
    oL:   { params: ['d', 'k'], body: '!(k in d) || d[k] is list' },
    oM:   { params: ['d', 'k'], body: '!(k in d) || d[k] is map' },
    sR:   { params: ['d', 'k', 'n'], body: 'd[k] is string && d[k].size() > 0 && d[k].size() < n' },
    sL:   { params: ['d', 'k', 'n'], body: 'd[k] is string && d[k].size() < n' },
    sLE:  { params: ['d', 'k', 'n'], body: 'd[k] is string && d[k].size() <= n' },
    isS:  { params: ['d', 'k'], body: 'd[k] is string' },
    isN:  { params: ['d', 'k'], body: 'd[k] is number' },
    isB:  { params: ['d', 'k'], body: 'd[k] is bool' },
    isL:  { params: ['d', 'k'], body: 'd[k] is list' },
    isM:  { params: ['d', 'k'], body: 'd[k] is map' },
  };
  const lit = (s) => ({ type: 'lit', t: `'${s}'` });
  const mkCall = (key, args) => ({ type: 'call', e: { type: 'id', t: key }, args });

  // Detect `d.k is T` where `d` is a pure identifier (never a call or compound expression!)
  const matchIsType = (n) => {
    const u = unwrap(n);
    if (u?.type === 'bin' && u.op === 'is' && u.l.type === 'member' && isPureId(u.l.e) && u.r.type === 'id') {
      return { d: u.l.e, k: u.l.name, t: u.r.t };
    }
    return null;
  };
  const matchSizeCmp = (n, dName, kName) => {
    const u = unwrap(n);
    if (u?.type === 'bin' && (u.op === '<' || u.op === '<=' || u.op === '>') && isNumLit(u.r)
      && u.l.type === 'call' && u.l.args.length === 0 && u.l.e.type === 'member' && u.l.e.name === 'size'
      && u.l.e.e.type === 'member' && u.l.e.e.name === kName && isPureId(u.l.e.e.e) && u.l.e.e.e.t === dName) {
      return { op: u.op, n: u.r };
    }
    return null;
  };
  // Flatten left-associative && chains to match 2- or 3-term idioms like `d.k is string && d.k.size() > 0 && d.k.size() < N`
  const flatAnd = (n) => (n.type === 'bin' && n.op === '&&' ? [...flatAnd(n.l), ...flatAnd(n.r)] : [n]);
  const rebuildAnd = (parts) => parts.reduce((l, r) => ({ type: 'bin', op: '&&', l, r }));

  const matchOne = (n, allowSet) => {
    const use = (key, args) => (allowSet && !allowSet.has(key) ? null : mkCall(key, args));
    // affectedKeys().hasOnly / hasAny
    if (n.type === 'call' && n.args.length === 1 && n.e.type === 'member' && isAffectedKeys(n.e.e)) {
      if (n.e.name === 'hasOnly') return use('hO', n.args);
      if (n.e.name === 'hasAny') return use('hA', n.args);
    }
    // keys().hasOnly
    if (n.type === 'call' && n.args.length === 1 && n.e.type === 'member' && n.e.name === 'hasOnly') {
      if (isKeysCall(n.e.e, isReqData)) return use('qKO', n.args);
      if (isKeysCall(n.e.e, isResData)) return use('rKO', n.args);
    }
    // request.resource.data.get(k, v) == resource.data.get(k, v)
    if (n.type === 'bin' && n.op === '==') {
      const L = n.l, R = n.r;
      if (L.type === 'call' && R.type === 'call' && L.args.length === 2 && R.args.length === 2
        && L.e.type === 'member' && L.e.name === 'get' && isReqData(L.e.e)
        && R.e.type === 'member' && R.e.name === 'get' && isResData(R.e.e)
        && isPureAtom(L.args[0]) && isPureAtom(L.args[1])
        && print(L.args[0]) === print(R.args[0]) && print(L.args[1]) === print(R.args[1])) {
        return use('gE', [L.args[0], L.args[1]]);
      }
      if (L.type === 'member' && isReqData(L.e) && R.type === 'member' && isResData(R.e) && L.name === R.name) {
        return use('kE', [lit(L.name)]);
      }
      if (L.type === 'member' && isResData(L.e) && isAuthUid(R)) return use('rU', [lit(L.name)]);
      if (L.type === 'member' && isReqData(L.e) && isAuthUid(R)) return use('qU', [lit(L.name)]);
      if (L.type === 'member' && isResData(L.e) && isPureAtom(R)) return use('rEq', [lit(L.name), R]);
      if (L.type === 'member' && isReqData(L.e) && isPureAtom(R)) return use('qEq', [lit(L.name), R]);
    }
    // request.auth.uid in resource.data.k / request.resource.data.k
    if (n.type === 'bin' && n.op === 'in' && isAuthUid(n.l) && n.r.type === 'member') {
      if (isResData(n.r.e)) return use('iR', [lit(n.r.name)]);
      if (isReqData(n.r.e)) return use('iQ', [lit(n.r.name)]);
    }
    // resource.data.get(k, v) / request.resource.data.get(k, v)
    if (n.type === 'call' && n.args.length === 2 && n.e.type === 'member' && n.e.name === 'get') {
      if (isResData(n.e.e)) return use('rG', n.args);
      if (isReqData(n.e.e)) return use('qG', n.args);
    }
    // Optional field check: `(!('k' in d) || d.k is T)` or `(!('k' in d) || (d.k is string && d.k.size() </<= N))`
    const checkOr = (orNode) => {
      if (orNode.type !== 'bin' || orNode.op !== '||') return null;
      const lhs = unwrap(orNode.l);
      if (lhs?.type !== 'unary' || lhs.op !== '!') return null;
      const inExpr = unwrap(lhs.e);
      if (inExpr?.type !== 'bin' || inExpr.op !== 'in' || !isStrLit(inExpr.l) || !isPureId(inExpr.r)) return null;
      const kStr = inExpr.l.t.slice(1, -1);
      if (!/^[A-Za-z_]\w*$/.test(kStr)) return null;
      const d = inExpr.r;
      const rhs = unwrap(orNode.r);
      const mt = matchIsType(rhs);
      if (mt && mt.d.t === d.t && mt.k === kStr) {
        const map = { string: 'oS', bool: 'oB', number: 'oN', list: 'oL', map: 'oM' };
        if (map[mt.t]) return use(map[mt.t], [d, lit(kStr)]);
      }
      if (rhs?.type === 'bin' && rhs.op === '&&') {
        const mt2 = matchIsType(rhs.l);
        const cmp = mt2 && mt2.d.t === d.t && mt2.k === kStr && mt2.t === 'string' ? matchSizeCmp(rhs.r, d.t, kStr) : null;
        if (cmp && cmp.op === '<') return use('oSL', [d, lit(kStr), cmp.n]);
        if (cmp && cmp.op === '<=') return use('oSLE', [d, lit(kStr), cmp.n]);
      }
      return null;
    };
    if (n.type === 'group') { const r = checkOr(n.e); if (r) return r; }
    if (n.type === 'bin' && n.op === '||') { const r = checkOr(n); if (r) return r; }

    // Plain `d.k is T`
    const mt = matchIsType(n);
    if (mt) {
      const map = { string: 'isS', number: 'isN', bool: 'isB', list: 'isL', map: 'isM' };
      if (map[mt.t]) return use(map[mt.t], [mt.d, lit(mt.k)]);
    }
    return null;
  };

  const rewriteNode = (n, allowSet, counts) => {
    if (!n || typeof n !== 'object') return n;
    // First collapse multi-term && idioms (`d.k is string && d.k.size() > 0 && d.k.size() < N`)
    if (n.type === 'bin' && n.op === '&&') {
      const parts = flatAnd(n);
      const out = [];
      for (let i = 0; i < parts.length;) {
        const mt = matchIsType(parts[i]);
        if (mt && mt.t === 'string' && i + 1 < parts.length) {
          const c1 = matchSizeCmp(parts[i + 1], mt.d.t, mt.k);
          if (c1 && c1.op === '>' && c1.n.t === '0' && i + 2 < parts.length) {
            const c2 = matchSizeCmp(parts[i + 2], mt.d.t, mt.k);
            if (c2 && c2.op === '<' && (!allowSet || allowSet.has('sR'))) {
              counts.set('sR', (counts.get('sR') || 0) + 1);
              out.push(mkCall('sR', [mt.d, lit(mt.k), c2.n]));
              i += 3; continue;
            }
          }
          if (c1 && (c1.op === '<' || c1.op === '<=')) {
            const key = c1.op === '<' ? 'sL' : 'sLE';
            if (!allowSet || allowSet.has(key)) {
              counts.set(key, (counts.get(key) || 0) + 1);
              out.push(mkCall(key, [mt.d, lit(mt.k), c1.n]));
              i += 2; continue;
            }
          }
        }
        out.push(rewriteNode(parts[i], allowSet, counts));
        i++;
      }
      return rebuildAnd(out);
    }

    const m = matchOne(n, allowSet);
    if (m) {
      const key = m.e.t;
      counts.set(key, (counts.get(key) || 0) + 1);
      // Recurse into arguments so nested idioms inside hasOnly(...) or get(...) are also rewritten
      return { ...m, args: m.args.map(a => rewriteNode(a, allowSet, counts)) };
    }
    const c = { ...n };
    for (const f of KIDS) if (n[f] && typeof n[f] === 'object') {
      c[f] = n.type === 'call' && f === 'e' ? rewriteCallee(n.e, allowSet, counts) : rewriteNode(n[f], allowSet, counts);
    }
    if (n.items) c.items = n.items.map(x => rewriteNode(x, allowSet, counts));
    if (n.args) c.args = n.args.map(x => rewriteNode(x, allowSet, counts));
    if (n.entries) c.entries = n.entries.map(([k2, v]) => [rewriteNode(k2, allowSet, counts), rewriteNode(v, allowSet, counts)]);
    return c;
  };
  const rewriteCallee = (n, allowSet, counts) => {
    if (n.type === 'member') return { ...n, e: rewriteNode(n.e, allowSet, counts) };
    if (n.type === 'index') return { ...n, e: rewriteNode(n.e, allowSet, counts), ix: rewriteNode(n.ix, allowSet, counts), hi: n.hi ? rewriteNode(n.hi, allowSet, counts) : n.hi };
    return n;
  };

  // Pass 1a: dry run to count uses; keep only idioms used >= 3 times (avoids paying def overhead for rare ones)
  const dryCounts = new Map();
  for (const { e } of parsed) rewriteNode(e, null, dryCounts);
  const active = new Set([...dryCounts.entries()].filter(([, c]) => c >= 3).map(([k]) => k));
  if (!active.size) return toks;

  // Allocate fresh names and rewrite
  const nameOf = new Map();
  for (const k of active) {
    const nm = fresh('cI_' + k);
    nameOf.set(k, nm);
    helpers.push({ name: nm, params: defs[k].params, body: defs[k].body, idiom: true });
  }
  const renameIds = (n) => {
    if (!n || typeof n !== 'object') return n;
    if (n.type === 'call' && n.e.type === 'id' && nameOf.has(n.e.t)) {
      return { ...n, e: { type: 'id', t: nameOf.get(n.e.t) }, args: n.args.map(renameIds) };
    }
    const c = { ...n };
    for (const f of KIDS) if (n[f] && typeof n[f] === 'object') c[f] = renameIds(n[f]);
    if (n.items) c.items = n.items.map(renameIds);
    if (n.args) c.args = n.args.map(renameIds);
    if (n.entries) c.entries = n.entries.map(([k2, v]) => [renameIds(k2), renameIds(v)]);
    return c;
  };

  const out = [];
  let last = 0;
  const realCounts = new Map();
  for (const { a, b, e } of parsed) {
    out.push(...toks.slice(last, a));
    const rw = renameIds(rewriteNode(e, active, realCounts));
    const nt = tokenize(print(rw)).toks;
    if (nt.length) nt[0] = { ...nt[0], ws: toks[a].ws };
    out.push(...nt);
    last = b;
  }
  out.push(...toks.slice(last));
  return out;
}

// ── Pass 4: sink single-match top-level functions inside their sole match block ───────────────────
function sinkSingleMatchFunctions(toks) {
  const anchor = toks.findIndex((x, i) => x.t === 'match' && seqAt(toks, i + 1, ['/', 'databases', '/', '{', 'database', '}', '/', 'documents', '{']));
  if (anchor < 0) return toks;
  const open = anchor + 9;
  const close = closeDelim(toks, open, '{', '}');
  if (close < 0) return toks;

  const children = parseStatements(toks, open + 1, close);
  const fns = children.filter(c => c.kind === 'function');
  const fnNames = new Set(fns.map(f => f.name));
  // Count calls inside top-level functions
  const fnBodyUses = new Map([...fnNames].map(n => [n, 0]));
  for (const f of fns) {
    for (let i = 2; i < f.toks.length; i++) {
      if (f.toks[i].k === 'id' && fnBodyUses.has(f.toks[i].t) && f.toks[i + 1]?.t === '(' && !prevIs(f.toks, i, '.')) {
        fnBodyUses.set(f.toks[i].t, fnBodyUses.get(f.toks[i].t) + 1);
      }
    }
  }
  const matches = children.map((c, idx) => ({ c, idx })).filter(x => x.c.kind === 'match');
  const matchCallSets = matches.map(({ c }) => {
    const s = new Set();
    const ts = c.toks;
    for (let i = 0; i < ts.length; i++) if (ts[i].k === 'id' && ts[i + 1]?.t === '(' && !prevIs(ts, i, '.')) s.add(ts[i].t);
    return s;
  });
  const matchLocalNames = matches.map(({ c }) => {
    const s = new Set();
    for (const ch of c.children) if (ch.kind === 'function') s.add(ch.name);
    for (const seg of c.segs || []) if (seg.wild) s.add(seg.wild);
    return s;
  });

  const sinkInto = new Map(); // matchArrIdx -> fn[]
  const sunkSet = new Set();
  for (const f of fns) {
    if ((fnBodyUses.get(f.name) || 0) > 0) continue; // called by another top-level function
    const hits = [];
    matchCallSets.forEach((set, mi) => { if (set.has(f.name)) hits.push(mi); });
    if (hits.length !== 1) continue;
    const mi = hits[0];
    // Safety: don't sink if the match block defines a wildcard or local function colliding with any id in f
    const locals = matchLocalNames[mi];
    const clash = f.toks.some((x, k) => x.k === 'id' && locals.has(x.t) && !prevIs(f.toks, k, '.'));
    if (clash) continue;
    if (!sinkInto.has(mi)) sinkInto.set(mi, []);
    sinkInto.get(mi).push(f);
    sunkSet.add(f);
  }
  if (!sunkSet.size) return toks;

  const matchIdxByChildIdx = new Map(matches.map((m, mi) => [m.idx, mi]));
  const out = [];
  for (let i = 0; i < children.length; i++) {
    const c = children[i];
    if (sunkSet.has(c)) continue;
    if (matchIdxByChildIdx.has(i) && sinkInto.has(matchIdxByChildIdx.get(i))) {
      const mi = matchIdxByChildIdx.get(i);
      const mToks = c.toks;
      const bOpen = findBlockOpen(mToks, 0);
      const inserted = sinkInto.get(mi).flatMap(f => f.toks);
      out.push(...mToks.slice(0, bOpen + 1), ...inserted, ...mToks.slice(bOpen + 1));
    } else {
      out.push(...c.toks);
    }
  }
  return [...toks.slice(0, open + 1), ...out, ...toks.slice(close)];
}

// ── Pass 6: lift generated pure helpers (no `database` / DB-dependent calls) into service scope ───
function liftPureHelpersToService(toks, generatedNames) {
  const svcIdx = toks.findIndex((x, i) => x.t === 'service' && seqAt(toks, i + 1, ['cloud', '.', 'firestore', '{']));
  const docIdx = toks.findIndex((x, i) => x.t === 'match' && seqAt(toks, i + 1, ['/', 'databases', '/', '{', 'database', '}', '/', 'documents', '{']));
  if (svcIdx < 0 || docIdx < 0) return toks;
  const svcOpen = svcIdx + 4;
  const docOpen = docIdx + 9;
  const docClose = closeDelim(toks, docOpen, '{', '}');
  if (docClose < 0) return toks;

  const children = parseStatements(toks, docOpen + 1, docClose);
  const docFnMap = new Map(children.filter(c => c.kind === 'function').map(c => [c.name, c]));

  // Fixed-point: a generated function is service-safe iff it references neither `database`,
  // nor get/exists/getAfter/existsAfter, nor any function that stays inside `documents`.
  const dbOnly = new Set(['database', 'get', 'exists', 'getAfter', 'existsAfter']);
  const canLift = new Set();
  for (const [name, fn] of docFnMap) {
    if (generatedNames.has(name)) canLift.add(name);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of [...canLift]) {
      const fn = docFnMap.get(name);
      const bad = fn.toks.some((x, k) => {
        if (x.k !== 'id' || prevIs(fn.toks, k, '.')) return false;
        if (dbOnly.has(x.t)) return true;
        if (fn.toks[k + 1]?.t === '(' && docFnMap.has(x.t) && x.t !== name && !canLift.has(x.t)) return true;
        return false;
      });
      if (bad) { canLift.delete(name); changed = true; }
    }
  }
  if (!canLift.size) return toks;

  const liftedToks = [];
  const keptToks = [];
  for (const c of children) {
    if (c.kind === 'function' && canLift.has(c.name)) liftedToks.push(...c.toks);
    else keptToks.push(...c.toks);
  }
  // Rebuild: [..svcOpen] + liftedToks + [svcOpen+1..docOpen] + keptToks + [docClose..]
  return [
    ...toks.slice(0, svcOpen + 1),
    ...liftedToks,
    ...toks.slice(svcOpen + 1, docOpen + 1),
    ...keptToks,
    ...toks.slice(docClose),
  ];
}

// ── main entry point ──────────────────────────────────────────────────────────────────────────────
export function compactRules(src, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const skip = new Set(opts.skip || []);
  const doc = tokenize(src);
  let toks = doc.toks;
  const foldMeta = { droppedDeny: 0, nested: 0, foldedCols: 0, foldedGroups: 0 };

  // 0. Fold match tree (pure-deny leaf drop, prefix nesting, identical sibling leaf folding)
  if (!skip.has('fold')) toks = foldMatchTree(toks, foldMeta, opts);

  const allIds = new Set(toks.filter(x => x.k === 'id').map(x => x.t));
  const helpers = [];            // { name, params, body, idiom? }
  const used = new Set();
  const fresh = (base) => { let s = base, k = 0; while (allIds.has(s) || used.has(s)) s = `${base}${++k}`; used.add(s); return s; };
  const call = (name, ws, args = []) => {
    const out = [T(name, ws), T('(')];
    args.forEach((a, i) => { if (i) out.push(T(',')); out.push(...a); });
    out.push(T(')'));
    return out;
  };
  const replaceAll = (match) => {
    const out = [];
    for (let i = 0; i < toks.length;) {
      const m = match(toks, i);
      if (m) { out.push(...m.rep); i += m.len; } else { out.push(toks[i]); i++; }
    }
    toks = out;
  };

  // 1. AST idiom collapsing (before raw token helpers so compound idioms collapse cleanly!)
  if (!skip.has('idioms')) toks = applyAstIdioms(toks, fresh, helpers, opts);

  // 2. Remaining affectedKeys diff
  const hDiff = fresh('cDiff');
  let nDiff = 0;
  replaceAll((ts, i) => (!prevIs(ts, i, '.') && seqAt(ts, i, DIFF) ? (nDiff++, { len: DIFF.length, rep: call(hDiff, ts[i].ws) }) : null));
  if (nDiff) helpers.push({ name: hDiff, params: [], body: DIFF.join('').replace(/\./g, '.') });

  // 3. Document paths: fn(/databases/$(database)/documents/<seg>/…) → helper(seg, …)
  const pathHelpers = new Map();
  replaceAll((ts, i) => {
    const fn = ts[i].t;
    if (skip.has('paths')) return null;
    if (!['get', 'exists', 'getAfter', 'existsAfter'].includes(fn) || prevIs(ts, i, '.') || ts[i + 1]?.t !== '(') return null;
    if (skip.has('after') && fn.endsWith('After')) return null;
    if (!seqAt(ts, i + 2, PATH)) return null;
    const segs = [];
    let k = i + 2 + PATH.length;
    for (;;) {
      const x = ts[k];
      if (!x) return null;
      if (x.k === 'id') { segs.push([T(`'${x.t}'`)]); k++; }
      else if (x.t === '$' && ts[k + 1]?.t === '(') {
        const close = closeParen(ts, k + 1);
        if (close < 0) return null;
        const expr = ts.slice(k + 2, close);
        if (!expr.length) return null;
        segs.push(expr.map((y, j) => (j === 0 ? { ...y, ws: '' } : y)));
        k = close + 1;
      } else return null;
      if (ts[k]?.t === '/') { k++; continue; }
      if (ts[k]?.t === ')') break;
      return null;
    }
    const key = `${fn}/${segs.length}`;
    if (!pathHelpers.has(key)) {
      const params = segs.map((_, j) => `s${j}`);
      pathHelpers.set(key, { name: fresh(`cPath_${fn}${segs.length}`), params, body: `${fn}(/databases/$(database)/documents/${params.map(p => `$(${p})`).join('/')})` });
    }
    const h = pathHelpers.get(key);
    return { len: k + 1 - i, rep: call(h.name, ts[i].ws, segs.map((a, j) => (j === 0 ? a : [{ ...a[0], ws: ' ' }, ...a.slice(1)]))) };
  });
  helpers.push(...pathHelpers.values());

  // 4. Field getters + base aliases
  for (const [prefix, words, base] of [['cQ', RRD, 'request.resource.data'], ['cR', RD, 'resource.data']]) {
    const counts = new Map();
    for (let i = 0; i < toks.length; i++) {
      if (prevIs(toks, i, '.') || !seqAt(toks, i, words)) continue;
      const dot = toks[i + words.length], f = toks[i + words.length + 1], after = toks[i + words.length + 2];
      if (dot && dot.t === '.' && f && f.k === 'id' && !(after && after.t === '(')) counts.set(f.t, (counts.get(f.t) || 0) + 1);
    }
    const getters = new Map();
    for (const [f, c] of counts) if (c >= (opts.minGetterUses ?? 8)) getters.set(f, fresh(`${prefix}_${f}`));
    replaceAll((ts, i) => {
      if (prevIs(ts, i, '.') || !seqAt(ts, i, words)) return null;
      const dot = ts[i + words.length], f = ts[i + words.length + 1], after = ts[i + words.length + 2];
      if (dot && dot.t === '.' && f && getters.has(f.t) && !(after && after.t === '(')) return { len: words.length + 2, rep: call(getters.get(f.t), ts[i].ws) };
      return null;
    });
    for (const [f, name] of getters) helpers.push({ name, params: [], body: `${base}.${f}` });
    const hBase = fresh(prefix);
    let nBase = 0;
    replaceAll((ts, i) => (!prevIs(ts, i, '.') && seqAt(ts, i, words) ? (nBase++, { len: words.length, rep: call(hBase, ts[i].ws) }) : null));
    if (nBase) helpers.push({ name: hBase, params: [], body: base });
  }
  const hUid = fresh('cUid');
  let nUid = 0;
  replaceAll((ts, i) => (!prevIs(ts, i, '.') && seqAt(ts, i, UID) ? (nUid++, { len: UID.length, rep: call(hUid, ts[i].ws) }) : null));
  if (nUid) helpers.push({ name: hUid, params: [], body: 'request.auth.uid' });

  // 5. High-gain repeated string literals (never a map key)
  const litCount = new Map();
  toks.forEach((x, i) => { if (x.k === 's' && x.t.length >= 10 && !(toks[i + 1] && toks[i + 1].t === ':')) litCount.set(x.t, (litCount.get(x.t) || 0) + 1); });
  const litName = new Map();
  const minLitGain = opts.minLitGain ?? 45;
  for (const [lit, c] of litCount) {
    if (c >= 3 && (lit.length - 4) * (c - 1) >= minLitGain) litName.set(lit, fresh('cLit'));
  }
  replaceAll((ts, i) => (ts[i].k === 's' && litName.has(ts[i].t) && !(ts[i + 1] && ts[i + 1].t === ':') ? { len: 1, rep: call(litName.get(ts[i].t), ts[i].ws) } : null));
  for (const [lit, name] of litName) helpers.push({ name, params: [], body: lit });

  // Insert helper definitions right after `match /databases/{database}/documents {`
  const anchor = toks.findIndex((x, i) => x.t === 'match' && seqAt(toks, i + 1, ['/', 'databases', '/', '{', 'database', '}', '/', 'documents', '{']));
  if (anchor < 0) throw new Error('compactRules: documents match not found');
  const defs = tokenize(helpers.map(h => `\nfunction ${h.name}(${h.params.join(', ')}) { return ${h.body}; }`).join('')).toks;
  toks = [...toks.slice(0, anchor + 10), ...defs, ...toks.slice(anchor + 10)];

  // 6. Sink single-match source functions inside their sole match block
  const generatedNames = new Set(helpers.map(h => h.name));
  if (!skip.has('sink')) toks = sinkSingleMatchFunctions(toks);

  // 7. Temporary unique scoped var renaming before templatize (so templatize recognizes local vars cleanly)
  const preVarMap = new Map();
  const preVarGen = mkPrefixedNames('v', new Set([...allIds, ...used]));
  toks = renameScopedUnique(toks, preVarGen, preVarMap);

  // 8. Parameterized templates
  const templates = [];
  if (!skip.has('templates')) {
    toks = templatize(toks, preVarMap, templates, new Set([...allIds, ...used, ...preVarMap.keys()]), opts);
    for (const t of templates) generatedNames.add(t.name);
  }

  // 9. Lift pure generated helpers into `service cloud.firestore { … }` to split scope pressure
  if (!skip.has('serviceSplit')) toks = liftPureHelpersToService(toks, generatedNames);

  // 10. Allow canonicalization: merge identical conditions, drop `if false`, collapse read/write
  if (!skip.has('allows')) toks = compactAllows(toks);

  // 11. Dense 1–2 char identifier renaming for functions + lexically-reused 1-char local vars
  const fnMap = new Map();
  const varMap = new Map(); // for expandRules: not needed for path-based allowSet, kept for reverse mapping
  if (!skip.has('dense')) {
    const res = denseRenameAll(toks, fnMap);
    toks = res.toks;
  } else {
    // Legacy prefixed function renaming if dense is skipped
    const fnNames = new Set();
    toks.forEach((x, i) => { if (x.t === 'function' && toks[i + 1]?.k === 'id') fnNames.add(toks[i + 1].t); });
    const fnUse = new Map([...fnNames].map(n => [n, 0]));
    toks.forEach((x, i) => { if (x.k === 'id' && fnUse.has(x.t) && toks[i + 1]?.t === '(' && !prevIs(toks, i, '.')) fnUse.set(x.t, fnUse.get(x.t) + 1); });
    const gen = mkPrefixedNames('f', allIds);
    for (const n of [...fnNames].sort((a, b) => fnUse.get(b) * b.length - fnUse.get(a) * a.length)) fnMap.set(n, gen());
    toks = toks.map((x, i) => (x.k === 'id' && fnMap.has(x.t) && toks[i + 1]?.t === '(' && !prevIs(toks, i, '.') ? { ...x, t: fnMap.get(x.t) } : x));
  }

  return { out: emit({ toks, tail: doc.tail }), meta: { helpers, fnMap, varMap, preVarMap, templates, foldMeta } };
}

function mkPrefixedNames(prefix, avoid) {
  const a = 'abcdefghijklmnopqrstuvwxyz';
  let i = 0;
  return () => {
    for (;;) {
      let s = '', k = i++ + 1;
      while (k) { k--; s = a[k % 26] + s; k = Math.floor(k / 26); }
      const name = prefix + s;
      if (!avoid.has(name) && !KEYWORDS.has(name) && !RESERVED.has(name)) return name;
    }
  };
}

function mkDenseNames(avoid) {
  const list = [];
  for (const a of ALPHA) if (!avoid.has(a) && !KEYWORDS.has(a) && !RESERVED.has(a)) list.push(a);
  for (const a of ALPHA) for (const b of ALPHA) {
    const s = a + b;
    if (!avoid.has(s) && !KEYWORDS.has(s) && !RESERVED.has(s)) list.push(s);
  }
  let i = 0;
  return () => list[i++];
}

function denseRenameAll(toks, fnMap) {
  // Collect all `let` names so neither functions nor reused local vars shadow them
  const letNames = new Set();
  for (let i = 0; i < toks.length; i++) if (toks[i].t === 'let' && toks[i + 1]?.k === 'id') letNames.add(toks[i + 1].t);
  // Reserve 12 single-char names for lexically-reused local wildcards & function parameters
  const localPool = [...'abcdefghijkl'].filter(x => !letNames.has(x) && !KEYWORDS.has(x) && !RESERVED.has(x));
  const fnAvoid = new Set([...letNames, ...localPool]);

  // 1. Rename all functions by descending (uses * length)
  const fnNames = new Set();
  toks.forEach((x, i) => { if (x.t === 'function' && toks[i + 1]?.k === 'id') fnNames.add(toks[i + 1].t); });
  const fnUse = new Map([...fnNames].map(n => [n, 0]));
  toks.forEach((x, i) => { if (x.k === 'id' && fnUse.has(x.t) && toks[i + 1]?.t === '(' && !prevIs(toks, i, '.')) fnUse.set(x.t, fnUse.get(x.t) + 1); });
  const genFn = mkDenseNames(fnAvoid);
  for (const n of [...fnNames].sort((a, b) => fnUse.get(b) * b.length - fnUse.get(a) * a.length)) fnMap.set(n, genFn());

  const out = toks.map((x, i) => (
    x.k === 'id' && fnMap.has(x.t) && toks[i + 1]?.t === '(' && !prevIs(toks, i, '.')
      ? { ...x, t: fnMap.get(x.t) } : { ...x }
  ));

  // 2. Lexically-reused 1-char names for match wildcards and function parameters!
  const usedFnShorts = new Set(fnMap.values());
  const extraLocals = [...ALPHA].filter(c => !localPool.includes(c) && !letNames.has(c) && !usedFnShorts.has(c) && !KEYWORDS.has(c) && !RESERVED.has(c));
  const fullPool = [...localPool, ...extraLocals];
  const stack = []; // { depth, names: Map, usedShorts: Set }
  let depth = 0, pending = null;
  const lookup = (name) => { for (let s = stack.length - 1; s >= 0; s--) if (stack[s].names.has(name)) return stack[s].names.get(name); return undefined; };
  const busyShorts = (extra) => {
    const b = new Set(extra);
    for (const f of stack) for (const v of f.usedShorts) b.add(v);
    return b;
  };
  const allocLocal = (extra) => {
    const busy = busyShorts(extra);
    for (const cand of fullPool) if (!busy.has(cand)) return cand;
    // Fallback to 2-char if ever deeply nested (>20 vars live at once)
    for (const a of ALPHA) for (const b of ALPHA) {
      const s = a + b;
      if (!busy.has(s) && !usedFnShorts.has(s) && !letNames.has(s) && !KEYWORDS.has(s) && !RESERVED.has(s)) return s;
    }
    throw new Error('compactRules: exhausted local variable pool');
  };

  for (let i = 0; i < out.length; i++) {
    const x = out[i];
    if (x.t === 'match') {
      const names = new Map(), usedShorts = new Set();
      let j = i + 1;
      for (; j < out.length; j++) {
        if (out[j].t === '{' && out[j - 1]?.t === '/') {
          const w = out[j + 1];
          if (w && w.k === 'id' && w.t !== 'database') {
            const sh = allocLocal(usedShorts);
            usedShorts.add(sh); names.set(w.t, sh); w.t = sh;
          }
          while (out[j].t !== '}') j++;
          continue;
        }
        if (out[j].t === '{') break;
      }
      pending = { names, usedShorts }; i = j - 1; continue;
    }
    if (x.t === 'function' && out[i + 1]?.k === 'id' && out[i + 2]?.t === '(') {
      const names = new Map(), usedShorts = new Set();
      let j = i + 3;
      for (; out[j].t !== ')'; j++) {
        if (out[j].k === 'id') {
          const sh = allocLocal(usedShorts);
          usedShorts.add(sh); names.set(out[j].t, sh); out[j].t = sh;
        }
      }
      let d = 0;
      for (let k = j + 1; k < out.length; k++) {
        if (out[k].t === '{') d++;
        else if (out[k].t === '}') { d--; if (d === 0) break; }
        else if (out[k].t === 'let' && out[k + 1]?.k === 'id') names.set(out[k + 1].t, null);
      }
      pending = { names, usedShorts }; i = j; continue;
    }
    if (x.t === '{') {
      depth++;
      if (pending) { stack.push({ depth, ...pending }); pending = null; }
      continue;
    }
    if (x.t === '}') {
      if (stack.length && stack[stack.length - 1].depth === depth) stack.pop();
      depth--; continue;
    }
    if (x.k === 'id' && !prevIs(out, i, '.') && !prevIs(out, i, '/') && out[i + 1]?.t !== '(') {
      const sh = lookup(x.t);
      if (sh) x.t = sh;
    }
  }
  return { toks: out };
}

function renameScopedUnique(toks, gen, varMap) {
  const out = toks.map(x => ({ ...x }));
  const stack = [];
  let depth = 0, pending = null;
  const lookup = (name) => { for (let s = stack.length - 1; s >= 0; s--) if (stack[s].names.has(name)) return stack[s].names.get(name); return undefined; };
  for (let i = 0; i < out.length; i++) {
    const x = out[i];
    if (x.t === 'match') {
      const names = new Map();
      let j = i + 1;
      for (; j < out.length; j++) {
        if (out[j].t === '{' && out[j - 1]?.t === '/') {
          const w = out[j + 1];
          if (w && w.k === 'id' && w.t !== 'database') { const s = gen(); names.set(w.t, s); varMap.set(s, w.t); w.t = s; }
          while (out[j].t !== '}') j++;
          continue;
        }
        if (out[j].t === '{') break;
      }
      pending = names; i = j - 1; continue;
    }
    if (x.t === 'function' && out[i + 1]?.k === 'id' && out[i + 2]?.t === '(') {
      const names = new Map();
      let j = i + 3;
      for (; out[j].t !== ')'; j++) {
        if (out[j].k === 'id') { const s = gen(); names.set(out[j].t, s); varMap.set(s, out[j].t); out[j].t = s; }
      }
      let d = 0;
      for (let k = j + 1; k < out.length; k++) {
        if (out[k].t === '{') d++;
        else if (out[k].t === '}') { d--; if (d === 0) break; }
        else if (out[k].t === 'let' && out[k + 1]?.k === 'id') names.set(out[k + 1].t, null);
      }
      pending = names; i = j; continue;
    }
    if (x.t === '{') {
      depth++;
      if (pending) { stack.push({ depth, names: pending }); pending = null; }
      continue;
    }
    if (x.t === '}') {
      if (stack.length && stack[stack.length - 1].depth === depth) stack.pop();
      depth--; continue;
    }
    if (x.k === 'id' && !prevIs(out, i, '.') && !prevIs(out, i, '/') && out[i + 1]?.t !== '(') {
      const s = lookup(x.t);
      if (s) x.t = s;
    }
  }
  return out;
}

const HOLE = (j) => `\u0001${j}\u0001`;
const KIDS = ['e', 'l', 'r', 'c', 'a', 'b', 'ix', 'hi'];
const calleeKids = (n) => (n.type === 'member' ? [n.e] : n.type === 'index' ? [n.e, n.ix, n.hi].filter(Boolean) : []);

function templatize(toks, varMap, templates, avoid, opts = {}) {
  const { spans, nestedFns } = exprSpans(toks);
  const parsed = [];
  for (const [a, b] of spans) {
    try {
      const { e, end } = parseExpr(toks, a, x => x.t === ';');
      if (end !== b) continue;
      const orig = toks.slice(a, b).map(x => x.t).join(' ');
      const back = tokenize(print(e)).toks.map(x => x.t).join(' ');
      if (orig !== back) continue;
      parsed.push({ a, b, e });
    } catch { /* leave untouched */ }
  }
  const cache = new WeakMap();
  const keyOf = (node) => {
    if (cache.has(node)) return cache.get(node);
    const holes = [], seen = new Map();
    let ok = true;
    const hole = (v) => { if (!seen.has(v)) { seen.set(v, HOLE(seen.size)); holes.push(v); } return seen.get(v); };
    const clone = (n, parent) => {
      if (n.type === 'id') {
        if (varMap.has(n.t)) return { type: 'id', t: hole(n.t) };
        if (parent && parent.type === 'call' && parent.e === n) { if (nestedFns.has(n.t)) ok = false; return n; }
        if (!GLOBALS.has(n.t)) ok = false;
        return n;
      }
      if (n.type === 'lit') return /^['"]/.test(n.t) ? { type: 'id', t: hole(n.t) } : n;
      if (n.type === 'path') { ok = false; return n; }
      const c = { ...n };
      for (const k of KIDS) if (n[k]) c[k] = clone(n[k], n);
      if (n.items) c.items = n.items.map(x => clone(x, n));
      if (n.args) c.args = n.args.map(x => clone(x, n));
      if (n.entries) c.entries = n.entries.map(([k, v]) => [clone(k, n), clone(v, n)]);
      return c;
    };
    const shape = clone(node, null);
    const r = ok ? { key: print(shape), holes } : null;
    cache.set(node, r);
    return r;
  };
  const MAX_PARAMS = opts.maxParams ?? 2;
  const candidate = (n) => {
    if (n.type === 'id' || n.type === 'lit' || n.type === 'group' || weight(n) < 4) return null;
    const k = keyOf(n);
    return k && k.holes.length <= MAX_PARAMS ? k : null;
  };
  const visitTop = (n, pick, onHit) => {
    const k = candidate(n);
    if (k && pick.has(k.key)) { onHit(k); return; }
    for (const c of KIDS) if (n[c] && typeof n[c] === 'object') {
      if (n.type === 'call' && c === 'e') { calleeKids(n.e).forEach(x => visitTop(x, pick, onHit)); continue; }
      visitTop(n[c], pick, onHit);
    }
    for (const c of n.items || []) visitTop(c, pick, onHit);
    for (const c of n.args || []) visitTop(c, pick, onHit);
    for (const [k2, v] of n.entries || []) { visitTop(k2, pick, onHit); visitTop(v, pick, onHit); }
  };
  const stats = new Map();
  for (const { e } of parsed) walk(e, (n, parent) => {
    if (parent && parent.type === 'call' && parent.e === n) return;
    const k = candidate(n);
    if (!k) return;
    const s = stats.get(k.key) || { n: 0, w: weight(n) - k.holes.length, h: k.holes.length };
    s.n++; stats.set(k.key, s);
  });
  const gainOf = (s) => (s.n - 1) * s.w - s.n * (1 + s.h) - (3 + s.h);
  let selected = new Set([...stats].filter(([, s]) => s.n >= 2 && gainOf(s) > 0)
    .sort((x, y) => gainOf(y[1]) - gainOf(x[1])).slice(0, opts.maxTemplates ?? Infinity).map(([k]) => k));
  for (let round = 0; round < 6; round++) {
    const uses = new Map();
    for (const { e } of parsed) visitTop(e, selected, (k) => uses.set(k.key, (uses.get(k.key) || 0) + 1));
    const next = new Set([...selected].filter(k => (uses.get(k) || 0) >= 2));
    if (next.size === selected.size) break;
    selected = next;
  }
  if (!selected.size) return toks;
  const gen = mkPrefixedNames('h', avoid);
  const pgen = mkPrefixedNames('p', avoid);
  const helperOf = new Map();
  const rewrite = (n) => {
    const k = candidate(n);
    if (k && selected.has(k.key)) {
      if (!helperOf.has(k.key)) {
        const params = k.holes.map(() => pgen());
        let body = k.key;
        params.forEach((p, j) => { body = body.split(HOLE(j)).join(p); });
        const name = gen();
        helperOf.set(k.key, name);
        templates.push({ name, params, body });
      }
      return { type: 'call', e: { type: 'id', t: helperOf.get(k.key) }, args: k.holes.map(h => (/^['"]/.test(h) ? { type: 'lit', t: h } : { type: 'id', t: h })) };
    }
    const c = { ...n };
    for (const f of KIDS) if (n[f] && typeof n[f] === 'object') c[f] = n.type === 'call' && f === 'e' ? rewriteCallee(n.e) : rewrite(n[f]);
    if (n.items) c.items = n.items.map(rewrite);
    if (n.args) c.args = n.args.map(rewrite);
    if (n.entries) c.entries = n.entries.map(([k2, v]) => [rewrite(k2), rewrite(v)]);
    return c;
  };
  function rewriteCallee(n) {
    if (n.type === 'member') return { ...n, e: rewrite(n.e) };
    if (n.type === 'index') return { ...n, e: rewrite(n.e), ix: rewrite(n.ix), hi: n.hi ? rewrite(n.hi) : n.hi };
    return n;
  }
  const out = [];
  let last = 0;
  for (const { a, b, e } of parsed) {
    out.push(...toks.slice(last, a));
    const nt = tokenize(print(rewrite(e))).toks;
    if (nt.length) nt[0] = { ...nt[0], ws: toks[a].ws };
    out.push(...nt);
    last = b;
  }
  out.push(...toks.slice(last));
  const anchor = out.findIndex((x, i) => x.t === 'match' && seqAt(out, i + 1, ['/', 'databases', '/', '{', 'database', '}', '/', 'documents', '{']));
  const defs = tokenize(templates.map(h => `\nfunction ${h.name}(${h.params.join(', ')}) { return ${h.body}; }`).join('')).toks;
  return [...out.slice(0, anchor + 10), ...defs, ...out.slice(anchor + 10)];
}

// ── Pass 7: allow merging, false-allow drop, and method collapsing (write / read) ─────────────────
function collapseMethods(methods) {
  const s = new Set(methods);
  if (s.has('create') && s.has('update') && s.has('delete')) { s.delete('create'); s.delete('update'); s.delete('delete'); s.add('write'); }
  if (s.has('get') && s.has('list')) { s.delete('get'); s.delete('list'); s.add('read'); }
  if (s.has('read')) { s.delete('get'); s.delete('list'); }
  if (s.has('write')) { s.delete('create'); s.delete('update'); s.delete('delete'); }
  return [...s];
}

function parseAllows(toks) {
  const res = [];
  const stack = [0];
  let nextId = 1;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i].t;
    if (t === '{') stack.push(nextId++);
    else if (t === '}') stack.pop();
    else if (t === 'allow') {
      const methods = [];
      let k = i + 1;
      for (; k < toks.length && toks[k].t !== ':' && toks[k].t !== ';'; k++) if (toks[k].k === 'id') methods.push(toks[k].t);
      if (toks[k]?.t !== ':' || toks[k + 1]?.t !== 'if') continue;
      let d = 0, j = k + 2;
      for (; j < toks.length; j++) {
        const x = toks[j].t;
        if (x === '(' || x === '[' || x === '{') d++;
        else if (x === ')' || x === ']' || x === '}') d--;
        else if (x === ';' && d === 0) break;
      }
      res.push({ i, end: j, methods, cond: toks.slice(k + 2, j), block: stack[stack.length - 1] });
      i = j;
    }
  }
  return res;
}

function compactAllows(toks) {
  const allows = parseAllows(toks);
  const drop = new Set();
  const merged = new Map(); // first allow start → combined methods
  const byBlock = new Map();
  for (const a of allows) {
    const key = a.cond.map(x => x.t).join(' ');
    if (key === 'false') { drop.add(a.i); continue; }
    const bk = `${a.block}\u0000${key}`;
    if (byBlock.has(bk)) {
      const first = byBlock.get(bk);
      merged.set(first.i, [...(merged.get(first.i) || first.methods), ...a.methods]);
      drop.add(a.i);
    } else {
      byBlock.set(bk, a);
      const col = collapseMethods(a.methods);
      if (col.length !== a.methods.length || col.some((m, idx) => m !== a.methods[idx])) merged.set(a.i, col);
    }
  }
  const out = [];
  const ends = new Map(allows.map(a => [a.i, a.end]));
  for (let i = 0; i < toks.length; i++) {
    if (drop.has(i)) { i = ends.get(i); continue; }
    if (merged.has(i)) {
      const methods = collapseMethods(merged.get(i));
      out.push(toks[i], ...tokenize(' ' + methods.join(', ')).toks);
      let k = i + 1;
      while (toks[k].t !== ':') k++;
      i = k - 1;
      continue;
    }
    out.push(toks[i]);
  }
  const openers = new Set();
  for (let i = 0; i < out.length; i++) {
    if (out[i].t !== 'match') continue;
    openers.add(findBlockOpen(out, i));
  }
  const fixed = [];
  for (let i = 0; i < out.length; i++) {
    fixed.push(out[i]);
    if (openers.has(i) && out[i + 1]?.t === '}') fixed.push(...tokenize(' allow get: if false;').toks);
  }
  return fixed;
}

// ── Verification: exact path-and-method grant-set comparison (100% proof of semantic equivalence) ─
function expandAtomicMethods(methods) {
  const out = new Set();
  for (const m of methods) {
    if (m === 'read') { out.add('get'); out.add('list'); }
    else if (m === 'write') { out.add('create'); out.add('update'); out.add('delete'); }
    else out.add(m);
  }
  return [...out];
}

// Canonicalize AST for semantic comparison: strip redundant grouping parens, turn `m['ident']` into `m.ident`,
// and normalize local variable names by their positional binding (`$0`, `$1`, ...).
function canonicalExpr(ast, env) {
  if (!ast) return '';
  const go = (n) => {
    switch (n.type) {
      case 'group': return go(n.e);
      case 'id': return env.has(n.t) ? env.get(n.t) : n.t;
      case 'lit': return n.t;
      case 'path': {
        // Normalize `$(expr)` inside path literals via parseExpr so `(a + b) + c` matches `a + b + c`
        let res = '';
        for (let i = 0; i < n.toks.length; i++) {
          if (n.toks[i].t === '$' && n.toks[i + 1]?.t === '(') {
            const close = closeParen(n.toks, i + 1);
            if (close > i + 2) {
              try {
                const sub = parseExpr(n.toks, i + 2, x => x === n.toks[close]).e;
                res += `$(${go(flattenAndOr(sub))})`;
                i = close;
                continue;
              } catch { /* fall through */ }
            }
          }
          const x = n.toks[i];
          res += (x.k === 'id' && env.has(x.t) ? env.get(x.t) : x.t);
        }
        return res;
      }
      case 'unary': return `${n.op}(${go(n.e)})`;
      case 'member': return `${go(n.e)}.${n.name}`;
      case 'index': {
        if (!n.hi && n.ix.type === 'lit' && /^['"][A-Za-z_]\w*['"]$/.test(n.ix.t)) {
          return `${go(n.e)}.${n.ix.t.slice(1, -1)}`;
        }
        return `${go(n.e)}[${go(n.ix)}${n.hi ? ':' + go(n.hi) : ''}]`;
      }
      case 'list': return `[${n.items.map(go).join(',')}]`;
      case 'map': return `{${n.entries.map(([k, v]) => `${go(k)}:${go(v)}`).join(',')}}`;
      case 'call': {
        const callee = n.e.type === 'id' ? n.e.t : go(n.e);
        return `${callee}(${n.args.map(go).join(',')})`;
      }
      case 'bin': {
        // Normalize associative && and || chains
        return `(${go(n.l)}${n.op}${go(n.r)})`;
      }
      case 'cond': return `(${go(n.c)}?${go(n.a)}:${go(n.b)})`;
    }
    return '';
  };
  return go(ast);
}

function flattenAndOr(ast) {
  if (!ast) return ast;
  if (ast.type === 'group') return flattenAndOr(ast.e);
  if (ast.type === 'bin' && (ast.op === '&&' || ast.op === '||')) {
    const parts = [];
    const collect = (x) => {
      while (x && x.type === 'group') x = x.e;
      if (x && x.type === 'bin' && x.op === ast.op) { collect(x.l); collect(x.r); }
      else parts.push(flattenAndOr(x));
    };
    collect(ast.l); collect(ast.r);
    return parts.reduce((l, r) => ({ type: 'bin', op: ast.op, l, r }));
  }
  const c = { ...ast };
  for (const f of KIDS) if (ast[f] && typeof ast[f] === 'object') c[f] = flattenAndOr(ast[f]);
  if (ast.items) c.items = ast.items.map(flattenAndOr);
  if (ast.args) c.args = ast.args.map(flattenAndOr);
  if (ast.entries) c.entries = ast.entries.map(([k, v]) => [flattenAndOr(k), flattenAndOr(v)]);
  return c;
}

/**
 * Semantic grant set of a Firestore rules file:
 * - Resolves every `allow` to `(canonicalFullPath, atomicMethod, canonicalCondition)`.
 * - Normalizes every helper function body (with positional params `$p0..`) and expands user-level
 *   call sites where functions were sunk/lifted/renamed by matching their normalized definitions.
 * - Splits folded `match /{c}/{d}` guards (`c in ['a', 'b'] && COND`) back into per-collection grants.
 */
export function allowSet(src) {
  const toks = tokenize(src).toks;
  const docIdx = toks.findIndex((x, i) => x.t === 'match' && seqAt(toks, i + 1, ['/', 'databases', '/', '{', 'database', '}', '/', 'documents', '{']));
  if (docIdx < 0) return { rest: '', grants: [] };
  const docOpen = docIdx + 9;
  const docClose = closeDelim(toks, docOpen, '{', '}');

  // Collect service-level functions too (for service-split verification)
  const svcIdx = toks.findIndex((x, i) => x.t === 'service' && seqAt(toks, i + 1, ['cloud', '.', 'firestore', '{']));
  const svcFns = [];
  if (svcIdx >= 0) {
    const svcItems = parseStatements(toks, svcIdx + 5, docIdx);
    for (const it of svcItems) if (it.kind === 'function') svcFns.push(it);
  }

  const grants = new Set();
  const fnDefs = new Map(); // canonical fn signatures (for functions not inlined)

  function parseFnNode(fn) {
    const ts = fn.toks;
    const lp = ts.findIndex(x => x.t === '(');
    const rp = closeParen(ts, lp);
    const params = ts.slice(lp + 1, rp).filter(x => x.k === 'id').map(x => x.t);
    const lb = ts.findIndex((x, i) => i > rp && x.t === '{');
    const rb = closeDelim(ts, lb, '{', '}');
    const bodyToks = ts.slice(lb + 1, rb);
    return { name: fn.name, params, bodyToks };
  }

  function normFnBody(bodyToks, env) {
    // Handles optional `let x = expr;` statements followed by `return expr;`
    const parts = [];
    let i = 0;
    const localEnv = new Map(env);
    let letCount = 0;
    while (i < bodyToks.length) {
      if (bodyToks[i].t === 'let' && bodyToks[i + 1]?.k === 'id' && bodyToks[i + 2]?.t === '=') {
        let j = i + 3, d = 0;
        for (; j < bodyToks.length; j++) {
          const t = bodyToks[j].t;
          if (t === '(' || t === '[' || t === '{') d++;
          else if (t === ')' || t === ']' || t === '}') d--;
          else if (t === ';' && d === 0) break;
        }
        const { e } = parseExpr(bodyToks, i + 3, x => x.t === ';');
        const rhs = canonicalExpr(flattenAndOr(e), localEnv);
        const ln = `$L${letCount++}`;
        localEnv.set(bodyToks[i + 1].t, ln);
        parts.push(`let ${ln}=${rhs}`);
        i = j + 1;
        continue;
      }
      if (bodyToks[i].t === 'return') {
        const { e } = parseExpr(bodyToks, i + 1, x => x.t === ';');
        parts.push(`ret ${canonicalExpr(flattenAndOr(e), localEnv)}`);
        break;
      }
      i++;
    }
    return parts.join(';');
  }

  function walkBlock(items, pathSegs, env, wildCount) {
    for (const it of items) {
      if (it.kind === 'function') {
        const p = parseFnNode(it);
        const fEnv = new Map(env);
        p.params.forEach((pm, idx) => fEnv.set(pm, `$p${idx}`));
        // Store key by scope path + name
        const scopePath = pathSegs.map(s => (s.wild ? `{$${s.ord}${s.recursive ? '=**' : ''}}` : s.lit)).join('/');
        fnDefs.set(`${p.name}|${scopePath}`, `(${p.params.length})=${normFnBody(p.bodyToks, fEnv)}`);
        continue;
      }
      if (it.kind === 'allow' && it.cond) {
        const condStr = it.cond.map(x => x.t).join(' ');
        if (condStr === 'false') continue;
        let ast;
        try { ast = flattenAndOr(parseExpr(it.cond, 0, () => false).e); }
        catch {
          const fallback = it.cond.map(x => (x.k === 'id' && env.has(x.t) ? env.get(x.t) : x.t)).join(' ');
          const pStr = '/' + pathSegs.map(s => (s.wild ? `{$${s.ord}${s.recursive ? '=**' : ''}}` : s.lit)).join('/');
          for (const m of expandAtomicMethods(it.methods)) grants.add(`${pStr}|${m}|${fallback}`);
          continue;
        }
        // Check if this is a folded sibling-match grant: `<colWild> in ['a', 'b']` or `<colWild> in ['a', 'b'] && REST`
        const lastWildSeg = pathSegs.length >= 2 && pathSegs[pathSegs.length - 2].wild ? pathSegs[pathSegs.length - 2] : null;
        const extractFoldGuard = (node) => {
          if (!lastWildSeg) return null;
          const isGuard = (x) => x.type === 'bin' && x.op === 'in' && x.l.type === 'id' && x.l.t === lastWildSeg.wild && x.r.type === 'list' && x.r.items.every(isStrLit);
          if (isGuard(node)) return { cols: node.r.items.map(s => s.t.slice(1, -1)), rest: { type: 'id', t: 'true' } };
          if (node.type === 'bin' && node.op === '&&') {
            const parts = [];
            const collect = (x) => { if (x.type === 'bin' && x.op === '&&') { collect(x.l); collect(x.r); } else parts.push(x); };
            collect(node);
            if (isGuard(parts[0])) {
              const rest = parts.slice(1).reduce((l, r) => ({ type: 'bin', op: '&&', l, r }));
              return { cols: parts[0].r.items.map(s => s.t.slice(1, -1)), rest };
            }
          }
          return null;
        };
        const fg = extractFoldGuard(ast);
        if (fg) {
          // Shift ordinals of any wildcards after the replaced col segment down by 1 so they match unfolded paths!
          const colOrd = lastWildSeg.ord;
          const adjEnv = new Map();
          for (const [k, v] of env) {
            if (k === lastWildSeg.wild) continue;
            const m = /^\$(\d+)$/.exec(v);
            adjEnv.set(k, m && Number(m[1]) > colOrd ? `$${Number(m[1]) - 1}` : v);
          }
          const cNorm = canonicalExpr(fg.rest, adjEnv);
          for (const col of fg.cols) {
            const concretePath = '/' + pathSegs.map((s, idx) => {
              if (idx === pathSegs.length - 2) return col;
              if (s.wild) return `{$${s.ord > colOrd ? s.ord - 1 : s.ord}${s.recursive ? '=**' : ''}}`;
              return s.lit;
            }).join('/');
            for (const m of expandAtomicMethods(it.methods)) grants.add(`${concretePath}|${m}|${cNorm}`);
          }
        } else {
          const pStr = '/' + pathSegs.map(s => (s.wild ? `{$${s.ord}${s.recursive ? '=**' : ''}}` : s.lit)).join('/');
          const cNorm = canonicalExpr(ast, env);
          for (const m of expandAtomicMethods(it.methods)) grants.add(`${pStr}|${m}|${cNorm}`);
        }
        continue;
      }
      if (it.kind === 'match' && it.segs) {
        const nextEnv = new Map(env);
        let wc = wildCount;
        const nextSegs = [...pathSegs];
        for (const seg of it.segs) {
          if (seg.wild) {
            const ord = wc++;
            nextEnv.set(seg.wild, `$${ord}`);
            nextSegs.push({ wild: seg.wild, recursive: seg.recursive, ord });
          } else {
            nextSegs.push({ lit: seg.lit });
          }
        }
        walkBlock(it.children, nextSegs, nextEnv, wc);
      }
    }
  }

  const rootItems = parseStatements(toks, docOpen + 1, docClose);
  walkBlock([...svcFns, ...rootItems], [], new Map(), 0);
  // Build deterministic function-body fingerprint (ignoring scope move for sunk non-shadowing fns)
  const fnSigs = new Map();
  for (const [k, v] of fnDefs) {
    const name = k.split('|')[0];
    if (!fnSigs.has(name)) fnSigs.set(name, []);
    fnSigs.get(name).push(v);
  }
  const rest = [...fnSigs.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, vals]) => `${name}:${[...vals].sort().join('&')}`).join('\n');
  return { rest, grants: [...grants].sort() };
}

// ── expandRules: undo every transform so allowSet(orig) === allowSet(expandRules(out, meta)) ──────
export function expandRules(compacted, meta) {
  let { toks, tail } = tokenize(compacted);
  const revFn = new Map([...meta.fnMap].map(([o, s]) => [s, o]));

  // 1. Reverse function names everywhere
  toks = toks.map((x, i) => (
    x.k === 'id' && revFn.has(x.t) && toks[i + 1]?.t === '(' && !prevIs(toks, i, '.')
      ? { ...x, t: revFn.get(x.t) } : x
  ));

  // Helper to drop a set of function definitions and inline their calls (preserving parens around inlined body)
  const inlineFns = (fnMap, mode) => {
    // Drop definitions
    const kept = [];
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].t === 'function' && fnMap.has(toks[i + 1]?.t)) {
        let open = i;
        while (open < toks.length && toks[open].t !== '{') open++;
        const close = closeDelim(toks, open, '{', '}');
        i = close; continue;
      }
      kept.push(toks[i]);
    }
    toks = kept;
    // Inline calls (repeat up to 6 passes to handle nested calls like template calling idiom calling getter)
    for (let pass = 0; pass < 6; pass++) {
      let did = false;
      const next = [];
      for (let i = 0; i < toks.length; i++) {
        const h = toks[i].k === 'id' && !prevIs(toks, i, '.') && toks[i + 1]?.t === '(' ? fnMap.get(toks[i].t) : null;
        if (!h) { next.push(toks[i]); continue; }
        const close = closeParen(toks, i + 1);
        const args = [];
        let cur = [], d = 0;
        for (let k = i + 2; k < close; k++) {
          const t = toks[k].t;
          if (t === '(' || t === '[' || t === '{') d++;
          else if (t === ')' || t === ']' || t === '}') d--;
          if (t === ',' && d === 0) { args.push(cur); cur = []; } else cur.push(toks[k]);
        }
        if (cur.length) args.push(cur);

        let bt;
        if (mode === 'path') {
          let body = h.body;
          h.params.forEach((p, idx) => {
            const a = args[idx].map((x, j) => (j === 0 ? x.t : x.ws + x.t)).join('');
            const literal = args[idx].length === 1 && args[idx][0].k === 's';
            body = body.replace(`$(${p})`, literal ? a.slice(1, -1) : `$(${a})`);
          });
          bt = tokenize(body).toks;
        } else {
          // Token-level parameter substitution (safe for nested calls/maps/lists!)
          const bodyToks = tokenize(h.body).toks;
          bt = [];
          const needWrap = bodyToks.some(x => ['&&', '||', '==', '!=', '<', '<=', '>', '>=', '?', 'in', 'is', '+', '-'].includes(x.t));
          if (needWrap) bt.push(T('('));
          for (let j = 0; j < bodyToks.length; j++) {
            const x = bodyToks[j];
            const pi = x.k === 'id' && bodyToks[j - 1]?.t !== '.' && bodyToks[j + 1]?.t !== '(' ? h.params.indexOf(x.t) : -1;
            if (pi >= 0) {
              const a = args[pi] || [];
              if (a.length) bt.push({ ...a[0], ws: x.ws }, ...a.slice(1));
            } else {
              bt.push(x);
            }
          }
          if (needWrap) bt.push(T(')'));
        }
        if (bt.length) bt[0] = { ...bt[0], ws: toks[i].ws };
        next.push(...bt);
        i = close;
        did = true;
      }
      toks = next;
      if (!did) break;
    }
  };

  // 2. Inline templates first, then zero-arg helpers, then path helpers, then idiom helpers
  inlineFns(new Map((meta.templates || []).map(h => [h.name, h])), 'expr');
  inlineFns(new Map(meta.helpers.filter(h => !h.idiom && h.params.length === 0).map(h => [h.name, h])), 'expr');
  inlineFns(new Map(meta.helpers.filter(h => !h.idiom && h.params.length > 0).map(h => [h.name, h])), 'path');
  inlineFns(new Map(meta.helpers.filter(h => h.idiom).map(h => [h.name, h])), 'expr');

  return emit({ toks, tail });
}

/** Token stream of a rules text, whitespace ignored — what the tests compare. */
export function tokensOf(src) { return tokenize(src).toks.map(x => x.t); }
