import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SheetEngine, createWorkbook, getCellA1, importXlsx, exportXlsx, setCellInput, setCellInputs, Money, Quantity, Uncertain, CellError, type Scalar, type Workbook,
} from '../services/tela/sheet';
import { fromSync, toSync } from '../services/tela/sheet/syncForm';

function sheet(inputs: [string, string][]): { wb: Workbook; e: SheetEngine; v: (a1: string) => Scalar; d: (a1: string) => string } {
  const wb0 = createWorkbook();
  const wb = setCellInputs(wb0, wb0.sheets[0].id, inputs).workbook;
  const e = new SheetEngine(wb);
  const at = (a1: string) => { const m = /^([A-Z]+)(\d+)$/.exec(a1)!; let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [Number(m[2]) - 1, c - 1] as const; };
  return { wb, e, v: a1 => e.getValue(0, ...at(a1)), d: a1 => e.getDisplay(0, ...at(a1), 40).text };
}
const err = (v: Scalar) => (v instanceof CellError ? v.code : String(v));

describe('money', () => {
  it('is exact to the cent and keeps its currency', () => {
    const s = sheet([['A1', '0.10 USD'], ['A2', '=A1*3'], ['A3', '=A2-0.30'], ['A4', '=SUM(A1:A2)'], ['A5', '=A1+10']]);
    assert.ok(s.v('A2') instanceof Money);
    assert.equal(s.d('A2'), '$0.30');
    assert.equal(s.d('A3'), '$0.00');
    assert.equal(s.d('A4'), '$0.40');
    assert.equal(s.d('A5'), '$10.10');
  });
  it('rounds per currency (yen has no minor unit, dinar has three)', () => {
    const s = sheet([['A1', '=MONEY(1234.6,"JPY")'], ['A2', '=MONEY(1.2345,"KWD")'], ['A3', '=MONEY(-1234.5,"EUR")']]);
    assert.equal(s.d('A1'), '¥1,235');
    assert.equal(s.d('A2'), '1.235 KWD');
    assert.equal(s.d('A3'), '-€1,234.50');
  });
  it('refuses to mix currencies without a rate', () => {
    const s = sheet([['A1', '5 USD'], ['A2', 'EUR 5'], ['A3', '=A1+A2'], ['A4', '=SUM(A1:A2)'], ['A5', '=A1/A2']]);
    assert.equal(err(s.v('A3')), '#CURRENCY!');
    assert.equal(err(s.v('A4')), '#CURRENCY!');
    assert.equal(err(s.v('A5')), '#CURRENCY!');
  });
  it('ratios are plain numbers; money × money is meaningless', () => {
    const s = sheet([['A1', '50 USD'], ['A2', '200 USD'], ['A3', '=A1/A2'], ['A4', '=A1*A2'], ['A5', '=A2>A1'], ['A6', '=MONEY.AMOUNT(A2)'], ['A7', '=MONEY.CURRENCY(A2)']]);
    assert.equal(s.v('A3'), 0.25);
    assert.equal(err(s.v('A4')), '#VALUE!');
    assert.equal(s.v('A5'), true);
    assert.equal(s.v('A6'), 200);
    assert.equal(s.v('A7'), 'USD');
  });
  it('averages, mins and maxes stay money; other functions see the number', () => {
    const s = sheet([['A1', '10 USD'], ['A2', '20 USD'], ['A3', '25 USD'], ['B1', '=AVERAGE(A1:A3)'], ['B2', '=MAX(A1:A3)'], ['B3', '=STDEV(A1:A3)'], ['B4', '=ROUND(A1/3,2)']]);
    assert.equal(s.d('B1'), '$18.33');
    assert.equal(s.d('B2'), '$25.00');
    assert.ok(Math.abs((s.v('B3') as number) - 7.637626) < 1e-5);
    assert.ok(s.v('B4') === 3.33 || (s.v('B4') as Money).num?.() === 3.33);
  });
  it('a typo is text, not money', () => {
    const s = sheet([['A1', '12 USX'], ['A2', '12 apples']]);
    assert.equal(s.v('A1'), '12 USX');
    assert.equal(s.v('A2'), '12 apples');
  });
});

