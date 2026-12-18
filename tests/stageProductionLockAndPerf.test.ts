import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';

import {
  stageProductionLock,
  hasActiveStageOutput,
  activeOutputSummary,
  shouldBlockStageExit,
  isStageProductionLocked,
} from '../services/ambo/stageProductionLock';
import {
  reportFrame,
  currentRenderTier,
  visualizerTier,
  isLowFillGpu,
  markTransientSpike,
  __resetRenderBudget,
  RENDER_TIERS,
} from '../services/ambo/renderBudget';

describe('Stage Production Lock — Auto-Lock & Click-Away Guard', () => {
  beforeEach(() => {
    stageProductionLock.reset();
    stageProductionLock.markStageMounted(true);
  });

  it('auto-engages Production Lock the moment any Stage output becomes active', () => {
    assert.equal(stageProductionLock.getSnapshot().locked, false);
    assert.equal(isStageProductionLocked(), false);

    stageProductionLock.updateActiveOutputs({
      openWindowCount: 1,
      networkOutputCount: 0,
      multiCorderActive: false,
      cleanFeedActive: false,
    });

    const s = stageProductionLock.getSnapshot();
    assert.equal(s.locked, true);
    assert.equal(s.reason, 'auto-output');
    assert.equal(s.outputActive, true);
    assert.equal(isStageProductionLocked(), true);
    assert.deepEqual(s.activeBadges, ['Output Window Live']);
  });

  it('auto-locks for Network Outputs (NDI/OMT/SRT), MultiCorder REC, Clean Feed, or Remote Peers', () => {
    assert.equal(hasActiveStageOutput({ openWindowCount: 0, networkOutputCount: 0, multiCorderActive: false, cleanFeedActive: false }), false);
    assert.equal(hasActiveStageOutput({ openWindowCount: 0, networkOutputCount: 1, multiCorderActive: false, cleanFeedActive: false }), true);
    assert.equal(hasActiveStageOutput({ openWindowCount: 0, networkOutputCount: 0, multiCorderActive: true, cleanFeedActive: false }), true);
    assert.equal(hasActiveStageOutput({ openWindowCount: 0, networkOutputCount: 0, multiCorderActive: false, cleanFeedActive: true }), true);
    assert.equal(hasActiveStageOutput({ openWindowCount: 0, networkOutputCount: 0, multiCorderActive: false, cleanFeedActive: false, remotePeerActive: true }), true);

    const badges = activeOutputSummary({
      openWindowCount: 2,
      networkOutputCount: 1,
      multiCorderActive: true,
      cleanFeedActive: true,
    });
    assert.deepEqual(badges, ['2 Output Windows', 'Network Output Live', 'MultiCorder REC', 'Clean Feed Active']);
  });

  it('blocks leaving Stage to any other Plajah view while locked, and records blocked attempts', () => {
    stageProductionLock.lockManual();
    assert.equal(shouldBlockStageExit('AMBO_PRO', 'DASHBOARD', true), true);
    assert.equal(shouldBlockStageExit('AMBO_PRO', 'FABULA', true), true);
    assert.equal(shouldBlockStageExit('AMBO', 'APPS', true), true);
    assert.equal(shouldBlockStageExit('AMBO_PRO', 'AMBO_PRO', true), false);
    assert.equal(shouldBlockStageExit('AMBO_PRO', 'AMBO', true), false);
    assert.equal(shouldBlockStageExit('DASHBOARD', 'APPS', true), false);
    assert.equal(shouldBlockStageExit('AMBO_PRO', 'DASHBOARD', false), false);

    stageProductionLock.notifyBlockedNavigation('DASHBOARD');
    const s = stageProductionLock.getSnapshot();
    assert.equal(s.blockedCount, 1);
    assert.equal(s.lastBlockedTarget, 'DASHBOARD');
    assert.ok(s.lastBlockedAt > 0);
  });

  it('respects deliberate unlock while output stays live and re-arms cleanly on next active output', () => {
    stageProductionLock.updateActiveOutputs({
      openWindowCount: 1,
      networkOutputCount: 0,
      multiCorderActive: false,
      cleanFeedActive: false,
    });
    assert.equal(stageProductionLock.getSnapshot().locked, true);

    // Operator holds Unlock deliberately while output is still active
    stageProductionLock.unlock();
    assert.equal(stageProductionLock.getSnapshot().locked, false);
    assert.equal(stageProductionLock.getSnapshot().unlockedWhileOutputActive, true);

    // Subsequent status heartbeats while output remains live must NOT fight the operator
    stageProductionLock.updateActiveOutputs({
      openWindowCount: 1,
      networkOutputCount: 1,
      multiCorderActive: false,
      cleanFeedActive: false,
    });
    assert.equal(stageProductionLock.getSnapshot().locked, false);

    // Operator can manually Re-Lock immediately
    stageProductionLock.lockManual();
    assert.equal(stageProductionLock.getSnapshot().locked, true);
    assert.equal(stageProductionLock.getSnapshot().reason, 'manual');

    // Once outputs turn off and back on after unlocking, auto-lock re-arms cleanly
    stageProductionLock.unlock();
    stageProductionLock.updateActiveOutputs({
      openWindowCount: 0,
      networkOutputCount: 0,
      multiCorderActive: false,
      cleanFeedActive: false,
    });
    stageProductionLock.updateActiveOutputs({
      openWindowCount: 0,
      networkOutputCount: 0,
      multiCorderActive: true,
      cleanFeedActive: false,
    });
    assert.equal(stageProductionLock.getSnapshot().locked, true);
    assert.equal(stageProductionLock.getSnapshot().reason, 'auto-output');
  });

  it('releases auto-lock when all outputs close, while preserving manual pre-show lock until unlocked', () => {
    // Auto-lock releases when outputs stop
    stageProductionLock.updateActiveOutputs({ openWindowCount: 1, networkOutputCount: 0, multiCorderActive: false, cleanFeedActive: false });
    assert.equal(stageProductionLock.getSnapshot().locked, true);
    stageProductionLock.updateActiveOutputs({ openWindowCount: 0, networkOutputCount: 0, multiCorderActive: false, cleanFeedActive: false });
    assert.equal(stageProductionLock.getSnapshot().locked, false);

    // Manual pre-show lock persists even when no outputs are open
    stageProductionLock.lockManual();
    stageProductionLock.updateActiveOutputs({ openWindowCount: 0, networkOutputCount: 0, multiCorderActive: false, cleanFeedActive: false });
    assert.equal(stageProductionLock.getSnapshot().locked, true);

    // Unmounting Stage clears lock state
    stageProductionLock.markStageMounted(false);
    assert.equal(isStageProductionLocked(), false);
  });
});

