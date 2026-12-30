// The page inside the sealed frame that runs Python (Pyodide) and R (webR). It has no Plajah address, so code in a
// shared document can't read the reader's sign-in, storage or page, and can only reach the few addresses in ALLOWED.
// Both engines are open source, unmodified, and come from their public copies (Pyodide MPL-2.0, webR/R GPL). Plajah doesn't host them.
export const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/', WEBR = 'https://cdn.jsdelivr.net/npm/webr@0.6.1/dist/', R_PACKAGES = 'https://repo.r-wasm.org/';
export const ALLOWED = [PYODIDE, WEBR, R_PACKAGES, 'https://pypi.org/', 'https://files.pythonhosted.org/'];
const CSP = `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${PYODIDE} ${WEBR}; worker-src blob:; connect-src blob: data: ${ALLOWED.join(' ')}; img-src blob: data:; font-src data:`;

/** Runs one cell. Keeps the last line's value, printing, tables and pictures in the order they happened. */
export const PY = String.raw`
import ast, sys, io, json, base64, inspect, traceback, warnings, builtins, importlib.util
_LIMIT = 20000
class _Out(io.TextIOBase):
    def __init__(s, o): s.o = o
    def writable(s): return True
    def write(s, t):
        if s.o and s.o[-1]['kind'] == 'text' and s.o[-1].get('open'):
            if len(s.o[-1]['text']) <= _LIMIT: s.o[-1]['text'] += t
        elif t: s.o.append({'kind': 'text', 'text': t, 'open': True})
        return len(t)
def _word(v):
    try:
        if v is None or v != v: return ''
    except Exception: pass
    if isinstance(v, float): return '%.6g' % v
    try:
        import numpy as np
        if isinstance(v, np.floating): return '%.6g' % float(v)
    except ImportError: pass
    return str(v)[:200]
def _frame(d):
    more, wide = max(0, len(d) - 50), max(0, d.shape[1] - 20); d = d.iloc[:50, :20]
    plain = type(d.index).__name__ == 'RangeIndex'
    head = ([] if plain else [' / '.join(str(n) for n in d.index.names if n is not None)]) + [str(c) for c in d.columns]
    rows = [([] if plain else [' / '.join(map(str, i)) if isinstance(i, tuple) else str(i)]) + [_word(v) for v in r] for i, r in zip(d.index, d.itertuples(index=False, name=None))]
    return {'kind': 'table', 'head': head, 'rows': rows, 'more': more, 'wide': wide}
def _show(out, v):
    pd = sys.modules.get('pandas')
    if v is None: return
    if pd and isinstance(v, pd.DataFrame): out.append(_frame(v)); return
    if pd and isinstance(v, pd.Series): out.append(_frame(v.to_frame(v.name if v.name is not None else 'value'))); return
    m = type(v).__module__ or ''
    if m.startswith('matplotlib') or (isinstance(v, (list, tuple)) and v and (type(v[0]).__module__ or '').startswith('matplotlib')) or m.startswith('seaborn'): return
    if type(v).__name__ == 'ndarray' and getattr(v, 'dtype', None) == object and v.size and (type(v.flat[0]).__module__ or '').startswith('matplotlib'): return
    out.append({'kind': 'text', 'text': repr(v)[:_LIMIT]})
def _pictures(out):
    plt = sys.modules.get('matplotlib.pyplot')
    if not plt: return
    for n in plt.get_fignums():
        f = plt.figure(n); b = io.BytesIO(); f.savefig(b, format='png', dpi=144, bbox_inches='tight', facecolor='white')
        w = [x for a in f.axes for x in (a.get_title(), a.get_ylabel() and 'up: ' + a.get_ylabel(), a.get_xlabel() and 'across: ' + a.get_xlabel()) if x]
        out.append({'kind': 'picture', 'src': 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode(), 'alt': 'Chart. ' + ', '.join(w[:6]) if w else 'Chart from Python'})
    plt.close('all')
def _shelf_out(name, v):
    if isinstance(v, str): return v
    if hasattr(v, 'to_numpy'): v = v.to_numpy()
    if hasattr(v, 'tolist'): v = v.tolist()
    if isinstance(v, (bool, int, float)): v = [[v]]
    elif isinstance(v, (list, tuple)): v = [list(r) if isinstance(r, (list, tuple)) else r for r in v]
    else: raise TypeError("share takes numbers, a list or table of numbers, or text.")
    if v and not isinstance(v[0], list): v = [v]
    r, c = len(v), len(v[0]) if v else 0
    if r * c > 1000000: raise ValueError('share can pass on up to 1,000,000 numbers.')
    try: d = [float(v[i][j]) if v[i][j] is not None else float('nan') for j in range(c) for i in range(r)]
    except (TypeError, ValueError, IndexError): raise TypeError('share takes numbers, a list or table of numbers, or text.') from None
    return {'r': r, 'c': c, 'd': [x if x == x and abs(x) != float('inf') else repr(x) for x in d]}
def _shelf_in(v):
    if isinstance(v, str): return v
    d = [float(x) for x in v['d']]; r, c = v['r'], v['c']
    if r * c == 1: return d[0]
    import numpy as np
    return np.array(d) if r == 1 or c == 1 else np.array(d).reshape((c, r)).T
def _find(box, name, what, none):
    for k in box:
        if k.lower() == str(name).lower(): return box[k]
    raise KeyError(what % name + (' There is: ' + ', '.join(box) + '.' if box else ' ' + none))
class _Said(Exception): pass
def _more(given): _shelf.clear(); _shelf.update(json.loads(given)['shared'])
def _fresh(given):
    g = json.loads(given); shelf = g['shared']; ns = {'__name__': '__main__', '__builtins__': builtins}
    def share(name, value): shelf[str(name)] = _shelf_out(name, value)
    def shared(name): return _shelf_in(_find(shelf, name, 'Nothing was shared as “%s”.', "Share it in a cell above first, with share('name', value)."))
    def readings(name):
        import pandas as pd
        d = _find(g['data'], name, 'There are no live readings called “%s”.', 'No live readings are connected to this block.')
        f = pd.DataFrame({'time': pd.to_datetime(d['t'], unit='ms', utc=True), 'value': d['v']}); f.attrs['unit'] = d['unit']; return f
    def sheet(name, header=True):
        import pandas as pd, re
        cells = _find(g['sheets'], name, 'There is no sheet called “%s” in this document.', 'This document has no sheets.'); at = {}
        for k, v in cells.items():
            m = re.match(r'([A-Z]+)(\d+)$', k)
            if m and v != '':
                c = 0
                for ch in m[1]: c = c * 26 + ord(ch) - 64
                at[int(m[2]) - 1, c - 1] = v
        R, C = max([r for r, _ in at], default=-1) + 1, max([c for _, c in at], default=-1) + 1
        rows = [[at.get((r, c)) for c in range(C)] for r in range(R)]
        f = pd.DataFrame(rows[1:], columns=[str(x) if x is not None else 'column %d' % (i + 1) for i, x in enumerate(rows[0])]) if header and rows else pd.DataFrame(rows)
        for i in range(f.shape[1]):
            n = pd.to_numeric(f.iloc[:, i].map(lambda x: re.sub(r'[$,\s]', '', str(x)) if x is not None else None), errors='coerce')
            if n.notna().sum() == f.iloc[:, i].notna().sum(): f.isetitem(i, n)
        return f
    for f in (share, shared, readings, sheet): ns[f.__name__] = f
    import random; random.seed(1); globals()['_seeded'] = False
    plt = sys.modules.get('matplotlib.pyplot')
    if plt: plt.close('all'); sys.modules['matplotlib'].rcdefaults()
    globals()['_ns'], globals()['_shelf'] = ns, shelf
async def _cell(src):
    out = []; w = _Out(out); old = sys.stdout, sys.stderr; ask = builtins.input
    def no(*a): raise _Said('Cells can’t ask questions while they run. Put the answer in the code instead.')
    try:
        sys.stdout = sys.stderr = w; builtins.input = no
        if not _seeded and importlib.util.find_spec('numpy'): import numpy; numpy.random.seed(1); numpy.set_printoptions(legacy='1.25'); globals()['_seeded'] = True
        if 'matplotlib' in sys.modules or 'matplotlib' in src or '.plot' in src or 'seaborn' in src:
            try:
                import matplotlib; matplotlib.use('agg'); import matplotlib.pyplot as plt; plt.show = lambda *a, **k: _pictures(out)
            except ImportError: pass
        warnings.filterwarnings('ignore', message='.*non-interactive.*'); warnings.filterwarnings('ignore', category=DeprecationWarning)
        t = ast.parse(src, 'cell'); last = t.body.pop() if t.body and isinstance(t.body[-1], ast.Expr) and not src.rstrip().endswith(';') else None
        flag = ast.PyCF_ALLOW_TOP_LEVEL_AWAIT
        r = eval(compile(t, 'cell', 'exec', flag), _ns)
        if inspect.iscoroutine(r): await r
        if last:
            v = eval(compile(ast.Expression(last.value), 'cell', 'eval', flag), _ns)
            if inspect.iscoroutine(v): v = await v
            _show(out, v)
        _pictures(out)
    except BaseException as e:
        try: _pictures(out)
        except Exception: pass
        line = 1
        if isinstance(e, SyntaxError) and e.filename == 'cell': line = e.lineno or 1; text = 'Python can’t read this line. ' + str(e.msg)
        else:
            for f in traceback.extract_tb(e.__traceback__):
                if f.filename == 'cell': line = f.lineno or 1
            if isinstance(e, ModuleNotFoundError): text = '“%s” isn’t loaded. Add this line at the top of the cell: %%pip install %s' % (e.name, (e.name or '').split('.')[0])
            elif isinstance(e, FileNotFoundError): text = 'There is no file called “%s”. Use Add a file first.' % e.filename
            elif isinstance(e, MemoryError): text = 'This needs more memory than the browser allows.'
            elif isinstance(e, _Said): text = str(e)
            elif isinstance(e, KeyError) and e.args and isinstance(e.args[0], str) and ' ' in e.args[0]: text = e.args[0]
            else: text = '%s: %s' % (type(e).__name__, e)
        out.append({'kind': 'error', 'text': text[:2000], 'line': line})
    finally: sys.stdout, sys.stderr = old; builtins.input = ask
    for o in out: o.pop('open', None)
    return json.dumps([o for o in out if o['kind'] != 'text' or o['text'].strip()][:200])
def _end():
    from importlib.metadata import version, packages_distributions
    top = {m.split('.')[0] for m in list(sys.modules)}; v = {}
    for n in ('numpy','scipy','pandas','matplotlib','statsmodels','scikit-learn','sympy','seaborn','networkx','biopython','astropy','xarray','lifelines','pint','scikit-image','uncertainties','openpyxl'):
        if {'scikit-learn':'sklearn','biopython':'Bio','scikit-image':'skimage'}.get(n, n) in top:
            try: v[n] = version(n)
            except Exception: pass
    return json.dumps({'shared': _shelf, 'versions': {'Python': sys.version.split()[0], **v}})
`;

