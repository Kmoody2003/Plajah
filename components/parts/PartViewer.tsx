// components/parts/PartViewer.tsx — a small orbit viewer for one code-built part, built from its recipe in the page.
// WebGL (`three`), so it runs on every device; the part's own LODs, sockets and moving groups come along.
import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BuiltPart } from '../../playkit/parts/build';
import { partObject, socketHelper, collisionHelper } from '../../playkit/parts/three';

export default function PartViewer({ part, sockets = false, collision = false, className = '' }: { part: BuiltPart; sockets?: boolean; collision?: boolean; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env; scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight(0xdcd6ff, 0x1a1420, 0.5));
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 4, 3); scene.add(sun);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
    const obj = partObject(part, THREE);
    if (sockets) obj.add(socketHelper(part, THREE, Math.max(0.03, (part.bounds.max[1] - part.bounds.min[1]) * 0.08)));
    if (collision) obj.add(collisionHelper(part.collision, THREE));
    scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.05, box.getSize(new THREE.Vector3()).length() / 2);
    const d = (r / Math.sin((camera.fov * Math.PI) / 360)) * 1.1;
    camera.position.copy(c).add(new THREE.Vector3(0.6, 0.35, 1).normalize().multiplyScalar(d));
    camera.near = d / 100; camera.far = d * 20; camera.updateProjectionMatrix();
    controls.target.copy(c);
    const resize = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    controls.addEventListener('start', () => { controls.autoRotate = false; });
    return () => {
      renderer.setAnimationLoop(null); ro.disconnect(); controls.dispose();
      obj.traverse((o: THREE.Object3D) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
      env.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove();
    };
  }, [part, sockets, collision]);
  return <div ref={host} className={className} role="img" aria-label={`3D view of ${part.name}. Drag to turn it.`} />;
}
