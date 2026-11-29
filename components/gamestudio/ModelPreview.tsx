// A small turntable for a model from the Studio's tools (library assets, Forge characters). Fetches the file
// with the sign-in token, frames it, and lets you orbit. Plain WebGL so it works on every machine.

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { authedObjectUrl } from '../../services/gamestudio/library/client';
import type { GetToken } from '../../services/gamestudio/jobs/client';

export function ModelPreview({ url, getToken, height = 280, testid }: { url: string; getToken: GetToken; height?: number; testid?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ phase: 'loading' | 'ready' | 'error'; msg?: string; info?: string }>({ phase: 'loading' });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false; let objectUrl = '';
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x302a40, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 3, 2.5); scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fd8ff, 0.8); rim.position.set(-2, 2, -3); scene.add(rim);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 200);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
    const size = () => { const w = el.clientWidth || 300; renderer.setSize(w, height); camera.aspect = w / height; camera.updateProjectionMatrix(); };
    size();
    const ro = new ResizeObserver(size); ro.observe(el);
    let raf = 0;
    const tick = () => { raf = requestAnimationFrame(tick); controls.update(); renderer.render(scene, camera); };
    tick();

    (async () => {
      try {
        // A model made in this browser (blob: URL) loads as is; server files are fetched with the sign-in token.
        const local = url.startsWith('blob:');
        if (!local) objectUrl = await authedObjectUrl(getToken, url);
        const gltf = await new GLTFLoader().loadAsync(local ? url : objectUrl);
        if (disposed) return;
        scene.add(gltf.scene);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const s = box.getSize(new THREE.Vector3()); const c = box.getCenter(new THREE.Vector3());
        const r = Math.max(s.x, s.y, s.z) || 1;
        controls.target.copy(c);
        camera.position.set(c.x + r * 0.9, c.y + r * 0.25, c.z + r * 1.6);
        camera.near = r / 100; camera.far = r * 50; camera.updateProjectionMatrix();
        let tris = 0; gltf.scene.traverse((o: any) => { if (o.isMesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
        setState({ phase: 'ready', info: `${s.y.toFixed(2)} m tall · ${(tris / 1000).toFixed(0)}k triangles${gltf.animations.length ? ` · ${gltf.animations.length} clips` : ''}` });
      } catch (e: any) {
        if (!disposed) setState({ phase: 'error', msg: e?.message ?? String(e) });
      }
    })();

    return () => {
      disposed = true; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose();
      renderer.domElement.remove(); if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, height]);

  return <div className="relative rounded-xl overflow-hidden" style={{ height, background: 'radial-gradient(ellipse at 50% 30%, rgba(56,189,248,.10), transparent 60%), #0b0a10', border: '1px solid rgba(255,255,255,.08)' }} data-testid={testid}>
    <div ref={host} className="absolute inset-0"/>
    {state.phase !== 'ready' && <div className="absolute inset-0 grid place-items-center text-[12.5px] px-4 text-center" style={{ color: state.phase === 'error' ? '#fecaca' : 'rgba(255,255,255,.5)' }}>{state.phase === 'loading' ? 'Loading the model…' : `Couldn't show the model: ${state.msg}`}</div>}
    {state.info && <div className="absolute left-2 bottom-2 text-[11px] px-2 py-0.5 rounded-md" style={{ background: 'rgba(10,9,16,.75)', color: 'rgba(255,255,255,.65)' }}>{state.info}</div>}
  </div>;
}