describe('quantities with units', () => {
  it('checks dimensions and converts on the way', () => {
    const s = sheet([['A1', '3 m'], ['A2', '2 ft'], ['A3', '=A1+A2'], ['A4', '5 s'], ['A5', '=A1+A4'], ['A6', '=A1/A4'], ['A7', '=UNIT.CONVERT(A6,"km/h")']]);
    assert.ok(s.v('A3') instanceof Quantity);
    assert.equal((s.v('A3') as Quantity).unit.text(), 'm');
    assert.ok(Math.abs((s.v('A3') as Quantity).value - 3.6096) < 1e-12);
    assert.equal(err(s.v('A5')), '#UNIT!');
    assert.equal(s.d('A6'), '0.6 m/s');
    assert.ok(Math.abs((s.v('A7') as Quantity).value - 2.16) < 1e-12);
  });
  it('multiplies units and cancels to plain numbers', () => {
    const s = sheet([['A1', '=QUANTITY(2,"kg")'], ['A2', '9.81 m/s^2'], ['A3', '=A1*A2'], ['A4', '=UNIT.CONVERT(A3,"N")'], ['A5', '=QUANTITY(1,"km")/QUANTITY(250,"m")'], ['A6', '=QUANTITY(3,"m")^2']]);
    assert.equal((s.v('A3') as Quantity).unit.text(), 'kg*m/s^2');
    assert.ok(Math.abs((s.v('A4') as Quantity).value - 19.62) < 1e-12);
    assert.equal(s.v('A5'), 4);
    assert.equal(s.d('A6'), '9 m^2');
  });
  it('converts temperatures with offsets', () => {
    const s = sheet([['A1', '100 degC'], ['A2', '=UNIT.CONVERT(A1,"degF")'], ['A3', '=UNIT.VALUE(A1,"K")']]);
    assert.ok(Math.abs((s.v('A2') as Quantity).value - 212) < 1e-9);
    assert.ok(Math.abs((s.v('A3') as number) - 373.15) < 1e-9);
  });
  it('sums keep the first unit; times are still times', () => {
    const s = sheet([['A1', '1 km'], ['A2', '500 m'], ['A3', '=SUM(A1:A2)'], ['B1', '10 am'], ['B2', '2 min'], ['B3', '=UNIT.CONVERT(B2,"s")']]);
    assert.equal(s.d('A3'), '1.5 km');
    assert.equal(typeof s.v('B1'), 'number');   // a time of day, not attometres
    assert.equal((s.v('B3') as Quantity).value, 120);
  });
});

describe('uncertainty', () => {
  it('propagates through sums, products and powers', () => {
    const s = sheet([['A1', '10 ± 0.3'], ['A2', '=UNC(5,0.4)'], ['A3', '=A1+A2'], ['A4', '=A1*A2'], ['A5', '=A2^2'], ['A6', '=UNC.SIGMA(A3)']]);
    const a3 = s.v('A3') as Uncertain, a4 = s.v('A4') as Uncertain, a5 = s.v('A5') as Uncertain;
    assert.equal(a3.value, 15); assert.ok(Math.abs(a3.sigma - 0.5) < 1e-12);
    assert.equal(a4.value, 50); assert.ok(Math.abs(a4.sigma - Math.hypot(0.3 * 5, 0.4 * 10)) < 1e-12);
    assert.equal(a5.value, 25); assert.ok(Math.abs(a5.sigma - 4) < 1e-12);
    assert.equal(s.d('A3'), '15.00 ± 0.50');
    assert.ok(Math.abs((s.v('A6') as number) - 0.5) < 1e-12);
  });
  it('averages independent measurements', () => {
    const s = sheet([['A1', '1.0 ± 0.1'], ['A2', '1.2 ± 0.1'], ['A3', '=AVERAGE(A1:A2)']]);
    const v = s.v('A3') as Uncertain;
    assert.ok(Math.abs(v.value - 1.1) < 1e-12 && Math.abs(v.sigma - Math.SQRT2 * 0.05) < 1e-12);
  });
});

describe('persistence', () => {
  it('round-trips through the sync form and engine snapshots', () => {
    const s = sheet([['A1', '12.50 EUR'], ['A2', '9.81 m/s^2'], ['A3', '1.2 ± 0.1'], ['A4', '=A1*2']]);
    const back = fromSync(toSync(s.wb));
    const e2 = new SheetEngine(back);
    assert.equal(e2.getDisplay(0, 0, 0, 40).text, '€12.50');
    assert.equal(e2.getDisplay(0, 1, 0, 40).text, '9.81 m/s^2');
    assert.equal(e2.getDisplay(0, 3, 0, 40).text, '€25.00');
    const snap = s.e.snapshot();
    assert.deepEqual(getCellA1(snap.sheets[0].cells, 'A4')?.c, { $: 'money', a: 2500, c: 'EUR' });
  });
  it('exports to xlsx Excel can open (money as numbers, the rest as text)', () => {
    const s = sheet([['A1', '12.50 EUR'], ['A2', '9.81 m/s^2'], ['A3', '=A1+A2']]);
    const { workbook } = importXlsx(exportXlsx(s.wb, { engine: s.e }));
    const e2 = new SheetEngine(workbook);
    assert.equal(e2.getValue(0, 1, 0), '9.81 m/s^2');
    assert.ok(e2.getValue(0, 0, 0) === 12.5 || (e2.getValue(0, 0, 0) as Money).num?.() === 12.5);
  });
  it('typing a plain number is unchanged', () => {
    const wb0 = createWorkbook();
    const wb = setCellInput(wb0, wb0.sheets[0].id, 'A1', '1200').workbook;
    assert.equal(getCellA1(wb.sheets[0].cells, 'A1')?.v, 1200);
  });
});
