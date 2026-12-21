// games/apex/tools/foliage/compareEntry.ts
//
// Interactive & headless lookdev comparison scene for Neon vegetation assets.
// Supports locked views:
//   - ?mode=pair&dist=10|35|90|200&weather=sun|rain&lod=auto|0|1|2|3&time=0
//   - ?mode=side&species=conifer|deciduous&weather=sun|rain&yaw=0|90|180|270
//   - ?mode=impostor&species=conifer|deciduous&yaw=0|90&weather=sun|rain
//   - ?mode=wind&weather=sun&time=0|1.3|2.6
// Exposes window.__COMPARE_READY__ with render metrics (tris, drawCalls, activeLods).

import * as THREE from 'three';
import {
  RAIN_WEATHER_PRESET,
  SUN_WEATHER_PRESET,
  loadFoliageRuntimeHandle,
  type FoliageRuntimeHandle,
} from '../../src/foliage/adapter';
import { createImpostorRingBatch, type ImpostorPlacement } from '../../src/foliage/impostorRing';
import type { FoliageManifest } from '../../src/foliage/types';

function createSkyDome(isRain: boolean): THREE.Mesh {
  const geo = new THREE.SphereGeometry(600, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: isRain ? new THREE.Color(0.18, 0.24, 0.30) : new THREE.Color(0.14, 0.36, 0.72) },
      uHor: { value: isRain ? new THREE.Color(0.42, 0.48, 0.54) : new THREE.Color(0.68, 0.79, 0.90) },
      uSunDir: { value: new THREE.Vector3(...(isRain ? RAIN_WEATHER_PRESET : SUN_WEATHER_PRESET).sunDirection).normalize() },
      uSunGlow: { value: isRain ? 0.08 : 0.65 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uTop, uHor, uSunDir; uniform float uSunGlow; varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uHor, uTop, pow(h, 0.55));
        float sun = pow(max(0.0, dot(normalize(vDir), normalize(uSunDir))), 32.0) * uSunGlow;
        col += vec3(1.0, 0.90, 0.70) * sun;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function createGround(isRain: boolean): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(900, 900);
  geo.rotateX(-Math.PI / 2);
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = isRain ? '#2a3426' : '#4a5a34';
  ctx.fillRect(0, 0, 512, 512);
  // Deterministic PRNG organic turf mottling (zero grid aliasing/moiré at 90-200m!)
  let seed = 48271;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512, y = rand() * 512, rad = 14 + rand() * 44;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(30,40,22,0.16)' : 'rgba(92,108,58,0.14)';
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 5000; i++) {
    const x = rand() * 512, y = rand() * 512;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(20,30,14,0.22)' : 'rgba(100,118,62,0.18)';
    ctx.fillRect(x, y, 2 + rand() * 4, 2 + rand() * 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: isRain ? 0.36 : 0.94,
    metalness: isRain ? 0.06 : 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

(async () => {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode') ?? 'pair';
  const dist = Number(params.get('dist') ?? '35');
  const weatherName = params.get('weather') === 'rain' ? 'rain' : 'sun';
  const isRain = weatherName === 'rain';
  const weather = isRain ? RAIN_WEATHER_PRESET : SUN_WEATHER_PRESET;
  const forceLodParam = params.get('lod') ?? 'auto';
  const timeSec = Number(params.get('time') ?? '0');
  const yawDeg = Number(params.get('yaw') ?? '0');
  const species = params.get('species') === 'deciduous' ? 'deciduous' : 'conifer';

  const W = Number(params.get('w') ?? '1280');
  const H = Number(params.get('h') ?? '720');
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = isRain ? 1.24 : 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.style.margin = '0';
  document.body.style.background = '#111';
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.add(createSkyDome(isRain));
  scene.add(createGround(isRain));
  if (weather.fogColor && weather.fogDensity) {
    scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...weather.fogColor).getHex(), weather.fogDensity);
  }

  const hemi = new THREE.HemisphereLight(
    new THREE.Color().setRGB(...weather.skyColor),
    new THREE.Color().setRGB(...weather.groundColor),
    isRain ? 2.15 : 1.55,
  );
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(new THREE.Color().setRGB(...weather.sunColor), isRain ? 0.85 : 1.35);
  sun.position.set(...weather.sunDirection).multiplyScalar(80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -40; sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40; sun.shadow.camera.bottom = -40;
  sun.shadow.camera.near = 5; sun.shadow.camera.far = 200;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const manifest: FoliageManifest = await (await fetch('/gen/foliage-manifest.json')).json();
  const conDef = manifest.variants.find((v) => v.species === 'conifer' && v.isHero)!;
  const decDef = manifest.variants.find((v) => v.species === 'deciduous' && v.isHero)!;

  const cam = new THREE.PerspectiveCamera(46, W / H, 0.25, 900);
  const handles: FoliageRuntimeHandle[] = [];
  const activeLods: Record<string, number> = {};

  if (mode === 'pair' || mode === 'wind') {
    const hCon = await loadFoliageRuntimeHandle('/gen', conDef, weather);
    const hDec = await loadFoliageRuntimeHandle('/gen', decDef, weather);
    hCon.group.position.set(-10.5, 0, 0);
    hDec.group.position.set(10.5, 0, 0);
    scene.add(hCon.group, hDec.group);
    handles.push(hCon, hDec);

    const viewDist = mode === 'wind' ? 36 : dist;
    if (viewDist <= 12) {
      // At 10 m inspect bark fissures, root collar, lower stubs & open branch underside on both trees.
      cam.fov = 60; cam.updateProjectionMatrix();
      hCon.group.position.set(-5.8, 0, 0);
      hDec.group.position.set(5.8, 0, 0);
      cam.position.set(0, 2.2, viewDist);
      cam.lookAt(0, 5.2, 0);
    } else {
      const lookY = 11.2;
      const camY = Math.max(2.6, 2.2 + viewDist * 0.045);
      cam.position.set(0, camY, viewDist);
      cam.lookAt(0, lookY, 0);
    }

    // Distance shots show BOTH real auto-selected LODs (or explicit ?lod=0|1|2|3 override)
    if (forceLodParam !== 'auto') {
      const l = Number(forceLodParam) as 0 | 1 | 2 | 3;
      for (const h of handles) h.setForcedLod(l);
    }
    // In rain add wet slate-grey asphalt strip (reflecting sky) & falling streaks matching wet race ref
    if (isRain) {
      const strip = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 260),
        new THREE.MeshStandardMaterial({ color: 0x30363e, roughness: 0.22, metalness: 0.18 }),
      );
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.02, 110);
      strip.receiveShadow = true;
      scene.add(strip);
      const streakPts: number[] = [];
      for (let i = 0; i < 900; i++) {
        const rx = ((i * 73) % 1000) / 1000 * 60 - 30;
        const ry = ((i * 197) % 1000) / 1000 * 32;
        const rz = cam.position.z - 6 - ((i * 431) % 1000) / 1000 * 44;
        streakPts.push(rx, ry, rz, rx - 0.12, ry - 0.85, rz);
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(streakPts, 3));
      scene.add(new THREE.LineSegments(rGeo, new THREE.LineBasicMaterial({ color: 0xc2d4e6, transparent: true, opacity: 0.26 })));
    }
  } else if (mode === 'side') {
    const def = species === 'conifer' ? conDef : decDef;
    const h = await loadFoliageRuntimeHandle('/gen', def, weather);
    h.setForcedLod(0);
    scene.add(h.group);
    handles.push(h);
    const yaw = (yawDeg * Math.PI) / 180;
    const r = species === 'conifer' ? 36 : 34;
    cam.position.set(Math.sin(yaw) * r, 10.5, Math.cos(yaw) * r);
    cam.lookAt(0, species === 'conifer' ? 12.2 : 10.5, 0);
  } else if (mode === 'impostor') {
    const def = species === 'conifer' ? conDef : decDef;
    const h0 = await loadFoliageRuntimeHandle('/gen', def, weather);
    const h3 = await loadFoliageRuntimeHandle('/gen', def, weather);
    h0.setForcedLod(0);
    h3.setForcedLod(3);
    const yaw = (yawDeg * Math.PI) / 180;
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const sep = species === 'conifer' ? 9.5 : 12.0;
    h0.group.position.set(-rightX * sep, 0, -rightZ * sep);
    h3.group.position.set(rightX * sep, 0, rightZ * sep);
    scene.add(h0.group, h3.group);
    handles.push(h0, h3);
    cam.position.set(Math.sin(yaw) * 52, 11.5, Math.cos(yaw) * 52);
    cam.lookAt(0, species === 'conifer' ? 12 : 10.5, 0);
  } else if (mode === 'grove') {
    // Layered roadside racing corridor preview: 8 hero/B 3D trees near camera + 48 instanced 8×8 impostor-ring trees beyond!
    const roadMat = new THREE.MeshStandardMaterial({
      color: isRain ? 0x262c34 : 0x3b3d40,
      roughness: isRain ? 0.18 : 0.86,
      metalness: isRain ? 0.24 : 0.02,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(14, 480), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.02, -160);
    road.receiveShadow = true;
    scene.add(road);

    const conB = manifest.variants.find((v) => v.id === 'conifer_douglas_fir_b') ?? conDef;
    const decB = manifest.variants.find((v) => v.id === 'deciduous_white_oak_b') ?? decDef;
    const nearSpecs: [typeof conDef, number, number, number, number][] = [
      [conDef, -14, -22, 0.96, 0.4],
      [decDef, 15, -28, 0.94, 1.8],
      [conB, -18, -50, 1.04, 2.6],
      [decB, 19, -56, 0.98, 0.9],
      [conDef, -22, -78, 1.08, 4.1],
      [decDef, 24, -84, 1.02, 5.2],
      [conB, -15, -102, 0.92, 1.2],
      [decB, 16, -110, 0.96, 3.3],
    ];
    const nearLoaded = await Promise.all(nearSpecs.map(async ([def, x, z, sc, yaw]) => {
      const h = await loadFoliageRuntimeHandle('/gen', def, weather);
      h.group.position.set(x, 0, z);
      h.group.rotation.y = yaw;
      h.group.scale.setScalar(sc);
      scene.add(h.group);
      handles.push(h);
      return h;
    }));
    void nearLoaded;

    // Instanced outer impostor rings (1 draw call per hero variant!) aligned to shared uNearR=115m
    const texLoader = new THREE.TextureLoader();
    const loadTex = (rel: string, srgb: boolean) => new Promise<THREE.Texture>((resolve, reject) => {
      texLoader.load(`/gen/${rel}`, (t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        resolve(t);
      }, undefined, reject);
    });
    const [conAlb, conNrm, decAlb, decNrm] = await Promise.all([
      loadTex(conDef.impostor!.albedoFile, true),
      loadTex(conDef.impostor!.normalFile, false),
      loadTex(decDef.impostor!.albedoFile, true),
      loadTex(decDef.impostor!.normalFile, false),
    ]);
    const conPlacements: ImpostorPlacement[] = [];
    const decPlacements: ImpostorPlacement[] = [];
    let s = 1337;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 48; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (16 + rand() * 85);
      const z = -118 - rand() * 210;
      const item: ImpostorPlacement = {
        x, y: 0, z,
        scale: 0.85 + rand() * 0.35,
        yaw: rand() * Math.PI * 2,
        tint: 0.86 + rand() * 0.24,
      };
      if (rand() < 0.56) conPlacements.push(item); else decPlacements.push(item);
    }
    const conRing = createImpostorRingBatch(conDef, conAlb, conNrm, conPlacements, {
      uNearR: { value: 112 },
      weather,
      enableFadeRing: true,
    });
    const decRing = createImpostorRingBatch(decDef, decAlb, decNrm, decPlacements, {
      uNearR: { value: 112 },
      weather,
      enableFadeRing: true,
    });
    conRing.setTime(timeSec);
    decRing.setTime(timeSec);
    scene.add(conRing.mesh, decRing.mesh);
    cam.position.set(0, 3.2, 8);
    cam.lookAt(0, 6.2, -90);
  }

  for (const h of handles) {
    activeLods[h.variant.id] = h.update(timeSec, cam.position);
  }
  renderer.render(scene, cam);

  // Diagnostic HUD stamp in top-left corner for blind screenshot review
  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;left:10px;top:10px;padding:6px 10px;background:rgba(10,14,18,0.72);color:#eef;font:12px/1.35 ui-monospace,Consolas,monospace;border-radius:4px;border:1px solid rgba(255,255,255,0.18)';
  const lodLabel = Object.entries(activeLods).map(([k, l]) => `${k.split('_')[0]}:L${l}`).join(' ');
  hud.textContent = `mode=${mode} dist=${mode === 'pair' ? dist + 'm' : '-'} weather=${weatherName} yaw=${yawDeg}° t=${timeSec}s | ${lodLabel} | tris=${renderer.info.render.triangles} draws=${renderer.info.render.calls}`;
  document.body.appendChild(hud);

  (window as unknown as { __COMPARE_READY__: unknown }).__COMPARE_READY__ = {
    mode,
    dist,
    weather: weatherName,
    yawDeg,
    timeSec,
    activeLods,
    triangles: renderer.info.render.triangles,
    calls: renderer.info.render.calls,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
  };
})();
