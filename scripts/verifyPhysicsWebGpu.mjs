// scripts/verifyPhysicsWebGpu.mjs
//
// Live WebGPU verification of `PARTICLE_COMPUTE_WGSL` (Step 3) in real Chromium on this machine's GPU.
// Acquires `D:/plajah-tmp/browserlock/lock.mjs` before launching a browser and always releases it in `finally`.
//
// Run with: `node ./node_modules/tsx/dist/cli.mjs scripts/verifyPhysicsWebGpu.mjs`

import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import {
  PARTICLE_COMPUTE_WGSL,
  PARTICLE_STRIDE_FLOATS,
  PlajahParticleSystem,
} from '../playkit/physics/core/particles.ts';

const LOCK_SCRIPT = 'D:/plajah-tmp/browserlock/lock.mjs';
const LOCK_NAME = 'physics-webgpu';

function acquireLock() {
  execFileSync('node', [LOCK_SCRIPT, 'acquire', LOCK_NAME], { stdio: 'inherit' });
}

function releaseLock() {
  try {
    execFileSync('node', [LOCK_SCRIPT, 'release', LOCK_NAME], { stdio: 'inherit' });
  } catch (e) {
    console.warn('[verifyPhysicsWebGpu] lock release warning:', e?.message ?? e);
  }
}