describe('Output Frame Pacing & NVIDIA Workstation / AMD Ryzen Optimizations', () => {
  beforeEach(() => __resetRenderBudget(0));

  it('does NOT collapse to low tiers on Windows 60 Hz DWM jitter (22ms + 11ms catch-up frames)', () => {
    let t = 1000;
    // 60 steady frames at 60 Hz
    for (let i = 0; i < 60; i++) { t += 16.67; reportFrame(t); }
    // Now simulate multi-monitor NVIDIA Quadro DWM wake jitter (22.3ms followed by 11.0ms = still 60fps!)
    for (let i = 0; i < 120; i++) {
      t += 22.3; reportFrame(t);
      t += 11.0; reportFrame(t);
    }
    assert.equal(currentRenderTier(), RENDER_TIERS[0], 'Healthy 60 Hz workstation with DWM jitter must stay at Tier 0');
    assert.deepEqual(visualizerTier(), { scale: 1, every: 1 });
  });

  it('ignores transient shader-compile spike windows via markTransientSpike', () => {
    let t = 1000;
    for (let i = 0; i < 60; i++) { t += 16.67; reportFrame(t); }
    markTransientSpike(1500);
    // Simulate a brief 40 ms shader link pause inside the spike window
    for (let i = 0; i < 20; i++) { t += 40; reportFrame(t); }
    assert.equal(currentRenderTier(), RENDER_TIERS[0]);
  });

  it('classifies NVIDIA Quadro / RTX Workstation GPUs accurately', () => {
    for (const fastGpu of [
      'NVIDIA Quadro RTX 4000',
      'NVIDIA Quadro RTX 5000',
      'NVIDIA Quadro RTX 6000',
      'NVIDIA Quadro P4000',
      'NVIDIA Quadro P2000',
      'NVIDIA RTX A2000',
      'NVIDIA RTX A4000',
      'NVIDIA RTX A5000',
      'NVIDIA RTX 4000 Ada Generation',
      'NVIDIA RTX PRO 6000 Blackwell',
    ]) {
      assert.equal(isLowFillGpu(fastGpu), false, `Expected capable workstation GPU: ${fastGpu}`);
    }
    for (const entryGpu of [
      'NVIDIA Quadro P400',
      'NVIDIA Quadro P620',
      'NVIDIA Quadro K620',
      'NVIDIA Quadro T1000',
      'NVIDIA NVS 510',
      'Microsoft Basic Render Driver',
    ]) {
      assert.equal(isLowFillGpu(entryGpu), true, `Expected entry/low-fill GPU: ${entryGpu}`);
    }
  });

  it('verifies Windows WinUI 3 host removes Quadro stutter flags and enables shader disk cache, SIMD swap & 1ms timer QoS', () => {
    const accelSrc = readFileSync(new URL('../windows-native/Plajah.WinUI/WindowsAccelerationService.cs', import.meta.url), 'utf8');
    assert.ok(accelSrc.includes('--enable-gpu-shader-disk-cache'), 'Shader disk cache must be enabled');
    assert.ok(accelSrc.includes('--disable-ipc-flooding-protection'), 'IPC flooding protection must be disabled for 60fps frames');
    assert.ok(accelSrc.includes('--disable-renderer-backgrounding'), 'Background renderer throttling must be disabled');
    assert.ok(!accelSrc.includes('"VaapiVideoDecoder"'), 'Linux-only VaapiVideoDecoder must not be passed on Windows');
    assert.ok(!accelSrc.includes('"--enable-native-gpu-memory-buffers"'), 'Stutter-prone native GMB flag must not be forced on Windows Quadro');

    const qosSrc = readFileSync(new URL('../windows-native/Plajah.WinUI/PowerQos.cs', import.meta.url), 'utf8');
    assert.ok(qosSrc.includes('timeBeginPeriod'), 'High-resolution 1ms timer must be enabled while active');
    assert.ok(qosSrc.includes('IgnoreTimerResolution'), 'Windows 11 timer resolution throttling must be cleared');

    const hubSrc = readFileSync(new URL('../windows-native/Plajah.WinUI/ProgramOutputHub.cs', import.meta.url), 'utf8');
    assert.ok(hubSrc.includes('Avx2.Shuffle'), 'AVX2 SIMD RGBA->BGRA swap must be present for AMD Ryzen / Intel CPUs');
  });
});
