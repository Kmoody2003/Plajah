import * as THREE from 'three';

export type GridShot = 'nose' | 'driver' | 'wheel' | 'rear' | 'race';
export function gridShot(seconds: number, faceReady: boolean): GridShot {
  if (!(seconds > 0.62 && seconds <= 3)) return 'race';
  if (seconds > 2) return 'nose';
  if (seconds > 1) return faceReady ? 'driver' : 'wheel';
  return 'rear';
}

// Keep the ordinary chase rig running underneath. Restore its lens before the next frame.
export class GridDirector {
  shot: GridShot = 'race';
  private aim = new THREE.Vector3();
  private lens = 54;
  private near = 1;
  private faceReady: boolean | undefined;
  private car?: THREE.Object3D;
  private countdown?: HTMLElement;
  private style = '';

  restore(camera: THREE.PerspectiveCamera): void {
    if (this.shot === 'race') return;
    camera.fov = this.lens;
    camera.near = this.near;
    camera.updateProjectionMatrix();
  }

  choose(car: THREE.Object3D, seconds: number, face: boolean): GridShot {
    if (this.car !== car || seconds > 2 || seconds <= 0.62) this.faceReady = undefined;
    this.car = seconds > 0.62 ? car : undefined;
    if (seconds > 1 && seconds <= 2) this.faceReady ??= face;
    return gridShot(seconds, !!this.faceReady);
  }

  reset(): void {
    if (this.countdown) this.countdown.style.cssText = this.style;
    this.countdown = undefined;
    this.shot = 'race';
    this.faceReady = undefined;
    this.car = undefined;
  }

  frame(camera: THREE.PerspectiveCamera, car: THREE.Object3D, shot: GridShot, seconds: number,
    face: THREE.Vector3, count: HTMLElement): boolean {
    const cut = this.shot !== shot;
    if (shot === 'race') {
      const visible = count.style.display;
      this.reset();
      count.style.display = visible;
      return cut;
    }
    if (!this.countdown) {
      this.countdown = count;
      this.style = count.style.cssText;
      Object.assign(count.style, { left: '6vw', right: 'auto', top: '38%', fontSize: 'clamp(52px,14vh,128px)',
        textShadow: '0 3px 22px #000b', fontStyle: 'italic' });
    }
    this.shot = shot;
    this.lens = camera.fov;
    this.near = camera.near;
    camera.near = shot === 'driver' ? 0.025 : 0.12;
    const u = (Math.ceil(seconds)-seconds);
    if (shot === 'driver') {
      this.aim.copy(face);
      camera.position.set(-0.24 + 0.045*u, 0.018, 0.46 - 0.045*u).applyQuaternion(car.quaternion).add(face);
      camera.fov = 39;
    } else {
      if (shot === 'nose') {
        camera.position.set(2.25 - 0.54*u, 0.56 + 0.13*u, 4.65);
        this.aim.set(0, 0.74, 0.64);
        camera.fov = 33;
      } else if (shot === 'wheel') {
        camera.position.set(2.27, 0.4, 2.07 - 0.39*u);
        this.aim.set(0.75, 0.46, 1.3);
        camera.fov = 42;
      } else {
        camera.position.set(-1.76 - 0.45*u, 0.62, -4.18);
        this.aim.set(0, 0.8, -1.15);
        camera.fov = 35;
      }
      camera.position.applyQuaternion(car.quaternion).add(car.position);
      this.aim.applyQuaternion(car.quaternion).add(car.position);
    }
    camera.fov = Math.min(76, camera.fov * Math.max(1, 1.38/camera.aspect));
    camera.lookAt(this.aim);
    camera.updateProjectionMatrix();
    return cut;
  }
}
