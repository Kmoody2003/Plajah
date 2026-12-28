import { Quaternion, Vector3 } from 'three/webgpu';
import type { Camera } from 'three/webgpu';
import type { XrRayVisualState } from '../hands';
import type { XrHapticsController } from '../haptics';
import type { XrHandInputState, XrHandSide, XrInputFrame } from '../input';
import type { XrUiPanel } from './panel';
import type { XrUiHitTarget, XrUiSliderWidget } from './types';

export interface XrUiUpdateResult {
  leftRay: XrRayVisualState;
  rightRay: XrRayVisualState;
  anyPanelHit: boolean;
}

export interface XrUiManager {
  addPanel: (panel: XrUiPanel) => void;
  removePanel: (panel: XrUiPanel) => void;
  /** Attach a compact wrist menu panel that appears only when the user glances at their palm. */
  setWristPanel: (panel: XrUiPanel | null, side?: XrHandSide) => void;
  /** Step Point + Touch + Gamepad UI interaction and flush dirty panel canvases. */
  update: (
    dtSec: number,
    nowMs: number,
    input: XrInputFrame,
    camera: Camera,
    allowRays: boolean,
  ) => XrUiUpdateResult;
  /** Desktop pointer click helper so flat preview users can click the 3D UI panels too. */
  clickWorldRay: (origin: Vector3, dir: Vector3) => boolean;
}

const _headPos = new Vector3();
const _headQuat = new Quaternion();
const _headFwd = new Vector3();
const _wristOffset = new Vector3();
const _panelNormal = new Vector3();

function targetKey(t: XrUiHitTarget | null): string | null {
  if (!t) return null;
  return t.subId ? `${t.widgetId}:${t.subId}` : t.widgetId;
}

function applySliderAtPx(widget: XrUiSliderWidget, rectX: number, rectW: number, px: number): void {
  const trackX = rectX + 26;
  const trackW = Math.max(10, rectW - 52);
  const rawFrac = Math.max(0, Math.min(1, (px - trackX) / trackW));
  let val = widget.min + rawFrac * (widget.max - widget.min);
  if (widget.step && widget.step > 0) {
    val = Math.round(val / widget.step) * widget.step;
  }
  val = Math.max(widget.min, Math.min(widget.max, val));
  if (Math.abs(val - widget.value) > 1e-4) {
    widget.onChange(val);
  }
}

function activateTarget(target: XrUiHitTarget, px?: number): void {
  const w = target.widget;
  switch (w.kind) {
    case 'button':
      w.onPress();
      break;
    case 'toggle':
      w.onChange(!w.value);
      break;
    case 'tabs':
      if (target.subId) w.onSelect(target.subId);
      break;
    case 'list':
      if (target.subId) w.onSelect(target.subId);
      break;
    case 'card':
      w.onPress?.();
      break;
    case 'slider':
      if (typeof px === 'number') {
        applySliderAtPx(w, target.rect.x, target.rect.w, px);
      } else {
        const step = w.step ?? (w.max - w.min) / 10;
        const next = w.value + step > w.max ? w.min : w.value + step;
        w.onChange(Math.max(w.min, Math.min(w.max, next)));
      }
      break;
  }
}

/**
 * Coordinates all three XR UI interaction methods simultaneously:
 * - Point: ray from controller or hand + trigger / pinch
 * - Touch: direct fingertip poke within reach
 * - Pad: gamepad D-pad focus ring + A button confirm
 */