/** Runs one cell of R a line at a time, so a mistake can name its line. */
export const R = String.raw`
.pj <- new.env()
.pj$run <- function(code, env) {
  box <- .pj; box$line <- 1L; box$err <- NULL
  ex <- tryCatch(parse(text = code, keep.source = TRUE), error = function(e) { m <- conditionMessage(e); n <- regmatches(m, regexec("<text>:([0-9]+):", m))[[1]]; if (length(n) > 1) box$line <- as.integer(n[2]); box$err <- paste("R can\u2019t read this line.", sub("^<text>:[0-9]+:[0-9]+: *", "", strsplit(m, "\n")[[1]][1])); NULL })
  refs <- attr(ex, "srcref")
  for (i in seq_along(ex)) {
    box$line <- refs[[i]][1]
    ok <- tryCatch({ withCallingHandlers({ r <- withVisible(eval(ex[[i]], env)); if (r$visible) { if (isS4(r$value)) methods::show(r$value) else print(r$value) } },
      warning = function(w) { cat("Warning: ", conditionMessage(w), "\n", sep = ""); invokeRestart("muffleWarning") },
      message = function(m) { if (!inherits(m, "packageStartupMessage")) cat(conditionMessage(m)); invokeRestart("muffleMessage") }); TRUE },
      error = function(e) { m <- conditionMessage(e); p <- regmatches(m, regexec("there is no package called .(.+).$", m))[[1]]; box$err <- if (length(p) > 1) paste0("\u201c", p[2], "\u201d isn\u2019t available for R in the browser.") else m; FALSE })
    if (!ok) break
  }
  invisible(NULL)
}
.pj$find <- function(at, name, what, none) { k <- names(at)[tolower(names(at)) == tolower(name)]; if (length(k)) at[[k[1]]] else stop(sprintf(what, name), " ", if (length(at)) paste0("There is: ", paste(names(at), collapse = ", "), ".") else none, call. = FALSE) }
.pj$fresh <- function() {
  if (!is.null(.pj$env)) try(detach("plajah_cells"), silent = TRUE)
  .pj$shelf <- list(); env <- new.env(parent = globalenv()); .pj$env <- env; attach(NULL, name = "plajah_cells")
  env$share <- function(name, value) {
    if (is.data.frame(value)) value <- as.matrix(value); if (!((is.numeric(value) || is.logical(value)) || (is.character(value) && length(value) == 1))) stop("share takes numbers, a table of numbers, or text.", call. = FALSE)
    if (length(value) > 1e6) stop("share can pass on up to 1,000,000 numbers.", call. = FALSE)
    if (is.character(value)) .pj$shelf[[name]] <- value else { d <- dim(value); if (is.null(d)) d <- c(1L, length(value)); if (length(d) != 2) stop("share takes a table with rows and columns.", call. = FALSE); .pj$shelf[[name]] <- list(r = d[1], c = d[2], d = as.double(value)) }; invisible(NULL) }
  env$shared <- function(name) { v <- .pj$find(.pj$shelf, name, "Nothing was shared as \u201c%s\u201d.", "Share it in a cell above first, with share('name', value)."); if (is.character(v)) v else if (v$r == 1 || v$c == 1) v$d else matrix(v$d, v$r, v$c) }
  env$readings <- function(name) { v <- .pj$find(.pj$data, name, "There are no live readings called \u201c%s\u201d.", "No live readings are connected to this block."); f <- data.frame(time = as.POSIXct(v$t / 1000, origin = "1970-01-01", tz = "UTC"), value = v$v); attr(f, "unit") <- v$unit; f }
  env$sheet <- function(name, header = TRUE) { v <- .pj$find(.pj$sheets, name, "There is no sheet called \u201c%s\u201d in this document.", "This document has no sheets."); utils::read.csv(text = v, header = header, check.names = FALSE, na.strings = c("", "NA")) }
  set.seed(1); invisible(NULL)
}
`;

