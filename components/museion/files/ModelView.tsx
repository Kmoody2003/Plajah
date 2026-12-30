// Turns an STL, OBJ, PLY, 3MF or GLB file into something you can turn around.
import React, { useEffect, useRef, useState } from 'react';

export const MODEL_FILE = /\.(stl|obj|ply|3mf|glb|gltf)$/i;
const ModelView: React.FC<{ name: string; blob: Blob }> = ({ name, blob }) => {
  const box = useRef<HTMLDivElement>(null), [say, setSay] = useState('Opening…'), [err, setErr] = useState('');
  useEffect(() => {
    let off = () => {}, gone = false;
    void (async () => {
      const [THREE, { OrbitControls }] = await Promise.all([import('three'), import('three/examples/jsm/controls/OrbitControls.js')]), kind = name.split('.').pop()!.toLowerCase(), b = await blob.arrayBuffer(), text = () => new TextDecoder().decode(b), grey = new THREE.MeshStandardMaterial({ color: '#c9cfdc', roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
      const solid = (g: import('three').BufferGeometry) => { if (kind === 'stl' || !g.getAttribute('normal')) g.computeVertexNormals(); /* many STL files leave their normals at zero */ return new THREE.Mesh(g, grey); };
      const made: import('three').Object3D = kind === 'stl' ? solid(new (await import('three/examples/jsm/loaders/STLLoader.js')).STLLoader().parse(b)) : kind === 'ply' ? solid(new (await import('three/examples/jsm/loaders/PLYLoader.js')).PLYLoader().parse(b)) : kind === 'obj' ? new (await import('three/examples/jsm/loaders/OBJLoader.js')).OBJLoader().parse(text()) : kind === '3mf' ? new (await import('three/examples/jsm/loaders/3MFLoader.js')).ThreeMFLoader().parse(b) : (await new (await import('three/examples/jsm/loaders/GLTFLoader.js')).GLTFLoader().parseAsync(b, '')).scene;
      if (kind === 'obj') made.traverse(o => { if ((o as any).isMesh) (o as any).material = grey; }); if (kind === 'stl' || kind === 'ply' || kind === '3mf') made.rotation.x = -Math.PI / 2; if (gone || !box.current) return;
      const el = box.current, scene = new THREE.Scene(), hold = new THREE.Group(); hold.add(made); const b3 = new THREE.Box3().setFromObject(hold), size = b3.getSize(new THREE.Vector3()), r = size.length() / 2; if (!(r > 0)) throw new Error('There is no shape in this file.'); hold.position.sub(b3.getCenter(new THREE.Vector3())); scene.add(hold, new THREE.HemisphereLight('#ffffff', '#3a3550', 2.1)); const sun = new THREE.DirectionalLight('#ffffff', 2.2); sun.position.set(1, 2, 1.5); scene.add(sun);
      const cam = new THREE.PerspectiveCamera(40, 1, r / 100, r * 30), ren = new THREE.WebGLRenderer({ antialias: true, alpha: true }); ren.setPixelRatio(Math.min(2, devicePixelRatio)); el.prepend(ren.domElement); ren.domElement.setAttribute('role', 'img'); ren.domElement.setAttribute('aria-label', `3D model from ${name}`); cam.position.set(1, 0.7, 1.4).normalize().multiplyScalar(r * 3.1);
      const ctl = new OrbitControls(cam, ren.domElement), draw = () => ren.render(scene, cam), fit = () => { const w = el.clientWidth, h = el.clientHeight; ren.setSize(w, h); cam.aspect = w / Math.max(1, h); cam.updateProjectionMatrix(); draw(); }, see = new ResizeObserver(fit); ctl.addEventListener('change', draw); see.observe(el); fit();
      // STL and OBJ carry no unit, so none is claimed.
      setSay(`${[size.x, size.y, size.z].map(v => Number(v.toPrecision(4)).toLocaleString()).join(' × ')}${kind === '3mf' ? ' mm' : ' in the file’s own units'}. Drag to turn it.`);
      off = () => { see.disconnect(); ctl.dispose(); scene.traverse(o => (o as any).geometry?.dispose?.()); grey.dispose(); ren.dispose(); ren.domElement.remove(); };
    })().catch(e => { if (!gone) { setErr(e?.message || 'This model could not be read.'); setSay(''); } });
    return () => { gone = true; off(); };
  }, [name, blob]);
  return <div ref={box} className="fv-3d">{(say || err) && <p role={err ? 'alert' : undefined}>{err || say}</p>}</div>;
};
export default ModelView;