export function createXrUiManager(haptics: XrHapticsController): XrUiManager {
  const panels = new Set<XrUiPanel>();
  let wristPanel: XrUiPanel | null = null;
  let wristSide: XrHandSide = 'left';

  const lastHoverByPanel = new Map<string, string | null>();
  const lastTouchActive = new Map<string, boolean>();
  const activeSliderDrag = new Map<
    XrHandSide,
    { panel: XrUiPanel; target: XrUiHitTarget }
  >();
  let padFocusIndex = 0;

  const updateWristMenu = (input: XrInputFrame, camera: Camera) => {
    if (!wristPanel) return;
    const hand = wristSide === 'left' ? input.left : input.right;
    if (!hand.active) {
      wristPanel.mesh.visible = false;
      return;
    }

    camera.getWorldPosition(_headPos);
    // Position wrist menu slightly above and inward of the wrist/grip
    _wristOffset
      .set(wristSide === 'left' ? 0.06 : -0.06, 0.08, -0.02)
      .applyQuaternion(hand.gripQuaternion);
    wristPanel.mesh.position.copy(hand.gripPosition).add(_wristOffset);

    // Check if the palm/wrist is tilted toward the user's face so it doesn't clutter driving
    _panelNormal.set(0, 1, 0).applyQuaternion(hand.gripQuaternion).normalize();
    const toHead = _headPos.clone().sub(wristPanel.mesh.position);
    const dist = toHead.length();
    toHead.normalize();
    const facingHead = _panelNormal.dot(toHead) > 0.35 && dist < 0.75;

    wristPanel.mesh.visible = facingHead;
    if (facingHead) {
      wristPanel.mesh.lookAt(_headPos);
    }
  };

  return {
    addPanel(panel) {
      panels.add(panel);
    },
    removePanel(panel) {
      panels.delete(panel);
      lastHoverByPanel.delete(panel.id);
    },
    setWristPanel(panel, side = 'left') {
      if (wristPanel && wristPanel !== panel) {
        panels.delete(wristPanel);
      }
      wristPanel = panel;
      wristSide = side;
      if (panel) {
        panels.add(panel);
      }
    },
    clickWorldRay(origin, dir) {
      let bestPanel: XrUiPanel | null = null;
      let bestHit: ReturnType<XrUiPanel['raycastWorld']> = null;
      for (const panel of panels) {
        if (!panel.mesh.visible) continue;
        const hit = panel.raycastWorld(origin, dir);
        if (hit && (!bestHit || hit.distanceM < bestHit.distanceM)) {
          bestHit = hit;
          bestPanel = panel;
        }
      }
      if (!bestPanel || !bestHit) return false;
      const target = bestPanel.hitTestUv(bestHit.u, bestHit.v);
      if (!target) return false;
      activateTarget(target, bestHit.u * bestPanel.pixelWidth);
      haptics.playUiTone('press');
      return true;
    },
    update(dtSec, nowMs, input, camera, allowRays) {
      camera.getWorldPosition(_headPos);
      camera.getWorldQuaternion(_headQuat);
      _headFwd.set(0, 0, -1).applyQuaternion(_headQuat).normalize();

      updateWristMenu(input, camera);

      const leftRay: XrRayVisualState = { visible: false, lengthM: 2.2, hittingUi: false };
      const rightRay: XrRayVisualState = { visible: false, lengthM: 2.2, hittingUi: false };
      let anyPanelHit = false;

      // Lazy follow for each visible panel
      for (const panel of panels) {
        if (panel.mesh.visible) {
          panel.updateLazyFollow(dtSec, _headPos, _headFwd);
        }
      }

      // Per-panel interaction accumulators
      const panelHover = new Map<string, string | null>();
      const panelPress = new Map<string, string | null>();
      const panelCursor = new Map<string, { u: number; v: number } | null>();

      const processHand = (hand: XrHandInputState, rayOut: XrRayVisualState) => {
        if (!hand.active) {
          activeSliderDrag.delete(hand.side);
          return;
        }

        // 1. Direct Touch (fingertip poke) takes priority when within reach
        if (hand.hasTipPose) {
          for (const panel of panels) {
            if (!panel.mesh.visible) continue;
            // Don't poke a wrist menu with the same hand it is mounted on
            if (panel === wristPanel && hand.side === wristSide) continue;
            const touch = panel.touchWorld(hand.indexTipPosition);
            if (!touch.hovering && !touch.touching) continue;

            const target = panel.hitTestUv(touch.u, touch.v);
            const k = targetKey(target);
            anyPanelHit = true;
            panelCursor.set(panel.id, { u: touch.u, v: touch.v });
            if (k) panelHover.set(panel.id, k);

            const touchMapKey = `${hand.side}:${panel.id}`;
            const wasTouching = lastTouchActive.get(touchMapKey) ?? false;
            lastTouchActive.set(touchMapKey, touch.touching);

            if (touch.touching && target) {
              panelPress.set(panel.id, k);
              if (target.kind === 'slider') {
                applySliderAtPx(
                  target.widget as XrUiSliderWidget,
                  target.rect.x,
                  target.rect.w,
                  touch.u * panel.pixelWidth,
                );
              } else if (!wasTouching) {
                activateTarget(target, touch.u * panel.pixelWidth);
                haptics.pulse(input, hand.side, 0.35, 28);
                haptics.playUiTone('press');
              }
            }
            return; // fingertip handled
          }
        }

        // Clear stale touch state when not touching any panel
        for (const panel of panels) {
          lastTouchActive.set(`${hand.side}:${panel.id}`, false);
        }

        // 2. Point (controller or hand ray + trigger / pinch)
        if (!allowRays) return;

        let bestPanel: XrUiPanel | null = null;
        let bestHit: ReturnType<XrUiPanel['raycastWorld']> = null;
        for (const panel of panels) {
          if (!panel.mesh.visible) continue;
          if (panel === wristPanel && hand.side === wristSide) continue;
          const hit = panel.raycastWorld(hand.aimOrigin, hand.aimDirection);
          if (hit && (!bestHit || hit.distanceM < bestHit.distanceM)) {
            bestHit = hit;
            bestPanel = panel;
          }
        }

        if (bestPanel && bestHit) {
          anyPanelHit = true;
          rayOut.visible = true;
          rayOut.hittingUi = true;
          rayOut.lengthM = bestHit.distanceM;

          const target = bestPanel.hitTestUv(bestHit.u, bestHit.v);
          const k = targetKey(target);
          panelCursor.set(bestPanel.id, { u: bestHit.u, v: bestHit.v });
          if (k) panelHover.set(bestPanel.id, k);

          if (hand.pinchJustPressed && target) {
            panelPress.set(bestPanel.id, k);
            if (target.kind === 'slider') {
              activeSliderDrag.set(hand.side, { panel: bestPanel, target });
              applySliderAtPx(
                target.widget as XrUiSliderWidget,
                target.rect.x,
                target.rect.w,
                bestHit.u * bestPanel.pixelWidth,
              );
            } else {
              activateTarget(target, bestHit.u * bestPanel.pixelWidth);
            }
            haptics.pulse(input, hand.side, 0.32, 26);
            haptics.playUiTone('press');
          } else if (hand.pinchActive) {
            const drag = activeSliderDrag.get(hand.side);
            if (drag && drag.panel === bestPanel) {
              panelPress.set(bestPanel.id, targetKey(drag.target));
              applySliderAtPx(
                drag.target.widget as XrUiSliderWidget,
                drag.target.rect.x,
                drag.target.rect.w,
                bestHit.u * bestPanel.pixelWidth,
              );
            }
          } else {
            if (activeSliderDrag.has(hand.side)) {
              activeSliderDrag.delete(hand.side);
              haptics.playUiTone('release');
            }
          }
        } else {
          // Show subtle short ray while in menu/lobby even when not directly hitting a panel
          rayOut.visible = allowRays;
          rayOut.hittingUi = false;
          rayOut.lengthM = 1.8;
          if (!hand.pinchActive) {
            activeSliderDrag.delete(hand.side);
          }
        }
      };

      processHand(input.left, leftRay);
      processHand(input.right, rightRay);

      // 3. Gamepad focus navigation on primary visible panel
      let primaryPanel: XrUiPanel | null = null;
      for (const p of panels) {
        if (p.mesh.visible && p !== wristPanel) {
          primaryPanel = p;
          break;
        }
      }

      let padFocusedKey: string | null = null;
      if (primaryPanel && input.gamepad.connected) {
        const list = primaryPanel.getInteractiveTargets();
        if (list.length > 0) {
          if (input.gamepad.dpadJustPressedY < 0 || input.gamepad.dpadJustPressedX > 0) {
            padFocusIndex = (padFocusIndex + 1) % list.length;
            haptics.playUiTone('hover');
          } else if (
            input.gamepad.dpadJustPressedY > 0 ||
            input.gamepad.dpadJustPressedX < 0
          ) {
            padFocusIndex = (padFocusIndex - 1 + list.length) % list.length;
            haptics.playUiTone('hover');
          }
          padFocusIndex = Math.max(0, Math.min(list.length - 1, padFocusIndex));
          const focused = list[padFocusIndex];
          padFocusedKey = targetKey(focused);

          if (input.gamepad.aJustPressed) {
            activateTarget(focused);
            haptics.pulse(input, 'both', 0.28, 30);
            haptics.playUiTone('press');
          }
        }
      }

      // Apply hover feedback tones/haptics and flush dirty textures
      for (const panel of panels) {
        const nextHover = panelHover.get(panel.id) ?? null;
        const prevHover = lastHoverByPanel.get(panel.id) ?? null;
        if (nextHover && nextHover !== prevHover) {
          haptics.playUiTone('hover');
          const side: XrHandSide = rightRay.hittingUi ? 'right' : 'left';
          haptics.pulse(input, side, 0.12, 14);
        }
        lastHoverByPanel.set(panel.id, nextHover);

        panel.setInteractionState({
          hoveredKey: nextHover,
          pressedKey: panelPress.get(panel.id) ?? null,
          focusedKey: panel === primaryPanel ? padFocusedKey : null,
          cursorUv: panelCursor.get(panel.id) ?? null,
        });
        panel.flush(nowMs);
      }

      return { leftRay, rightRay, anyPanelHit };
    },
  };
}