const WORKER = String.raw`
// Pyodide asks for a module worker, which a sealed page can't have. import() is all it needs.
self.importScripts = () => { throw new Error('unused'); };
let py; const say = m => postMessage(m);
const EXTRA = { seaborn: 'seaborn', lifelines: 'lifelines', openpyxl: 'openpyxl', pint: 'pint' };
onmessage = async ({ data: m }) => {
  try {
    if (!py) { say({ status: 'Getting Python. The first time takes a little while.' }); const { loadPyodide } = await import(m.base + 'pyodide.mjs'); py = await loadPyodide({ indexURL: m.base, env: { MPLBACKEND: 'agg', HOME: '/home/pyodide' } }); py.runPython(m.py); }
    for (const f of m.files) py.FS.writeFile('/home/pyodide/' + f.name, new Uint8Array(f.data));
    const quiet = { messageCallback: () => {}, errorCallback: () => {} }, all = m.cells.map(c => c.text).join('\n'), need = new Set();
    if (/\b(shared|readings|sheet)\s*\(/.test(all)) need.add('numpy'); if (/\b(readings|sheet)\s*\(/.test(all)) need.add('pandas'); if (/\.(plot|hist|boxplot)\b/.test(all) && /pandas|readings|sheet/.test(all)) need.add('matplotlib');
    if (need.size) { say({ status: 'Getting ' + [...need].join(', ') + '…' }); await py.loadPackage([...need], quiet); }
    py.globals.get(m.more ? '_more' : '_fresh')(m.given); say({ ready: true });
    for (const c of m.cells) {
      const asked = [], src = c.text.split('\n').map(l => { const p = /^\s*[%!]\s*pip3?\s+install\s+(.+)$/.exec(l); if (p) { asked.push(...p[1].split(/\s+/).filter(x => x && !x.startsWith('-') && !/[:/\\]/.test(x))); return '#'; } return /^\s*(%%?[a-zA-Z]|!)/.test(l) ? '# ' + l : l; }).join('\n');
      let bad = null;
      try {
        const mods = py.pyodide_py.code.find_imports(src).toJs().map(x => x.split('.')[0]); for (const k of mods) if (Object.hasOwn(EXTRA, k)) asked.push(EXTRA[k]); if (/(read_excel|to_excel)\s*\(/.test(src)) asked.push('openpyxl');
        const got = Object.keys(py.loadedPackages).length; let told = false; await py.loadPackagesFromImports(src, { errorCallback: () => {}, messageCallback: t => { if (!told && /^Loading/.test(t)) { told = true; say({ status: 'Getting ' + t.replace(/^Loading /, '').split(', ').slice(0, 4).join(', ') + '…' }); } } });
        const more = [...new Set(asked)].filter(x => !py.loadedPackages[x]); if (more.length) { say({ status: 'Getting ' + more.join(', ') + '…' }); await py.loadPackage('micropip', quiet); const mp = py.pyimport('micropip'); await mp.install(more); }
      } catch (e) { bad = String(e.message || e).trim().split('\n').pop().slice(0, 400); }
      say({ ready: true }); const t = performance.now(), out = bad ? [{ kind: 'error', line: 1, text: 'A package could not be loaded. ' + bad }] : JSON.parse(await py.globals.get('_cell')(src));
      say({ cell: c.id, out, ms: Math.round(performance.now() - t) }); if (out.some(o => o.kind === 'error')) break;
    }
    say({ done: true, ...JSON.parse(py.globals.get('_end')()) });
  } catch (e) { say({ done: true, why: py ? 'Python stopped. ' + String(e.message || e).slice(0, 300) : 'Python could not be loaded. Check your connection and try again.' }); }
};`;