async function runOnBrowser(browser, payload) {
  const page = await browser.newPage();
  try {
    // WebGPU requires a secure context (`http://localhost` or `https://`); a blank page on localhost
    // or a data URL? `about:blank` is not always secure for WebGPU, so fulfill a lightweight local route.
    await page.route('https://plajah-webgpu.local/*', (route) => {
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
    });
    await page.goto('https://plajah-webgpu.local/verify');

    return await page.evaluate(async ({ wgsl, initialData, boxMin, boxMax, count, steps, dt, floorY, gravity, drag }) => {
      const nav = navigator;
      if (!('gpu' in nav) || !nav.gpu) {
        return { ok: false, reason: 'navigator.gpu unavailable' };
      }
      const adapter = await nav.gpu.requestAdapter();
      if (!adapter) {
        return { ok: false, reason: 'requestAdapter() returned null' };
      }
      const info = adapter.info
        ? {
            vendor: adapter.info.vendor || '',
            architecture: adapter.info.architecture || '',
            device: adapter.info.device || '',
            description: adapter.info.description || '',
          }
        : {};
      const device = await adapter.requestDevice();

      const module = device.createShaderModule({ code: wgsl });
      const compInfo = typeof module.getCompilationInfo === 'function' ? await module.getCompilationInfo() : { messages: [] };
      const wgslErrors = compInfo.messages.filter((m) => m.type === 'error').map((m) => m.message);
      if (wgslErrors.length > 0) {
        device.destroy();
        return { ok: false, reason: 'WGSL compile errors', wgslErrors, info };
      }

      const pipeline = device.createComputePipeline({
        layout: 'auto',
        compute: { module, entryPoint: 'step_particles' },
      });

      const initF32 = new Float32Array(initialData);
      const byteLen = initF32.byteLength;

      const paramsBuffer = device.createBuffer({
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      const particleBuffer = device.createBuffer({
        size: byteLen,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
      });
      const boxesBuffer = device.createBuffer({
        size: 32,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      const readbackBuffer = device.createBuffer({
        size: byteLen,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });

      const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: paramsBuffer } },
          { binding: 1, resource: { buffer: particleBuffer } },
          { binding: 2, resource: { buffer: boxesBuffer } },
        ],
      });

      device.queue.writeBuffer(particleBuffer, 0, initF32);
      device.queue.writeBuffer(
        boxesBuffer,
        0,
        new Float32Array([boxMin[0], boxMin[1], boxMin[2], 0, boxMax[0], boxMax[1], boxMax[2], 0]),
      );

      const paramsBuf = new ArrayBuffer(32);
      const pf = new Float32Array(paramsBuf);
      const pu = new Uint32Array(paramsBuf);
      pf[0] = dt;
      pf[1] = floorY;
      pu[2] = count;
      pu[3] = 1; // 1 box collider
      pf[4] = gravity[0];
      pf[5] = gravity[1];
      pf[6] = gravity[2];
      pf[7] = drag;
      device.queue.writeBuffer(paramsBuffer, 0, new Uint8Array(paramsBuf));

      const workgroups = Math.ceil(count / 64);
      // Warm up Dawn/D3D12 shader PSO compilation before timing steady-state steps
      const warmEnc = device.createCommandEncoder();
      const warmPass = warmEnc.beginComputePass();
      warmPass.setPipeline(pipeline);
      warmPass.setBindGroup(0, bindGroup);
      warmPass.dispatchWorkgroups(1);
      warmPass.end();
      device.queue.submit([warmEnc.finish()]);
      await device.queue.onSubmittedWorkDone();

      // Re-upload clean initial particle state after PSO warmup
      device.queue.writeBuffer(particleBuffer, 0, initF32);
      await device.queue.onSubmittedWorkDone();

      const t0 = performance.now();
      for (let s = 0; s < steps; s++) {
        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(workgroups);
        pass.end();
        device.queue.submit([enc.finish()]);
      }
      await device.queue.onSubmittedWorkDone();
      const gpuMs = performance.now() - t0;

      const copyEnc = device.createCommandEncoder();
      copyEnc.copyBufferToBuffer(particleBuffer, 0, readbackBuffer, 0, byteLen);
      device.queue.submit([copyEnc.finish()]);
      await readbackBuffer.mapAsync(GPUMapMode.READ);
      const out = Array.from(new Float32Array(readbackBuffer.getMappedRange()));
      readbackBuffer.unmap();

      // Same-GPU Render Mode determinism check: replay the exact same 120 steps on the same GPU
      device.queue.writeBuffer(particleBuffer, 0, initF32);
      await device.queue.onSubmittedWorkDone();
      const repEnc = device.createCommandEncoder();
      for (let s = 0; s < steps; s++) {
        const p = repEnc.beginComputePass();
        p.setPipeline(pipeline);
        p.setBindGroup(0, bindGroup);
        p.dispatchWorkgroups(workgroups);
        p.end();
      }
      repEnc.copyBufferToBuffer(particleBuffer, 0, readbackBuffer, 0, byteLen);
      device.queue.submit([repEnc.finish()]);
      await readbackBuffer.mapAsync(GPUMapMode.READ);
      const outRepeat = new Float32Array(readbackBuffer.getMappedRange());
      let gpuRepeatMaxDiff = 0;
      for (let i = 0; i < out.length; i++) {
        const d = Math.abs(outRepeat[i] - out[i]);
        if (d > gpuRepeatMaxDiff) gpuRepeatMaxDiff = d;
      }
      readbackBuffer.unmap();

      // Steady-state 65,536-particle GPU throughput benchmark (zero readback per frame)
      const benchCount = 65536;
      const benchBytes = benchCount * 12 * 4;
      const benchBuf = device.createBuffer({
        size: benchBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      const benchInit = new Float32Array(benchCount * 12);
      for (let i = 0; i < benchCount; i++) {
        const src = (i % count) * 12;
        benchInit.set(initF32.subarray(src, src + 12), i * 12);
      }
      device.queue.writeBuffer(benchBuf, 0, benchInit);
      const benchBg = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: paramsBuffer } },
          { binding: 1, resource: { buffer: benchBuf } },
          { binding: 2, resource: { buffer: boxesBuffer } },
        ],
      });
      pu[2] = benchCount;
      device.queue.writeBuffer(paramsBuffer, 0, new Uint8Array(paramsBuf));
      await device.queue.onSubmittedWorkDone();

      const benchWg = Math.ceil(benchCount / 64);
      const benchSteps = 120;
      const tb0 = performance.now();
      const batchEnc = device.createCommandEncoder();
      for (let s = 0; s < benchSteps; s++) {
        const p = batchEnc.beginComputePass();
        p.setPipeline(pipeline);
        p.setBindGroup(0, benchBg);
        p.dispatchWorkgroups(benchWg);
        p.end();
      }
      device.queue.submit([batchEnc.finish()]);
      await device.queue.onSubmittedWorkDone();
      const gpu65kMs = performance.now() - tb0;
      benchBuf.destroy();

      paramsBuffer.destroy();
      particleBuffer.destroy();
      boxesBuffer.destroy();
      readbackBuffer.destroy();
      device.destroy();

      return {
        ok: true,
        info,
        wgslWarnings: compInfo.messages.length,
        workgroups,
        gpuTotalMs: +gpuMs.toFixed(3),
        gpuPerStepMs: +(gpuMs / steps).toFixed(4),
        bench65kParticles: benchCount,
        bench65kSteps: benchSteps,
        gpu65kPerStepMs: +(gpu65kMs / benchSteps).toFixed(4),
        gpuRepeatMaxDiff,
        out,
      };
    }, payload);
  } finally {
    await page.close();
  }
}

