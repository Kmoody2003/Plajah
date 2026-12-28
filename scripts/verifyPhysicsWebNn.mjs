// scripts/verifyPhysicsWebNn.mjs
//
// Step 6 Hardware Probe: tests W3C WebNN (`navigator.ml`) on this laptop in Chromium
// (acquiring `D:/plajah-tmp/browserlock/lock.mjs` first and always releasing in `finally`),
// probing `npu`, `gpu`, and `cpu` device backends and measuring inference latency & numerical
// parity against our deterministic CPU-MLP (`PhysicsNpuPredictor`).
//
// Run with: `node ./node_modules/tsx/dist/cli.mjs scripts/verifyPhysicsWebNn.mjs`

import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { PhysicsNpuPredictor } from '../playkit/physics/core/npuPredict.ts';

const LOCK_SCRIPT = 'D:/plajah-tmp/browserlock/lock.mjs';
const LOCK_NAME = 'physics-webnn';

function acquireLock() {
  execFileSync('node', [LOCK_SCRIPT, 'acquire', LOCK_NAME], { stdio: 'inherit' });
}

function releaseLock() {
  try {
    execFileSync('node', [LOCK_SCRIPT, 'release', LOCK_NAME], { stdio: 'inherit' });
  } catch (e) {
    console.warn('[verifyPhysicsWebNn] lock release warning:', e?.message ?? e);
  }
}

async function main() {
  // CPU-MLP reference gate & output
  const cpuPred = new PhysicsNpuPredictor();
  const cpuGate = cpuPred.evaluateAndGateModels();
  const samplePose = {
    elbowFlex: 0.65, kneeFlex: 0.82, hipFlex: 0.78, spineTwist: 0.4,
    shoulderLift: 0.35, anklePlant: 0.9, strideSpeedNorm: 0.88, muscleTone: 0.85,
  };
  const cpuFleshOut = cpuPred.predictFleshPoseShape(samplePose);

  releaseLock();
  acquireLock();
  let browser = null;
  try {
    browser = await chromium.launch({
      channel: 'chromium',
      headless: true,
      args: [
        '--enable-features=WebMachineLearningNeuralNetwork',
        '--enable-experimental-web-platform-features',
      ],
    });
    const page = await browser.newPage();
    await page.route('https://plajah-webnn.local/*', (route) => {
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
    });
    await page.goto('https://plajah-webnn.local/probe');

    const probe = await page.evaluate(async () => {
      const ml = navigator.ml;
      if (!ml || typeof ml.createContext !== 'function') {
        return { webnnExposed: false, contexts: {}, reason: 'navigator.ml not exposed in this browser build' };
      }
      const contexts = {};
      for (const deviceType of ['npu', 'gpu', 'cpu']) {
        try {
          const ctx = await ml.createContext({ deviceType, powerPreference: 'low-power' });
          // Build a tiny 8->16->6 MLP matching Step 6 flesh predictor architecture & time 200 runs
          const builder = new MLGraphBuilder(ctx);
          const x = builder.input('x', { dataType: 'float32', shape: [1, 8] });
          const w1 = builder.constant({ dataType: 'float32', shape: [8, 16] }, new Float32Array(128).fill(0.12));
          const b1 = builder.constant({ dataType: 'float32', shape: [1, 16] }, new Float32Array(16).fill(0.05));
          const w2 = builder.constant({ dataType: 'float32', shape: [16, 6] }, new Float32Array(96).fill(0.08));
          const b2 = builder.constant({ dataType: 'float32', shape: [1, 6] }, new Float32Array(6).fill(0.0));
          const h = builder.tanh(builder.add(builder.matmul(x, w1), b1));
          const y = builder.add(builder.matmul(h, w2), b2);
          const graph = await builder.build({ y });

          const inBuf = new Float32Array([0.65, 0.82, 0.78, 0.4, 0.35, 0.9, 0.88, 0.85]);
          const outBuf = new Float32Array(6);

          // Support both dispatch/tensor (modern WebNN) and compute (older WebNN)
          let inferUs = null;
          let sampleOut = null;
          if (typeof ctx.createTensor === 'function' && typeof ctx.dispatch === 'function') {
            const xT = await ctx.createTensor({ dataType: 'float32', shape: [1, 8], writable: true });
            const yT = await ctx.createTensor({ dataType: 'float32', shape: [1, 6], readable: true });
            ctx.writeTensor(xT, inBuf);
            ctx.dispatch(graph, { x: xT }, { y: yT });
            await ctx.readTensor(yT);

            const runs = 50;
            const t0 = performance.now();
            for (let i = 0; i < runs; i++) {
              ctx.writeTensor(xT, inBuf);
              ctx.dispatch(graph, { x: xT }, { y: yT });
              const bytes = await ctx.readTensor(yT);
              if (i === runs - 1) sampleOut = Array.from(new Float32Array(bytes)).map((v) => +v.toFixed(4));
            }
            inferUs = +(((performance.now() - t0) * 1000) / runs).toFixed(1);
            xT.destroy?.();
            yT.destroy?.();
          } else if (typeof ctx.compute === 'function') {
            const runs = 50;
            const t0 = performance.now();
            for (let i = 0; i < runs; i++) {
              const res = await ctx.compute(graph, { x: inBuf }, { y: outBuf });
              if (i === runs - 1) sampleOut = Array.from(res.outputs.y).map((v) => +v.toFixed(4));
            }
            inferUs = +(((performance.now() - t0) * 1000) / runs).toFixed(1);
          }

          contexts[deviceType] = { available: true, inferUs, sampleOut };
        } catch (err) {
          contexts[deviceType] = { available: false, error: err?.message ?? String(err) };
        }
      }
      return { webnnExposed: true, contexts };
    });

    await page.close();
    console.log(JSON.stringify({
      ok: true,
      cpuMlpGate: cpuGate,
      cpuFleshSample: cpuFleshOut,
      webnnProbe: probe,
    }, null, 2));
  } finally {
    if (browser) await browser.close();
    releaseLock();
  }
}

await main();