const MAIN = String.raw`
const C = JSON.parse(document.getElementById('c').textContent); let port, worker, web, have;
// A sealed page's address is the word null, which webR would take as a real one.
const Real = URL; globalThis.URL = class extends Real { constructor(a, b) { b === 'null' ? super(a) : super(a, b); } };
const say = m => port.postMessage(m);
// A sealed page may only start a classic worker; it loads the engine with import().
function python(m) {
  if (!worker) { worker = new Worker(URL.createObjectURL(new Blob([C.worker], { type: 'text/javascript' }))); worker.onmessage = e => say(e.data); worker.onerror = () => { worker = null; say({ done: true, why: 'Python could not start in this browser.' }); }; }
  worker.postMessage({ ...m, base: C.pyodide, py: C.py });
}
const png = async b => { const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0); return c.toDataURL('image/png'); };
const BASE = new Set('base stats graphics grDevices utils datasets methods grid splines stats4 tools parallel compiler tcltk webr'.split(' '));
async function r(m) {
  let up = !!web;
  try {
    if (!web) { say({ status: 'Getting R. The first time takes a little while.' }); const { WebR, ChannelType } = await import(C.webr + 'webr.js'); const w = new WebR({ baseUrl: C.webr, repoUrl: C.repo, channelType: ChannelType.PostMessage, interactive: false }); await w.init(); await w.evalRVoid(C.r); web = w; have = new Set(BASE); up = true; }
    for (const f of m.files) await web.FS.writeFile('/home/web_user/' + f.name, new Uint8Array(f.data));
    await web.evalRVoid(m.more ? '.pj$shelf <- list()' : '.pj$fresh()'); const g = JSON.parse(m.given), sh = await new web.Shelter();
    try {
      // Names travel as values, never as code.
      const put = async (name, code, env) => web.evalRVoid(code, { env: { ...env, n: name } });
      await web.evalRVoid('.pj$data <- list(); .pj$sheets <- list()');
      for (const [k, v] of Object.entries(g.shared)) typeof v === 'string' ? await put(k, '.pj$shelf[[n]] <- v', { v }) : await put(k, '.pj$shelf[[n]] <- list(r = r, c = c, d = as.double(d))', { r: v.r, c: v.c, d: await new sh.RDouble(v.d.map(Number)) });
      for (const [k, v] of Object.entries(g.data)) await put(k, '.pj$data[[n]] <- list(t = as.double(t), v = as.double(v), unit = u)', { t: await new sh.RDouble(v.t), v: await new sh.RDouble(v.v), u: v.unit });
      for (const [k, v] of Object.entries(g.csv)) await put(k, '.pj$sheets[[n]] <- v', { v });
      say({ ready: true });
      for (const c of m.cells) {
        const want = [...new Set([...c.text.replace(/#.*$/gm, '').matchAll(/\b(?:library|require|requireNamespace|loadNamespace)\s*\(\s*["']?([A-Za-z][\w.]*)|\b([A-Za-z][\w.]*):::?[A-Za-z.]/g)].map(x => x[1] || x[2]))].filter(x => !have.has(x));
        if (want.length) { say({ status: 'Getting ' + want.join(', ') + ' for R…' }); try { await web.installPackages(want, { quiet: true }); } catch (e) { /* R says which one is missing when the cell runs */ } want.forEach(x => have.add(x)); say({ ready: true }); }
        const t = performance.now(), q = await sh.captureR('.pj$run(code, .pj$env)', { env: { code: c.text.replace(/\r/g, '') }, captureStreams: true, captureConditions: false, withAutoprint: false, captureGraphics: { width: 600, height: 420, bg: 'white' } });
        const ms = Math.round(performance.now() - t), out = [], text = q.output.filter(o => o.type === 'stdout' || o.type === 'stderr').map(o => o.data).join('\n'); if (text.trim()) out.push({ kind: 'text', text: text.slice(0, 20000) });
        for (const b of q.images.slice(0, 20)) out.push({ kind: 'picture', src: await png(b), alt: 'Chart from R' });
        const err = await web.evalR('.pj$err'), e = await err.toJs(); if (e.type === 'character') out.push({ kind: 'error', text: String(e.values[0]).slice(0, 2000), line: await web.evalRNumber('as.double(.pj$line)') });
        say({ cell: c.id, out, ms }); if (e.type === 'character') break;
      }
      const shared = {}; for (const n of (await web.evalRRaw('as.character(names(.pj$shelf))', 'string[]'))) { const one = { env: { n } }; if (await web.evalRBoolean('is.character(.pj$shelf[[n]])', one)) shared[n] = await web.evalRString('.pj$shelf[[n]]', one); else { const d = await web.evalRRaw('.pj$shelf[[n]]$d', 'number[]', one); shared[n] = { r: await web.evalRNumber('as.double(.pj$shelf[[n]]$r)', one), c: await web.evalRNumber('as.double(.pj$shelf[[n]]$c)', one), d: d.map(x => (Number.isFinite(x) ? x : String(x ?? 'NaN'))) }; } }
      const versions = { R: await web.evalRString('paste(R.version$major, R.version$minor, sep = ".")') }; for (const p of [...have].filter(x => !BASE.has(x))) { const v = await web.evalRString('tryCatch(as.character(utils::packageVersion(p)), error = function(e) "")', { env: { p } }); if (v) versions[p] = v; }
      say({ done: true, shared, versions });
    } finally { await sh.purge(); }
  } catch (e) { say({ done: true, why: up ? 'R stopped. ' + String(e.message || e).slice(0, 300) : 'R could not be loaded. Check your connection and try again.', detail: String(e.stack || e) }); console.error(e); }
}
addEventListener('message', e => { if (port || e.source !== parent || !e.ports[0]) return; port = e.ports[0]; port.onmessage = x => (x.data.lang === 'r' ? r : python)(x.data); });`;

const safe = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c');
export const boxPage = () => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><script type="application/json" id="c">${safe({ worker: WORKER, py: PY, r: R, pyodide: PYODIDE, webr: WEBR, repo: R_PACKAGES })}</script><script type="module">${MAIN}</script>`;
