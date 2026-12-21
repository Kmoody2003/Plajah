# Builds the Plajah Games assessment pages (docs/games/*.html) from the data modules next to it.
# Same look as docs/apex/apex-assessment-2026-12-21.html, but no page script: charts are plain HTML, so nothing can fail to render.
# Usage: python docs/games/build_assessments.py
import html, importlib, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
STYLE = open(os.path.join(HERE, '_style.html'), encoding='utf-8').read()
E = html.escape

def chart(rows, legend):
    out = []
    cols = ['grad', 'var(--cyan)', 'var(--orange)', 'var(--lilac)']
    for r in rows:
        lab, vals = r[0], r[1:]
        dots = []
        for i, v in enumerate(vals):
            if v is None: continue
            if i == 0:
                dots.append(f'<span class="dot apex" style="left:{v}%"><b>{v}</b></span>')
            else:
                dots.append(f'<span class="dot" style="left:{v}%;background:{cols[i]}"></span>')
        out.append(f'<div class="row"><div class="lab">{E(lab)}</div><div class="track">{"".join(reversed(dots))}</div></div>')
    key = ''.join(f'<span><i style="background:{"linear-gradient(135deg,#6B0099,#D40055)" if i == 0 else cols[i]}"></i>{E(l)}</span>' for i, l in enumerate(legend))
    return ''.join(out) + f'<div class="key">{key}</div>'

def ul(items):
    return '<ul>' + ''.join(f'<li>{x}</li>' for x in items) + '</ul>'

def section(id_, eye, h2, body):
    return f'<section id="{id_}"><div class="wrap"><p class="eye">{E(eye)}</p><h2>{E(h2)}</h2>{body}</div></section>'

def page(d):
    nav = ''.join(f'<a href="#{i}">{E(t)}</a>' for i, t in d['nav'])
    parts = []
    for s in d['sections']:
        parts.append(section(s['id'], s['eye'], s['h2'], s['body']))
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{E(d['title'])}</title>
<meta name="claude:search" content="{E(d['search'])}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@600;700;800;900&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
{STYLE}
<style>.chart .row .track .dot{{transition:none}} .tl{{display:grid;gap:10px}} .tl div{{display:grid;grid-template-columns:9em minmax(0,1fr);gap:14px;padding:12px 16px;border-radius:16px;background:var(--glass);border:1px solid var(--line)}} .tl b{{font-family:Outfit,sans-serif}} @media(max-width:600px){{.tl div{{grid-template-columns:minmax(0,1fr)}}}}</style>
</head>
<body>
<header class="hero"><div class="wrap">
 <div class="brand"><i></i>Plajah · Games · internal assessment · {E(d['date'])}</div>
 <div class="hgrid">
  <div>
   <p class="eye">{E(d['eye'])}</p>
   <h1>{E(d['h1'])}</h1>
   <p class="lead">{d['lead']}</p>
   <p>{''.join(f'<span class="pill">{E(p)}</span>' for p in d['pills'])}</p>
   <p class="small dim">{d['note']}</p>
  </div>
  <div class="card chart" aria-label="Where it stands, 0 to 100"><h3>{E(d['chart_title'])}</h3>{chart(d['chart'], d['legend'])}</div>
 </div>
</div></header>
<div class="bar"><nav class="scroll" aria-label="Sections">{nav}</nav></div>
<main>{''.join(parts)}</main>
<footer><div class="wrap small dim">{d['footer']}</div></footer>
</body>
</html>'''

# shared building blocks for the data modules
def spots(items):
    sev = {'h': 'High', 'm': 'Medium', 'l': 'Low'}
    return ''.join(f'<div class="spot"><span class="sev {k}">{sev[k]}</span><div><h3>{E(t)}</h3><p>{b}</p></div></div>' for k, t, b in items)

def cards(items, cls='grid3'):
    return f'<div class="{cls}">' + ''.join(f'<div class="card"><h3>{E(t)}</h3>{b}</div>' for t, b in items) + '</div>'

def plans(items):
    return '<div class="grid3">' + ''.join(f'<div class="card plan"><p class="tag">{E(tag)}</p><h3>{E(t)}</h3>{b}</div>' for tag, t, b in items) + '</div>'

def table(head, rows, stack=True):
    th = ''.join(f'<th>{E(h)}</th>' for h in head)
    tr = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<div class="scroll"><table class="{"stack" if stack else ""}"><thead><tr>{th}</tr></thead><tbody>{tr}</tbody></table></div>'

def timeline(items):
    return '<div class="tl">' + ''.join(f'<div><b>{E(w)}</b><span>{b}</span></div>' for w, b in items) + '</div>'

if __name__ == '__main__':
    sys.path.insert(0, HERE)
    names = sys.argv[1:] or [f[:-3] for f in sorted(os.listdir(HERE)) if f.startswith('a_') and f.endswith('.py')]
    for n in names:
        m = importlib.import_module(n)
        out = os.path.join(HERE, m.FILE)
        open(out, 'w', encoding='utf-8').write(page(m.DATA))
        print('wrote', out)
