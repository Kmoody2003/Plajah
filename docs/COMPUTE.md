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

## Exact algebra (`algebra.ts`, `algebraCore.ts`)

Maths in quotes is worked out exactly, with fractions of any size. No package, no AI, no network.

```
solve('x^2 - 5x + 6 = 0')          [t, n] = solve(…) also gives the numbers as a column
simplify('…')  expand('…')  factor('…')
diff('x^3')  diff('x^4', 2)        the slope; diff([1 4 9]) still means differences
integrate('x^2')  integrate('x^2', 0, 3)      integral('…') does the same; integral(@…) is still numeric
limit('sin(x)/x', 0)  limit('1/x', 0, 'left')  limit('(1+1/x)^x', inf)
taylor('e^x', 0, 4)                around 0, up to the 4th power
tonumber('sqrt 2')  tofunction('x^2 + 1')     a number, or a function to plot
```

With several letters, name one: `diff('a^2 x', 'a')`. Every answer is text, so it can go into the next function. `Output.worked` carries the typeset form, the decimal value and the steps. `Typeset.tsx` draws it with the browser's own MathML.

Answers are checked before they are shown: roots are put back, integrals are differentiated, and forms are compared at many points. When it can't find or check an answer, it says so. `log` and `ln` both mean the natural logarithm; `log10` is base ten. `AlgebraDesk.tsx` is the same thing without code: `<AlgebraDesk start onInsert onKeep />`.

`algebraMore.ts` adds inequalities in one unknown, and complex answers for whole powers up to 30.

It does not do inequalities with sines, equations of degree three or more with letters as coefficients, or systems with sines and cosines. Some areas have no formula, such as e^(-x^2); between two ends they come as a rounded number.

## Block diagrams (`blocks.ts`, `BlockDiagram.tsx`)

A diagram is text inside an ordinary cell, one block a line: name, kind, settings, `<-` inputs, `@` place.

```
loop = diagram([
  'run 20 step 0.05 in seconds'
  'target: constant value 1'
  'error: sum signs +- <- target, out'
  'control: pid p 2 i 1 d 0 <- error'
  'out: transfer top 1 bottom 1 1 <- control'
  'result: scope <- out, target'
]);
```

`TelaCompute` shows the editor for any cell with such a call. The code around it is left alone. `loop.t` holds the times and `loop.result` one column for each line of that chart. A table block can take numbers from the cell: `diagram([…], wind=[t v])`.

It runs fixed-step Runge-Kutta (fourth order). Steps begin and end where a source jumps, and where a switch or thermostat changes over, so no step crosses a jump. The step is halved until halving again changes nothing visible (0.1%), up to 64 times; if that is not enough, it says so. Blocks that feed each other at once are refused, with their names.

A diagram can hold another diagram, a wire can carry a list, and sampled blocks and live readings work.

Limits: 200 blocks, 100,000 steps, lists but not matrices. Live readings refresh every 15 seconds.

## Dating (`services/compute/dating.ts`)

- Radiocarbon curves: IntCal20, SHCal20 and Marine20, packed in `curves.ts` from the files at intcal.org. The IntCal20 paper is CC BY. The files carry no licence of their own, so confirm the terms with intcal.org before release (until then `worker.ts` does not import them, so they are not in the build). The credit line under each result must stay.
- Results are the shortest set of years holding the chance asked for. Seven dates were checked to the year against a separate calculation on the raw files. They were not compared with OxCal or CALIB.
- "Dates from layers in a known order" only uses the order. It has no phase boundaries or outlier model, so it does not replace OxCal for publication.
- There is no curve for carbon after 1950, and no archaeomagnetic dating, which needs a regional curve.
- Potassium-argon uses the 1977 constants (Steiger and Jäger), uranium-thorium the 2013 half-lives (Cheng), rubidium-strontium 1.3972e-11 (Villa 2015).

## Statistics (`services/stats`)

- `power.ts`: sample size, power and the smallest difference a study could find. Two-sided tests, equal spread.
- `mixed.ts`: the same subjects measured many times. Groups inside groups, yes/no and count outcomes, and pairs after a category. Up to 100,000 rows (50,000 for yes/no and counts). Checked against R's lme4 and lmerTest.
- Yes/no and count models are approximate (Laplace), and rough with fewer than about 5 rows for each subject. Slopes are for the subject only. Not covered: ordered outcomes, negative binomial and extra zeros.

## Tests

`tests/templates.test.ts` takes about 40 seconds. Set `TEMPLATES_PART=1/4` to `4/4` to run its parts side by side. See also `compute`, `algebra`, `blocks`, `buildSims` and `liveSims`.

## Limits

One chart holds 8 lines. Real numbers only. A run stops after a minute. A long Compute block scrolls inside its page, so a print shows only what fits.
