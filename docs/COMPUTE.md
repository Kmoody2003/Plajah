# Compute

Compute is a block in Tutto documents (`TelaComputeDevice`). Museion's Compute band, each field's formulas and a research project's Compute are the same block, never a second notebook. The language is MATLAB-style. Cells run in a worker (`services/compute/worker.ts`).

## Python and R

A cell can be in Python (Pyodide) or R (webR), both open source and approved by Kenne on 29 December 2026. They run in a hidden sealed frame (`box.ts`, `boxPage.ts`) that can't read the reader's sign-in, storage or page. `readings('Gauge 3')` and `sheet('Sheet 1')` fetch project data. `share('x', x)` and `shared('x')` pass numbers or text between languages.

The first run downloads the language. Files can be up to 200 MB. Loading stops after 240 seconds and a run after 300. Neither can use a graphics card.

## Templates

A template is an ordinary cell. Comments mark the parts people can use without code (`services/compute/controls.ts`):

```
%% Moving energy                              the title
%$ E = \tfrac12 mv^2                          the formula, as LaTeX
m = 70; %? Mass | kg | 1 to 500               a number with a slider
where = 'a'; %? Where | a, b                  a menu
x = [1 2]; %? Ages | years | list             a list of numbers
E = m*2 %= Energy | J                         a named answer
```

Changing a slider rewrites that line and runs the cell again. Anything that is not a plain number, choice or text is refused.

The library is in `data/museion/templates/`. A block starts with `# fields | common or advanced | Title | what it does`. Lines starting with `!` are known answers for the tests: name, value, tolerance in percent. Every template needs one, and must run at both ends of every input.

`play(5)` plays a chart over 5 seconds, `animate(x, Y)` shows each column of Y in turn, `axis equal` keeps circles round, and `simulate('bridge')` shows a Plajah Build simulation.

## Dating (`services/compute/dating.ts`)

- Radiocarbon curves: IntCal20, SHCal20 and Marine20, packed in `curves.ts` from the files at intcal.org. The IntCal20 paper is CC BY. The files carry no licence of their own, so confirm the terms with intcal.org before release. The credit line under each result must stay.
- Results are the shortest set of years holding the chance asked for. Seven dates were checked to the year against a separate calculation on the raw files. They were not compared with OxCal or CALIB.
- "Dates from layers in a known order" only uses the order. It has no phase boundaries or outlier model, so it does not replace OxCal for publication.
- There is no curve for carbon after 1950, and no archaeomagnetic dating, which needs a regional curve.
- Potassium-argon uses the 1977 constants (Steiger and Jäger), uranium-thorium the 2013 half-lives (Cheng), rubidium-strontium 1.3972e-11 (Villa 2015).

## Tests

`tests/templates.test.ts` takes about 40 seconds. Set `TEMPLATES_PART=1/4` to `4/4` to run its parts side by side. See also `compute`, `buildSims` and `liveSims`.

## Limits

One chart holds 8 lines. Real numbers only. A run stops after a minute. A long Compute block scrolls inside its page, so a print shows only what fits.