async function main() {
  const count = 4096;
  const steps = 120;
  const dt = 1 / 60;
  const floorY = 0;
  const drag = 0.25;
  const boxMin = [-2.0, 0.0, -2.0];
  const boxMax = [2.0, 1.0, 2.0];

  const cpu = new PlajahParticleSystem({ maxParticles: count, mode: 'render', seed: 1337, floorY });
  cpu.colliders.push({ min: boxMin, max: boxMax });
  cpu.emit({
    position: [0, 2.6, 0],
    normal: [0, 1, 0],
    speedMin: 1.5,
    speedMax: 7.5,
    spreadRad: 1.4,
    count,
    lifeMin: 1.8,
    lifeMax: 4.0,
    sizeMin: 0.03,
    sizeMax: 0.07,
    cue: 'chip',
    tintRgb: 0xc2b280,
    bounce: 0.35,
  });

  const initialData = Array.from(cpu.data);
  const tCpu0 = performance.now();
  for (let s = 0; s < steps; s++) cpu.step(dt, drag);
  const cpuTotalMs = performance.now() - tCpu0;

  const payload = {
    wgsl: PARTICLE_COMPUTE_WGSL,
    initialData,
    boxMin,
    boxMax,
    count,
    steps,
    dt,
    floorY,
    gravity: cpu.gravity,
    drag,
  };

  // Clear only a stale lock left behind by a previously interrupted `physics-webgpu` run
  // (`lock.mjs release` only unlinks LOCK when it starts with `physics-webgpu `).
  releaseLock();
  acquireLock();
  try {
    // `channel: 'chromium'` uses full Chromium with native D3D12/DXC support on Windows.
    const attempts = [
      { label: 'playwright-chromium-channel', opts: { channel: 'chromium', headless: true, args: ['--enable-unsafe-webgpu'] } },
    ];
    let res = null;
    let usedLabel = '';
    for (const a of attempts) {
      let browser = null;
      try {
        browser = await chromium.launch(a.opts);
        const r = await runOnBrowser(browser, payload);
        if (r.ok) {
          res = r;
          usedLabel = a.label;
          break;
        }
        console.log(`[verifyPhysicsWebGpu] ${a.label}: ${r.reason}`, r.wgslErrors ? JSON.stringify(r.wgslErrors) : '', r.info ? JSON.stringify(r.info) : '');
      } catch (e) {
        console.log(`[verifyPhysicsWebGpu] ${a.label} failed: ${e?.message ?? e}`);
      } finally {
        if (browser) await browser.close();
      }
    }

    if (!res) {
      console.log(JSON.stringify({ ok: false, reason: 'No WebGPU adapter available in headless browser attempts' }));
      process.exitCode = 2;
      return;
    }

    const gpuOut = new Float32Array(res.out);
    let maxPosDiff = 0;
    let maxVelDiff = 0;
    let sumPosDiff = 0;
    let aliveGpu = 0;
    let settledGpu = 0;
    let settledOnBox = 0;
    const perParticlePosDiff = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const o = i * PARTICLE_STRIDE_FLOATS;
      if (gpuOut[o + 3] > 0) aliveGpu++;
      if ((gpuOut[o + 10] | 0) === 3) settledGpu++;
      if (gpuOut[o + 1] > 0.98 && gpuOut[o + 1] < 1.15 && Math.abs(gpuOut[o]) < 2.05 && Math.abs(gpuOut[o + 2]) < 2.05) {
        settledOnBox++;
      }
      let pDiff = 0;
      for (let k = 0; k < 3; k++) {
        const dp = Math.abs(gpuOut[o + k] - cpu.data[o + k]);
        const dv = Math.abs(gpuOut[o + 4 + k] - cpu.data[o + 4 + k]);
        if (dp > pDiff) pDiff = dp;
        if (dp > maxPosDiff) maxPosDiff = dp;
        if (dv > maxVelDiff) maxVelDiff = dv;
      }
      perParticlePosDiff[i] = pDiff;
      sumPosDiff += pDiff;
    }
    perParticlePosDiff.sort();
    const p99PosDiff = perParticlePosDiff[Math.floor(count * 0.99)];
    const meanPosDiff = sumPosDiff / count;

    const summary = {
      ok:
        res.gpuRepeatMaxDiff === 0 &&
        res.wgslWarnings === 0 &&
        aliveGpu === cpu.aliveCount &&
        settledGpu === cpu.settledCount &&
        p99PosDiff < 1e-4 &&
        meanPosDiff < 1e-3,
      launcher: usedLabel,
      adapter: res.info,
      particles: count,
      steps,
      workgroups: res.workgroups,
      wgslWarnings: res.wgslWarnings,
      gpuTotalMs: res.gpuTotalMs,
      gpuPerStepMs: res.gpuPerStepMs,
      gpu65kPerStepMs: res.gpu65kPerStepMs,
      gpuRepeatMaxDiff: res.gpuRepeatMaxDiff,
      cpuTotalMs: +cpuTotalMs.toFixed(3),
      cpuPerStepMs: +(cpuTotalMs / steps).toFixed(4),
      aliveGpu,
      aliveCpu: cpu.aliveCount,
      settledGpu,
      settledCpu: cpu.settledCount,
      collidedOnBox: settledOnBox,
      meanPosDiff: +meanPosDiff.toExponential(3),
      p99PosDiff: +p99PosDiff.toExponential(3),
      maxPosDiff: +maxPosDiff.toExponential(3),
      maxVelDiff: +maxVelDiff.toExponential(3),
    };
    console.log(JSON.stringify(summary, null, 2));
    if (!summary.ok) {
      process.exitCode = 1;
    }
  } finally {
    releaseLock();
  }
}

await main();
