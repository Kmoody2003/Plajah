import { Quaternion, Vector3 } from 'three/webgpu';
import type { Camera } from 'three/webgpu';

const _pos = new Vector3();
const _quat = new Quaternion();
const _fwd = new Vector3();
const _up = new Vector3();

export interface XrAudioListenerSync {
  /** Updates the Web Audio listener pose to match the head camera every frame. */
  sync: (camera: Camera) => void;
}

/**
 * Keeps a Web Audio `AudioListener` locked 1:1 to the XR head camera's world position and orientation.
 */
export function createXrAudioListenerSync(ctx: AudioContext): XrAudioListenerSync {
  return {
    sync(camera) {
      if (ctx.state === 'closed') return;
      const listener = ctx.listener;
      if (!listener) return;

      camera.getWorldPosition(_pos);
      camera.getWorldQuaternion(_quat);
      _fwd.set(0, 0, -1).applyQuaternion(_quat).normalize();
      _up.set(0, 1, 0).applyQuaternion(_quat).normalize();

      if (
        !Number.isFinite(_pos.x) ||
        !Number.isFinite(_pos.y) ||
        !Number.isFinite(_pos.z) ||
        !Number.isFinite(_fwd.x) ||
        !Number.isFinite(_fwd.y) ||
        !Number.isFinite(_fwd.z) ||
        !Number.isFinite(_up.x) ||
        !Number.isFinite(_up.y) ||
        !Number.isFinite(_up.z)
      ) {
        return;
      }

      const now = ctx.currentTime;
      if (listener.positionX) {
        listener.positionX.setValueAtTime(_pos.x, now);
        listener.positionY.setValueAtTime(_pos.y, now);
        listener.positionZ.setValueAtTime(_pos.z, now);
        listener.forwardX.setValueAtTime(_fwd.x, now);
        listener.forwardY.setValueAtTime(_fwd.y, now);
        listener.forwardZ.setValueAtTime(_fwd.z, now);
        listener.upX.setValueAtTime(_up.x, now);
        listener.upY.setValueAtTime(_up.y, now);
        listener.upZ.setValueAtTime(_up.z, now);
      } else {
        // Legacy Safari / older Web Audio fallback
        const legacy = listener as AudioListener & {
          setPosition?: (x: number, y: number, z: number) => void;
          setOrientation?: (
            fx: number,
            fy: number,
            fz: number,
            ux: number,
            uy: number,
            uz: number,
          ) => void;
        };
        legacy.setPosition?.(_pos.x, _pos.y, _pos.z);
        legacy.setOrientation?.(_fwd.x, _fwd.y, _fwd.z, _up.x, _up.y, _up.z);
      }
    },
  };
}
