/**
 * services/anima/plajahMascots.ts
 *
 * Official Plajah Kith Mascot Kaijus — Fully Articulated Vector Rigs & Animation Cycles
 *
 * Implements the authentic Kith Style Bible and character sheets for Plajah's three canonical mascots:
 *
 * 1. 📷 REELLO (aka LUMI) — The Vision & Film Mascot
 *    - Domain: Reello / Film / Moving Image / Visual FX / Vision
 *    - Palette: Navy speckled body (#2B3A5E, #1F2B52), vibrant orange bandit eye patches (#F2621C),
 *      white pale face mask (#FDFDFF), orange/peach belly (#F07432, #F6B07A) with white flame mark (#FFFFFF),
 *      navy horn spikes (#18263F), magenta/orange 10-lobe radiating serrated frill fan (#F7873A -> #BE2A7A),
 *      and vintage rangefinder camera on a strap.
 *    - Expression: Cat-dome head, slanted black brow wedges, grumpy default face, glowing amber/orange eyes.
 *    - Motion: "The Director's Walk" on 2s with camera sway and frill spring dynamics.
 *
 * 2. 🎵 CHORA (aka LORIK) — The Sonic & Music Mascot
 *    - Domain: Chora / Melos / Audio / Harmonics / Sacred Sound
 *    - Palette: Lavender/purple speckled body (#7A66BC, #2F3C72), purple bandit eye patches (#7A63BF),
 *      white pale face mask (#FDFDFF), segmented magenta belly (#C2257C) with golden music notes mark (#F39A45),
 *      navy cat-ear horns (#1C2D4E) with magenta crest spike (#D1287F), orange/magenta frill fan (#F7873A -> #C2287C),
 *      and black "LORIK" music book.
 *    - Expression: Cat-dome head, slanted black brow wedges, focused gaze, dark purple slit-pupil eyes.
 *    - Motion: "The Harmonic Strut" on 2s with music book bob and frill spring resonance.
 *
 * 3. 🎨 TUTTO — PLACEHOLDER RIG. The procedural drawing below is a first attempt that does NOT match
 *    the approved design. The approved look is the vinyl-toy concept art in docs/mascots/tutto-concepts/
 *    (concept 4 is the base for the turnaround). Redraw before exposing Tutto in any picker.
 *
 * 3. 🎨 TUTTO — The Canvas & Creation Mascot
 *    - Domain: Tutto / the creative canvas ("One canvas, every shape.") / Design / Writing / Making —
 *      the artist who also runs the meeting: creative, warm and business-sharp.
 *    - Species: Phoenix x dragon Kith Kaiju. Dragon-strut wings with phoenix-feather membranes, stegosaurus-like
 *      rounded diamond back plates tipped with ember, and a phoenix flame plume at the tail tip.
 *    - Palette: Crimson speckled body (#C8213A, #8E1430), deep magenta bandit eye patches (#A0145E),
 *      white pale face mask (#FDFDFF), segmented magenta belly (#B3176A) with ember-gold flame "T" mark (#FFB23E),
 *      dark magenta swept dragon horns (#5E0F3A), three-plume phoenix crest and frill fan (#C8213A -> #FFB23E),
 *      ember-gold glow (#FF9F1C).
 *    - Outfit & prop: Black mock-turtleneck (keynote-presenter style, ribbed collar, cropped over the belly) and a
 *      slim drawing tablet with a glowing canvas screen, plus a stylus in the other paw.
 *    - Expression: Cat-dome head, slanted black brow wedges, confident half-smile, ember-gold slit-pupil eyes.
 *    - Motion: "The Keynote Glide" on 2s — a calm presenter stride with the tablet held up, wing flutter and
 *      plate/frill spring follow-through.
 */

import type { AnimaBone } from './types';

let relloSvgImg: any = null;
let choraSvgImg: any = null;

export function getRelloSvgImage(): any {
  if (typeof Image === 'undefined') return null;
  if (!relloSvgImg) {
    relloSvgImg = new Image();
    relloSvgImg.src = '/kith-party/characters/rello.svg';
  }
  return relloSvgImg;
}

export function getChoraSvgImage(): any {
  if (typeof Image === 'undefined') return null;
  if (!choraSvgImg) {
    choraSvgImg = new Image();
    choraSvgImg.src = '/kith-party/characters/chora.svg';
  }
  return choraSvgImg;
}

export type PlajahMascotId = 'rello' | 'chora' | 'tutto';

export interface PlajahMascotRig {
  id: PlajahMascotId;
  name: string;
  alias?: string;
  title: string;
  species: 'Kith Kaiju';
  domain: 'Film & Vision' | 'Music & Sound' | 'Canvas & Creation';
  primaryColor: string;
  accentColor: string;
  bellyColor: string;
  glowColor: string;
  prop: 'camera' | 'book' | 'tablet';
  svgPath: string;
  svgViewBox: string;
  bones: AnimaBone[];
  drawRoutine: (ctx: CanvasRenderingContext2D, t: number, frame: number, scale?: number) => void;
}

export const PLAJAH_MASCOTS: Record<PlajahMascotId, PlajahMascotRig> = {
  // ───────────────────────────────────────────────────────────────────────────
  // 1. REELLO (LUMI) — THE VISION & FILM KAIJU
  // ─────────────────────────────────────────────────────────────────────────
  rello: {
    id: 'rello',
    name: 'Reello',
    alias: 'Lumi',
    title: 'The Vision & Film Kaiju',
    species: 'Kith Kaiju',
    domain: 'Film & Vision',
    primaryColor: '#2B3A5E',
    accentColor: '#F2621C',
    bellyColor: '#F07432',
    glowColor: '#FF8A2A',
    prop: 'camera',
    svgPath: '/kith-party/characters/rello.svg',
    svgViewBox: '-40 -64 480 510',
    bones: [
      { id: 'rel_root', name: 'Root Pelvis', parentId: null, length: 0, baseAngle: 0, pivot: [0, 0, 0] },
      { id: 'rel_body', name: 'Torso & Belly', parentId: 'rel_root', length: 50, baseAngle: -90, pivot: [0, -30, 0] },
      { id: 'rel_neck', name: 'Neck Pivot', parentId: 'rel_body', length: 30, baseAngle: -90, pivot: [0, -112, 0] },
      { id: 'rel_head', name: 'Cat-Dome Head', parentId: 'rel_neck', length: 45, baseAngle: 0, pivot: [0, -175, 0] },
      { id: 'rel_frill', name: 'Serrated Frill Fan', parentId: 'rel_head', length: 50, baseAngle: 0, pivot: [0, -180, 0] },
      { id: 'rel_horns', name: 'Navy Horn Spikes', parentId: 'rel_head', length: 35, baseAngle: -90, pivot: [0, -238, 0] },
      { id: 'rel_arm_l', name: 'Left Arm & Paw', parentId: 'rel_body', length: 48, baseAngle: 75, pivot: [-40, -103, 0] },
      { id: 'rel_arm_r', name: 'Right Arm & Camera', parentId: 'rel_body', length: 48, baseAngle: 75, pivot: [40, -103, 0] },
      { id: 'rel_leg_l', name: 'Left Leg & Claws', parentId: 'rel_root', length: 35, baseAngle: 90, pivot: [-24, -32, 0] },
      { id: 'rel_leg_r', name: 'Right Leg & Claws', parentId: 'rel_root', length: 35, baseAngle: 90, pivot: [24, -32, 0] },
      { id: 'rel_tail', name: 'Spiked Dorsal Tail', parentId: 'rel_root', length: 65, baseAngle: 155, pivot: [-22, -22, 0] },
    ],
    drawRoutine: (ctx, t, frame, scale = 1.0) => {
      ctx.save();
      ctx.scale(scale, scale);

      // Kith Character Space: Feet at (0, 0), Top of Horns at ~-268
      const walk = t * Math.PI * 2 * 0.8;
      const bob = Math.abs(Math.sin(walk)) * 8;
      const lean = Math.sin(walk) * 3;
      const legStride = Math.sin(walk) * 16;
      const tailSway = Math.sin(walk - 0.5) * 14;
      const blink = Math.sin(t * 3) > 0.92;

      ctx.translate(0, -bob);
      ctx.rotate((lean * Math.PI) / 180);

      // 1. Ground Drop Shadow
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 4 + bob * 0.4, 75, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const img = getRelloSvgImage();
      if (img && img.complete && img.naturalWidth > 0) {
        // Render the exact canonical SVG artwork from public/kith-party/characters/rello.svg
        // The SVG viewBox is [-40, -64, 480, 510], with feet anchored at (200, 420)
        ctx.drawImage(img, -200, -420, 400, 425);

        // Camera Flash on beat
        if (Math.sin(t * Math.PI * 4) > 0.85) {
          ctx.save();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.beginPath();
          ctx.arc(75, -180, 22, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.restore();
        return;
      }

      // 2. Tail with Dorsal Spikes (Trailing behind left)
      ctx.save();
      ctx.translate(-22, -22);
      ctx.rotate(((tailSway - 15) * Math.PI) / 180);

      // Main tail body
      ctx.fillStyle = '#2B3A5E';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-25, -2, -45, 12, -60, 26);
      ctx.bezierCurveTo(-45, 20, -25, 12, 0, 8);
      ctx.closePath();
      ctx.fill();

      // Tail spikes
      ctx.fillStyle = '#F07432';
      ctx.beginPath();
      ctx.moveTo(-25, 0); ctx.lineTo(-32, -10); ctx.lineTo(-35, 3); ctx.closePath();
      ctx.moveTo(-42, 10); ctx.lineTo(-50, 2); ctx.lineTo(-48, 16); ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 3. Serrated Frill Fan (radiating crown behind head)
      ctx.save();
      ctx.translate(0, -175);
      const fanSway = Math.sin(walk * 1.5) * 2;
      ctx.rotate((fanSway * Math.PI) / 180);

      // Draw symmetrical frill lobes (orange on upper sides, magenta below)
      const frillAngles = [-114, -70, -26, 26, 70, 114];
      for (const ang of frillAngles) {
        ctx.save();
        ctx.rotate((ang * Math.PI) / 180);
        const isUpper = Math.abs(ang) < 80;
        const grad = ctx.createLinearGradient(0, 10, 0, -82);
        if (isUpper) {
          grad.addColorStop(0, '#C24A1C');
          grad.addColorStop(0.5, '#F7873A');
          grad.addColorStop(1, '#F9A45E');
        } else {
          grad.addColorStop(0, '#6E0D4D');
          grad.addColorStop(0.5, '#BE2A7A');
          grad.addColorStop(1, '#E4509F');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(-32, 10);
        ctx.lineTo(-4, -78);
        ctx.quadraticCurveTo(0, -84, 4, -78);
        ctx.lineTo(32, 10);
        ctx.closePath();
        ctx.fill();

        // Shading facet
        ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.beginPath();
        ctx.moveTo(4, -78);
        ctx.lineTo(32, 10);
        ctx.lineTo(2, 10);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 4. Chunky Pear-Shaped Body (Navy speckled)
      ctx.save();
      const bodyGrad = ctx.createLinearGradient(0, -120, 0, -20);
      bodyGrad.addColorStop(0, '#1F2B52');
      bodyGrad.addColorStop(0.6, '#2B3A5E');
      bodyGrad.addColorStop(1, '#26324F');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, -68, 48, 54, 0, 0, Math.PI * 2);
      ctx.fill();

      // Body volume shading
      const bodyVol = ctx.createRadialGradient(-16, -85, 8, 0, -68, 54);
      bodyVol.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
      bodyVol.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
      bodyVol.addColorStop(1, 'rgba(10, 5, 25, 0.35)');
      ctx.fillStyle = bodyVol;
      ctx.beginPath();
      ctx.ellipse(0, -68, 48, 54, 0, 0, Math.PI * 2);
      ctx.fill();

      // 5. Belly Plate (Warm Orange with White Flame Emblem)
      const bellyGrad = ctx.createRadialGradient(0, -60, 4, 0, -60, 36);
      bellyGrad.addColorStop(0, '#F6B07A');
      bellyGrad.addColorStop(1, '#F07432');
      ctx.fillStyle = bellyGrad;
      ctx.beginPath();
      ctx.ellipse(0, -62, 28, 38, 0, 0, Math.PI * 2);
      ctx.fill();

      // White Flame Emblem on Belly
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(0, -38);
      ctx.bezierCurveTo(-10, -38, -15, -46, -13, -56);
      ctx.bezierCurveTo(-12, -62, -7, -66, -6, -74);
      ctx.bezierCurveTo(-2, -69, -1, -64, -3, -59);
      ctx.bezierCurveTo(0, -66, 4, -72, 3, -80);
      ctx.bezierCurveTo(9, -73, 12, -65, 10, -58);
      ctx.bezierCurveTo(15, -51, 10, -38, 0, -38);
      ctx.closePath();
      ctx.fill();

      // Flame core accent
      ctx.fillStyle = '#F59A3A';
      ctx.beginPath();
      ctx.ellipse(0, -48, 5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 6. Chubby Legs & Paws with White Claws
      ctx.save();
      // Left Leg
      ctx.fillStyle = '#2B3A5E';
      ctx.beginPath();
      ctx.roundRect(-36 + legStride * 0.5, -34, 24, 34, 10);
      ctx.fill();
      // Left Toe Claws
      ctx.fillStyle = '#FFF3E8';
      ctx.beginPath();
      ctx.arc(-32 + legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(-24 + legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(-16 + legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.fill();

      // Right Leg
      ctx.fillStyle = '#2B3A5E';
      ctx.beginPath();
      ctx.roundRect(12 - legStride * 0.5, -34, 24, 34, 10);
      ctx.fill();
      // Right Toe Claws
      ctx.fillStyle = '#FFF3E8';
      ctx.beginPath();
      ctx.arc(16 - legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(24 - legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(32 - legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 7. Cat-Dome Head, Face Mask, Eyes & Horns
      ctx.save();
      ctx.translate(0, -175);
      const headNod = Math.sin(walk) * 2;
      ctx.rotate((headNod * Math.PI) / 180);

      // Navy Horn Spikes (Left & Right)
      ctx.fillStyle = '#18263F';
      // Left Horn
      ctx.beginPath();
      ctx.moveTo(-44, -30);
      ctx.bezierCurveTo(-54, -58, -48, -78, -36, -92);
      ctx.bezierCurveTo(-26, -80, -18, -58, -14, -38);
      ctx.closePath();
      ctx.fill();
      // Right Horn
      ctx.beginPath();
      ctx.moveTo(44, -30);
      ctx.bezierCurveTo(54, -58, 48, -78, 36, -92);
      ctx.bezierCurveTo(26, -80, 18, -58, 14, -38);
      ctx.closePath();
      ctx.fill();

      // Central Crest Spike
      ctx.fillStyle = '#CC2A80';
      ctx.beginPath();
      ctx.moveTo(-10, -56);
      ctx.quadraticCurveTo(-6, -85, 0, -98);
      ctx.quadraticCurveTo(6, -85, 10, -56);
      ctx.closePath();
      ctx.fill();

      // Head Hood (Dark Navy Dome)
      const hoodGrad = ctx.createLinearGradient(0, -70, 0, 20);
      hoodGrad.addColorStop(0, '#1F2B52');
      hoodGrad.addColorStop(0.5, '#3B4277');
      hoodGrad.addColorStop(1, '#2B3A5E');
      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.ellipse(0, -10, 64, 56, 0, 0, Math.PI * 2);
      ctx.fill();

      // Forehead Shards / Scales
      ctx.fillStyle = '#16233F';
      for (const [sx, sy] of [[-14, -42], [14, -42], [-28, -32], [28, -32]]) {
        ctx.beginPath();
        ctx.ellipse(sx, sy, 4, 7, (sx > 0 ? 25 : -25) * Math.PI / 180, 0, Math.PI * 2);
        ctx.fill();
      }

      // White Face Mask Opening
      ctx.fillStyle = '#FDFDFF';
      ctx.beginPath();
      ctx.ellipse(0, 4, 54, 42, 0, 0, Math.PI * 2);
      ctx.fill();

      // Forehead Dark V-Point dropping between eyes
      ctx.fillStyle = '#1F2B52';
      ctx.beginPath();
      ctx.moveTo(-14, -28);
      ctx.lineTo(14, -28);
      ctx.lineTo(0, -10);
      ctx.closePath();
      ctx.fill();

      // Reello's Signature Vibrant Orange Bandit Eye Patches!
      ctx.fillStyle = '#F2621C';
      // Left eye patch
      ctx.beginPath();
      ctx.ellipse(-26, 2, 22, 17, -0.15, 0, Math.PI * 2);
      ctx.fill();
      // Right eye patch
      ctx.beginPath();
      ctx.ellipse(26, 2, 22, 17, 0.15, 0, Math.PI * 2);
      ctx.fill();

      // Cheek Blush
      ctx.fillStyle = 'rgba(245, 154, 166, 0.7)';
      ctx.beginPath();
      ctx.ellipse(-38, 16, 9, 5, 0, 0, Math.PI * 2);
      ctx.ellipse(38, 16, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Slanted Black Brow Wedges (Signature grumpy/determined expression)
      ctx.fillStyle = '#0B0A10';
      ctx.beginPath();
      ctx.moveTo(-45, -8); ctx.lineTo(-8, 4); ctx.lineTo(-10, 10); ctx.lineTo(-44, -2); ctx.closePath();
      ctx.moveTo(45, -8); ctx.lineTo(8, 4); ctx.lineTo(10, 10); ctx.lineTo(44, -2); ctx.closePath();
      ctx.fill();

      // Glowing Amber/Orange Eyes
      if (!blink) {
        ctx.fillStyle = '#FF4A12';
        ctx.beginPath();
        ctx.ellipse(-24, 4, 10, 14, -0.05, 0, Math.PI * 2);
        ctx.ellipse(24, 4, 10, 14, 0.05, 0, Math.PI * 2);
        ctx.fill();

        // Amber Inner Eye Gradient
        ctx.fillStyle = '#FF8A2E';
        ctx.beginPath();
        ctx.ellipse(-24, 5, 7, 10, 0, 0, Math.PI * 2);
        ctx.ellipse(24, 5, 7, 10, 0, 0, Math.PI * 2);
        ctx.fill();

        // Dark Slit Pupil
        ctx.fillStyle = '#1A0602';
        ctx.beginPath();
        ctx.ellipse(-24, 5, 3, 9, 0, 0, Math.PI * 2);
        ctx.ellipse(24, 5, 3, 9, 0, 0, Math.PI * 2);
        ctx.fill();

        // Catchlight sparkle
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-26, 1, 2.5, 0, Math.PI * 2);
        ctx.arc(22, 1, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Closed blink slit
        ctx.strokeStyle = '#0B0A10';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-34, 6); ctx.quadraticCurveTo(-24, 12, -14, 6);
        ctx.moveTo(14, 6); ctx.quadraticCurveTo(24, 12, 34, 6);
        ctx.stroke();
      }

      // Small Triangle Nose & Grumpy Mouth
      ctx.fillStyle = '#0B0A10';
      ctx.beginPath();
      ctx.moveTo(-2.5, 14); ctx.lineTo(2.5, 14); ctx.lineTo(0, 17); ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#0B0A10';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 26, 8, 1.1 * Math.PI, 1.9 * Math.PI); // grumpy downturn
      ctx.stroke();
      ctx.restore();

      // 8. Chubby Arms & Rangefinder Camera Prop
      ctx.save();
      // Left Arm (hanging at side)
      ctx.fillStyle = '#2B3A5E';
      ctx.beginPath();
      ctx.roundRect(-46, -100, 16, 42, 8);
      ctx.fill();
      // Left Paw
      ctx.fillStyle = '#F27E3F';
      ctx.beginPath();
      ctx.arc(-38, -58, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF3E8';
      ctx.fillRect(-42, -52, 3, 4);
      ctx.fillRect(-38, -52, 3, 4);
      ctx.fillRect(-34, -52, 3, 4);

      // Right Arm (holding vintage camera)
      ctx.fillStyle = '#2B3A5E';
      ctx.beginPath();
      ctx.roundRect(30, -100, 16, 38, 8);
      ctx.fill();

      // Camera Strap around neck
      ctx.strokeStyle = '#F2621C';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-20, -110);
      ctx.quadraticCurveTo(0, -60, 36, -70);
      ctx.stroke();

      // Vintage Rangefinder Camera
      ctx.save();
      ctx.translate(34, -72);
      ctx.rotate(-0.1);
      ctx.fillStyle = '#1A1822';
      ctx.strokeStyle = '#D4D0E0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-14, -10, 28, 20, 3);
      ctx.fill();
      ctx.stroke();

      // Metal top plate
      ctx.fillStyle = '#D4D0E0';
      ctx.fillRect(-14, -10, 28, 5);

      // Lens barrel
      ctx.fillStyle = '#0B0A10';
      ctx.beginPath();
      ctx.arc(0, 2, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#F2621C';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Glass lens reflection
      ctx.fillStyle = '#00DAF3';
      ctx.beginPath();
      ctx.arc(-2, 0, 2, 0, Math.PI * 2);
      ctx.fill();

      // Camera Flash Burst on beat!
      if (Math.sin(t * Math.PI * 4) > 0.85) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.beginPath();
        ctx.arc(10, -12, 12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Right Paw holding camera
      ctx.fillStyle = '#F27E3F';
      ctx.beginPath();
      ctx.arc(38, -65, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    },
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 2. CHORA (LORIK) — THE SONIC & MUSIC KAIJU
  // ─────────────────────────────────────────────────────────────────────────
  chora: {
    id: 'chora',
    name: 'Chora',
    alias: 'Lorik',
    title: 'The Sonic & Music Kaiju',
    species: 'Kith Kaiju',
    domain: 'Music & Sound',
    primaryColor: '#7A66BC',
    accentColor: '#C2257C',
    bellyColor: '#C2257C',
    glowColor: '#B04BFF',
    prop: 'book',
    svgPath: '/kith-party/characters/chora.svg',
    svgViewBox: '-40 -64 480 510',
    bones: [
      { id: 'cho_root', name: 'Root Pelvis', parentId: null, length: 0, baseAngle: 0, pivot: [0, 0, 0] },
      { id: 'cho_body', name: 'Torso & Belly', parentId: 'cho_root', length: 50, baseAngle: -90, pivot: [0, -30, 0] },
      { id: 'cho_neck', name: 'Neck Pivot', parentId: 'cho_body', length: 30, baseAngle: -90, pivot: [0, -112, 0] },
      { id: 'cho_head', name: 'Cat-Dome Head', parentId: 'cho_neck', length: 45, baseAngle: 0, pivot: [0, -175, 0] },
      { id: 'cho_frill', name: 'Serrated Frill Fan', parentId: 'cho_head', length: 50, baseAngle: 0, pivot: [0, -180, 0] },
      { id: 'cho_horns', name: 'Navy Horn Spikes & Crest', parentId: 'cho_head', length: 35, baseAngle: -90, pivot: [0, -238, 0] },
      { id: 'cho_arm_l', name: 'Left Arm & Mic', parentId: 'cho_body', length: 48, baseAngle: 75, pivot: [-40, -103, 0] },
      { id: 'cho_arm_r', name: 'Right Arm & Book', parentId: 'cho_body', length: 48, baseAngle: 75, pivot: [40, -103, 0] },
      { id: 'cho_leg_l', name: 'Left Leg & Claws', parentId: 'cho_root', length: 35, baseAngle: 90, pivot: [-24, -32, 0] },
      { id: 'cho_leg_r', name: 'Right Leg & Claws', parentId: 'cho_root', length: 35, baseAngle: 90, pivot: [24, -32, 0] },
      { id: 'cho_tail', name: 'Spiked Dorsal Tail', parentId: 'cho_root', length: 65, baseAngle: 155, pivot: [-22, -22, 0] },
    ],
    drawRoutine: (ctx, t, frame, scale = 1.0) => {
      ctx.save();
      ctx.scale(scale, scale);

      // Kith Character Space: Feet at (0, 0), Top of Crest at ~-268
      const walk = t * Math.PI * 2 * 0.85;
      const bob = Math.abs(Math.sin(walk)) * 7;
      const lean = Math.sin(walk) * 2.5;
      const legStride = Math.sin(walk) * 15;
      const tailSway = Math.sin(walk - 0.4) * 16;
      const blink = Math.sin(t * 3.2 + 1) > 0.92;

      ctx.translate(0, -bob);
      ctx.rotate((lean * Math.PI) / 180);

      // 1. Ground Drop Shadow
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 4 + bob * 0.4, 75, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const img = getChoraSvgImage();
      if (img && img.complete && img.naturalWidth > 0) {
        // Render the exact canonical SVG artwork from public/kith-party/characters/chora.svg
        // The SVG viewBox is [-40, -64, 480, 510], with feet anchored at (200, 420)
        ctx.drawImage(img, -200, -420, 400, 425);

        // Floating musical notes from book
        if (Math.sin(t * Math.PI * 3) > 0.4) {
          ctx.save();
          ctx.fillStyle = '#00DAF3';
          ctx.font = 'bold 22px sans-serif';
          ctx.fillText('♫', 50, -210);
          ctx.fillStyle = '#B04BFF';
          ctx.fillText('♪', 85, -250);
          ctx.restore();
        }

        ctx.restore();
        return;
      }

      // 2. Tail with Dorsal Spikes (Trailing behind left)
      ctx.save();
      ctx.translate(-22, -22);
      ctx.rotate(((tailSway - 15) * Math.PI) / 180);

      // Purple Tail Body
      ctx.fillStyle = '#7A66BC';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-25, -2, -45, 12, -60, 26);
      ctx.bezierCurveTo(-45, 20, -25, 12, 0, 8);
      ctx.closePath();
      ctx.fill();

      // Tail spikes (Magenta)
      ctx.fillStyle = '#C21A83';
      ctx.beginPath();
      ctx.moveTo(-25, 0); ctx.lineTo(-32, -10); ctx.lineTo(-35, 3); ctx.closePath();
      ctx.moveTo(-42, 10); ctx.lineTo(-50, 2); ctx.lineTo(-48, 16); ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 3. Serrated Frill Fan (radiating crown behind head)
      ctx.save();
      ctx.translate(0, -175);
      const fanSway = Math.cos(walk * 1.5) * 2;
      ctx.rotate((fanSway * Math.PI) / 180);

      // Symmetrical frill lobes
      const frillAngles = [-114, -70, -26, 26, 70, 114];
      for (const ang of frillAngles) {
        ctx.save();
        ctx.rotate((ang * Math.PI) / 180);
        const isUpper = Math.abs(ang) < 80;
        const grad = ctx.createLinearGradient(0, 10, 0, -82);
        if (isUpper) {
          grad.addColorStop(0, '#C24A1C');
          grad.addColorStop(0.5, '#F7873A');
          grad.addColorStop(1, '#F9A45E');
        } else {
          grad.addColorStop(0, '#6E0D4D');
          grad.addColorStop(0.5, '#C2287C');
          grad.addColorStop(1, '#E4509F');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(-32, 10);
        ctx.lineTo(-4, -78);
        ctx.quadraticCurveTo(0, -84, 4, -78);
        ctx.lineTo(32, 10);
        ctx.closePath();
        ctx.fill();

        // Shading facet
        ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.beginPath();
        ctx.moveTo(4, -78);
        ctx.lineTo(32, 10);
        ctx.lineTo(2, 10);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 4. Chunky Pear-Shaped Body (Purple speckled)
      ctx.save();
      const bodyGrad = ctx.createLinearGradient(0, -120, 0, -20);
      bodyGrad.addColorStop(0, '#5847A4');
      bodyGrad.addColorStop(0.6, '#7A66BC');
      bodyGrad.addColorStop(1, '#6650AE');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, -68, 48, 54, 0, 0, Math.PI * 2);
      ctx.fill();

      // Body volume shading
      const bodyVol = ctx.createRadialGradient(-16, -85, 8, 0, -68, 54);
      bodyVol.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
      bodyVol.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
      bodyVol.addColorStop(1, 'rgba(10, 5, 25, 0.35)');
      ctx.fillStyle = bodyVol;
      ctx.beginPath();
      ctx.ellipse(0, -68, 48, 54, 0, 0, Math.PI * 2);
      ctx.fill();

      // 5. Segmented Magenta Belly Plate with Gold Notes
      ctx.fillStyle = '#C2257C';
      ctx.beginPath();
      ctx.ellipse(0, -62, 28, 38, 0, 0, Math.PI * 2);
      ctx.fill();

      // Segmented horizontal ridge lines
      ctx.strokeStyle = '#9C1C63';
      ctx.lineWidth = 2;
      for (let y = -86; y <= -38; y += 8) {
        const w = 18 - Math.abs(y + 62) * 0.3;
        ctx.beginPath();
        ctx.moveTo(-w, y);
        ctx.quadraticCurveTo(0, y + 2, w, y);
        ctx.stroke();
      }

      // Golden Beamed Eighth Notes Emblem (♫)
      ctx.fillStyle = '#F39A45';
      ctx.beginPath();
      // Note head 1
      ctx.ellipse(-8, -60, 5, 4, -0.3, 0, Math.PI * 2);
      // Note head 2
      ctx.ellipse(8, -65, 5, 4, -0.3, 0, Math.PI * 2);
      ctx.fill();

      // Beamed stems
      ctx.strokeStyle = '#F8B860';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-5, -62); ctx.lineTo(-5, -76); ctx.lineTo(11, -81); ctx.lineTo(11, -67);
      ctx.stroke();
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-5, -75); ctx.lineTo(11, -80);
      ctx.stroke();
      ctx.restore();

      // 6. Chubby Legs & Paws with White Claws
      ctx.save();
      // Left Leg
      ctx.fillStyle = '#6650AE';
      ctx.beginPath();
      ctx.roundRect(-36 + legStride * 0.5, -34, 24, 34, 10);
      ctx.fill();
      // Left Toe Claws
      ctx.fillStyle = '#F4F1F7';
      ctx.beginPath();
      ctx.arc(-32 + legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(-24 + legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(-16 + legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.fill();

      // Right Leg
      ctx.fillStyle = '#6650AE';
      ctx.beginPath();
      ctx.roundRect(12 - legStride * 0.5, -34, 24, 34, 10);
      ctx.fill();
      // Right Toe Claws
      ctx.fillStyle = '#F4F1F7';
      ctx.beginPath();
      ctx.arc(16 - legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(24 - legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.arc(32 - legStride * 0.5, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 7. Cat-Dome Head, Face Mask, Eyes & Horns
      ctx.save();
      ctx.translate(0, -175);
      const headNod = Math.sin(walk) * 2;
      ctx.rotate((headNod * Math.PI) / 180);

      // Navy Horn Spikes (Left & Right)
      ctx.fillStyle = '#1C2D4E';
      // Left Horn
      ctx.beginPath();
      ctx.moveTo(-44, -30);
      ctx.bezierCurveTo(-54, -58, -48, -78, -36, -92);
      ctx.bezierCurveTo(-26, -80, -18, -58, -14, -38);
      ctx.closePath();
      ctx.fill();
      // Right Horn
      ctx.beginPath();
      ctx.moveTo(44, -30);
      ctx.bezierCurveTo(54, -58, 48, -78, 36, -92);
      ctx.bezierCurveTo(26, -80, 18, -58, 14, -38);
      ctx.closePath();
      ctx.fill();

      // Central Tall Magenta Crest Spike
      ctx.fillStyle = '#D1287F';
      ctx.beginPath();
      ctx.moveTo(-10, -56);
      ctx.quadraticCurveTo(-6, -88, 0, -104);
      ctx.quadraticCurveTo(6, -88, 10, -56);
      ctx.closePath();
      ctx.fill();

      // Head Hood (Lavender/Purple Dome)
      const hoodGrad = ctx.createLinearGradient(0, -70, 0, 20);
      hoodGrad.addColorStop(0, '#2F3C72');
      hoodGrad.addColorStop(0.5, '#7A63BF');
      hoodGrad.addColorStop(1, '#5847A4');
      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.ellipse(0, -10, 64, 56, 0, 0, Math.PI * 2);
      ctx.fill();

      // Forehead Shards / Scales
      ctx.fillStyle = '#1F2F55';
      for (const [sx, sy] of [[-14, -42], [14, -42], [-28, -32], [28, -32]]) {
        ctx.beginPath();
        ctx.ellipse(sx, sy, 4, 7, (sx > 0 ? 25 : -25) * Math.PI / 180, 0, Math.PI * 2);
        ctx.fill();
      }

      // White Face Mask Opening
      ctx.fillStyle = '#FDFDFF';
      ctx.beginPath();
      ctx.ellipse(0, 4, 54, 42, 0, 0, Math.PI * 2);
      ctx.fill();

      // Forehead Dark V-Point dropping between eyes
      ctx.fillStyle = '#2F3C72';
      ctx.beginPath();
      ctx.moveTo(-14, -28);
      ctx.lineTo(14, -28);
      ctx.lineTo(0, -10);
      ctx.closePath();
      ctx.fill();

      // Chora's Signature Deep Purple/Lavender Bandit Eye Patches!
      ctx.fillStyle = '#7A66BF';
      // Left eye patch
      ctx.beginPath();
      ctx.ellipse(-26, 2, 22, 17, -0.15, 0, Math.PI * 2);
      ctx.fill();
      // Right eye patch
      ctx.beginPath();
      ctx.ellipse(26, 2, 22, 17, 0.15, 0, Math.PI * 2);
      ctx.fill();

      // Cheek Blush (Soft Lilac Pink)
      ctx.fillStyle = 'rgba(242, 163, 181, 0.7)';
      ctx.beginPath();
      ctx.ellipse(-38, 16, 9, 5, 0, 0, Math.PI * 2);
      ctx.ellipse(38, 16, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Slanted Black Brow Wedges
      ctx.fillStyle = '#0E0B18';
      ctx.beginPath();
      ctx.moveTo(-45, -8); ctx.lineTo(-8, 4); ctx.lineTo(-10, 10); ctx.lineTo(-44, -2); ctx.closePath();
      ctx.moveTo(45, -8); ctx.lineTo(8, 4); ctx.lineTo(10, 10); ctx.lineTo(44, -2); ctx.closePath();
      ctx.fill();

      // Dark Purple Expressive Eyes
      if (!blink) {
        ctx.fillStyle = '#5B48A6';
        ctx.beginPath();
        ctx.ellipse(-24, 4, 10, 14, -0.05, 0, Math.PI * 2);
        ctx.ellipse(24, 4, 10, 14, 0.05, 0, Math.PI * 2);
        ctx.fill();

        // Lavender Inner Iris
        ctx.fillStyle = '#9C8AD6';
        ctx.beginPath();
        ctx.ellipse(-24, 5, 7, 10, 0, 0, Math.PI * 2);
        ctx.ellipse(24, 5, 7, 10, 0, 0, Math.PI * 2);
        ctx.fill();

        // Dark Pupil
        ctx.fillStyle = '#0E0B18';
        ctx.beginPath();
        ctx.ellipse(-24, 5, 3, 9, 0, 0, Math.PI * 2);
        ctx.ellipse(24, 5, 3, 9, 0, 0, Math.PI * 2);
        ctx.fill();

        // Catchlight sparkle
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-26, 1, 2.5, 0, Math.PI * 2);
        ctx.arc(22, 1, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Closed blink
        ctx.strokeStyle = '#0E0B18';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-34, 6); ctx.quadraticCurveTo(-24, 12, -14, 6);
        ctx.moveTo(14, 6); ctx.quadraticCurveTo(24, 12, 34, 6);
        ctx.stroke();
      }

      // Small Triangle Nose & Grumpy Mouth
      ctx.fillStyle = '#0E0B18';
      ctx.beginPath();
      ctx.moveTo(-2.5, 14); ctx.lineTo(2.5, 14); ctx.lineTo(0, 17); ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#0E0B18';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 26, 8, 1.1 * Math.PI, 1.9 * Math.PI);
      ctx.stroke();
      ctx.restore();

      // 8. Chubby Arms & Black "LORIK" Music Book Prop
      ctx.save();
      // Left Arm
      ctx.fillStyle = '#7A66BC';
      ctx.beginPath();
      ctx.roundRect(-46, -100, 16, 42, 8);
      ctx.fill();
      // Left Magenta Paw
      ctx.fillStyle = '#C93590';
      ctx.beginPath();
      ctx.arc(-38, -58, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F4F1FA';
      ctx.fillRect(-42, -52, 3, 4);
      ctx.fillRect(-38, -52, 3, 4);
      ctx.fillRect(-34, -52, 3, 4);

      // Right Arm holding "LORIK" Music Book
      ctx.fillStyle = '#7A66BC';
      ctx.beginPath();
      ctx.roundRect(28, -98, 16, 36, 8);
      ctx.fill();

      // Black Music Book
      ctx.save();
      ctx.translate(32, -66);
      ctx.rotate(0.15);
      ctx.fillStyle = '#13111A';
      ctx.strokeStyle = '#C93590';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-16, -14, 30, 24, 3);
      ctx.fill();
      ctx.stroke();

      // Book spine & gold title
      ctx.fillStyle = '#C93590';
      ctx.fillRect(-16, -14, 5, 24);
      ctx.fillStyle = '#F39A45';
      ctx.font = 'bold 7px sans-serif';
      ctx.fillText('LORIK', -7, 0);

      // Floating musical notes from book
      if (Math.sin(t * Math.PI * 3) > 0.4) {
        ctx.fillStyle = '#B04BFF';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('♪', 14, -18);
      }
      ctx.restore();

      // Right Magenta Paw
      ctx.fillStyle = '#C93590';
      ctx.beginPath();
      ctx.arc(36, -60, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    },
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 3. TUTTO — THE CANVAS & CREATION KAIJU (phoenix x dragon)
  // ─────────────────────────────────────────────────────────────────────────
  // Fully procedural: there is no canonical SVG yet, so this draws the whole rig
  // with canvas paths and needs no asset. svgPath names where artwork would go.
  tutto: {
    id: 'tutto',
    name: 'Tutto',
    title: 'The Canvas & Creation Kaiju',
    species: 'Kith Kaiju',
    domain: 'Canvas & Creation',
    primaryColor: '#C8213A',
    accentColor: '#A0145E',
    bellyColor: '#B3176A',
    glowColor: '#FF9F1C',
    prop: 'tablet',
    svgPath: '/kith-party/characters/tutto.svg',
    svgViewBox: '-40 -64 480 510',
    bones: [
      { id: 'tut_root', name: 'Root Pelvis', parentId: null, length: 0, baseAngle: 0, pivot: [0, 0, 0] },
      { id: 'tut_body', name: 'Torso, Turtleneck & Belly', parentId: 'tut_root', length: 50, baseAngle: -90, pivot: [0, -30, 0] },
      { id: 'tut_neck', name: 'Neck Pivot & Ribbed Collar', parentId: 'tut_body', length: 30, baseAngle: -90, pivot: [0, -112, 0] },
      { id: 'tut_head', name: 'Cat-Dome Head', parentId: 'tut_neck', length: 45, baseAngle: 0, pivot: [0, -175, 0] },
      { id: 'tut_frill', name: 'Phoenix Feather Frill Fan', parentId: 'tut_head', length: 50, baseAngle: 0, pivot: [0, -180, 0] },
      { id: 'tut_horns', name: 'Dragon Horns & Phoenix Crest', parentId: 'tut_head', length: 35, baseAngle: -90, pivot: [0, -238, 0] },
      { id: 'tut_plates', name: 'Stegosaur Back Plates', parentId: 'tut_body', length: 40, baseAngle: -90, pivot: [0, -118, 0] },
      { id: 'tut_wing_l', name: 'Left Phoenix-Dragon Wing', parentId: 'tut_body', length: 70, baseAngle: -150, pivot: [-34, -112, 0] },
      { id: 'tut_wing_r', name: 'Right Phoenix-Dragon Wing', parentId: 'tut_body', length: 70, baseAngle: -30, pivot: [34, -112, 0] },
      { id: 'tut_arm_l', name: 'Left Arm & Stylus', parentId: 'tut_body', length: 48, baseAngle: 75, pivot: [-40, -103, 0] },
      { id: 'tut_arm_r', name: 'Right Arm & Tablet', parentId: 'tut_body', length: 48, baseAngle: 75, pivot: [40, -103, 0] },
      { id: 'tut_leg_l', name: 'Left Leg & Claws', parentId: 'tut_root', length: 35, baseAngle: 90, pivot: [-24, -32, 0] },
      { id: 'tut_leg_r', name: 'Right Leg & Claws', parentId: 'tut_root', length: 35, baseAngle: 90, pivot: [24, -32, 0] },
      { id: 'tut_tail', name: 'Dragon Tail & Flame Plume', parentId: 'tut_root', length: 65, baseAngle: 155, pivot: [-22, -22, 0] },
    ],
    drawRoutine: (ctx, t, frame, scale = 1.0) => {
      ctx.save();
      ctx.scale(scale, scale);

      // Kith Character Space: Feet at (0, 0), Top of Crest at ~-280
      // "The Keynote Glide": a calmer presenter stride than Reello/Chora.
      const walk = t * Math.PI * 2 * 0.75;
      const bob = Math.abs(Math.sin(walk)) * 5;
      const lean = Math.sin(walk) * 1.5;
      const legStride = Math.sin(walk) * 12;
      const tailSway = Math.sin(walk - 0.5) * 14;
      const wingFlap = Math.sin(walk * 2) * 9;           // flutter on 2s
      const plateSpring = Math.sin(walk - 0.8) * 3;      // follow-through, lags the step
      const blink = Math.sin(t * 2.9 + 2) > 0.93;
      const glowPulse = 0.55 + 0.45 * Math.sin(t * Math.PI * 2);

      const CRIMSON = '#C8213A', CRIMSON_DK = '#8E1430', CRIMSON_LT = '#E0414F';
      const MAGENTA = '#A0145E', BELLY = '#B3176A', BELLY_RIDGE = '#7E0F4A';
      const EMBER = '#FFB23E', EMBER_HOT = '#FF9F1C', EMBER_LT = '#FFD27A';
      const HORN = '#5E0F3A', INK = '#0E0B12', KNIT = '#16141A', KNIT_LT = '#2A2630';

      const speckle = (pts: number[][], r = 2.2) => {
        ctx.fillStyle = 'rgba(70, 6, 22, 0.45)';
        ctx.beginPath();
        for (const [x, y] of pts) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
        ctx.fill();
      };

      ctx.translate(0, -bob);
      ctx.rotate((lean * Math.PI) / 180);

      // 1. Ground Drop Shadow
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 4 + bob * 0.4, 78, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Phoenix-Dragon Wings (behind everything): dragon finger struts, feather membranes
      const drawWing = (side: 1 | -1) => {
        ctx.save();
        ctx.translate(34 * side, -112);
        ctx.scale(side * 0.82, 0.82);
        ctx.rotate(((-12 - wingFlap) * Math.PI) / 180);
        // feather membrane panels between struts
        const struts = [[62, -58], [80, -18], [70, 22]];
        for (let i = 0; i < struts.length; i++) {
          const [ex, ey] = struts[i];
          const [px, py] = i === 0 ? [20, -70] : struts[i - 1];
          const g = ctx.createLinearGradient(0, 0, ex, ey);
          g.addColorStop(0, CRIMSON_DK);
          g.addColorStop(0.55, CRIMSON);
          g.addColorStop(1, EMBER);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(px, py);
          ctx.quadraticCurveTo((px + ex) / 2 + 10, (py + ey) / 2 + 4, ex, ey);
          ctx.closePath();
          ctx.fill();
          // feather tip scallop
          ctx.fillStyle = EMBER_LT;
          ctx.beginPath();
          ctx.ellipse(ex, ey, 7, 4, Math.atan2(ey, ex), 0, Math.PI * 2);
          ctx.fill();
        }
        // dragon bone struts
        ctx.strokeStyle = HORN;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.lineTo(20, -70);
        for (const [ex, ey] of struts) { ctx.moveTo(4, -10); ctx.lineTo(ex, ey); }
        ctx.stroke();
        // wing claw thumb
        ctx.fillStyle = '#F4F1F7';
        ctx.beginPath();
        ctx.moveTo(20, -70); ctx.lineTo(26, -80); ctx.lineTo(24, -68); ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawWing(-1);
      drawWing(1);

      // 3. Dragon Tail with Phoenix Flame Plume (trailing behind left)
      ctx.save();
      ctx.translate(-22, -22);
      ctx.rotate(((tailSway - 15) * Math.PI) / 180);
      ctx.fillStyle = CRIMSON;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-25, -2, -45, 12, -60, 26);
      ctx.bezierCurveTo(-45, 20, -25, 12, 0, 8);
      ctx.closePath();
      ctx.fill();
      // tail plates (mini stego plates)
      ctx.fillStyle = MAGENTA;
      ctx.beginPath();
      ctx.moveTo(-22, 1); ctx.lineTo(-28, -9); ctx.lineTo(-34, 3); ctx.closePath();
      ctx.moveTo(-40, 9); ctx.lineTo(-47, 0); ctx.lineTo(-50, 14); ctx.closePath();
      ctx.fill();
      // phoenix flame plume at the tip
      for (const [a, len, col] of [[-30, 26, CRIMSON_LT], [0, 30, EMBER_HOT], [30, 24, EMBER]] as [number, number, string][]) {
        ctx.save();
        ctx.translate(-60, 26);
        ctx.rotate(((200 + a + Math.sin(walk * 2 + a) * 6) * Math.PI) / 180);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, -5);
        ctx.quadraticCurveTo(len * 0.6, -9, len, 0);
        ctx.quadraticCurveTo(len * 0.6, 9, 0, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 4. Stegosaur Back Plates (rounded diamonds fanned behind the shoulders, ember-tipped)
      ctx.save();
      // Plates ride the shoulders on both sides of the head so they read in a front view.
      ctx.translate(0, -100);
      ctx.rotate((plateSpring * Math.PI) / 180);
      const plates: [number, number, number][] = [[-102, 30, 0.85], [-76, 40, 1], [-52, 46, 1.05], [52, 46, 1.05], [76, 40, 1], [102, 30, 0.85]];
      for (const [ang, h, k] of plates) {
        ctx.save();
        ctx.rotate((ang * Math.PI) / 180);
        ctx.translate(0, -36);
        const g = ctx.createLinearGradient(0, 0, 0, -h);
        g.addColorStop(0, MAGENTA);
        g.addColorStop(0.65, CRIMSON_LT);
        g.addColorStop(1, EMBER);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 6);
        ctx.quadraticCurveTo(-15 * k, -h * 0.45, 0, -h);
        ctx.quadraticCurveTo(15 * k, -h * 0.45, 0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = HORN;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(94, 15, 58, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, 2); ctx.lineTo(0, -h * 0.8);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 5. Phoenix Feather Frill Fan (radiating crown behind head)
      ctx.save();
      ctx.translate(0, -175);
      ctx.rotate(((Math.cos(walk * 1.5) * 2 + plateSpring * 0.5) * Math.PI) / 180);
      for (const ang of [-114, -70, -26, 26, 70, 114]) {
        ctx.save();
        ctx.rotate((ang * Math.PI) / 180);
        const isUpper = Math.abs(ang) < 80;
        const grad = ctx.createLinearGradient(0, 10, 0, -82);
        if (isUpper) {
          grad.addColorStop(0, CRIMSON_DK);
          grad.addColorStop(0.5, CRIMSON);
          grad.addColorStop(1, EMBER);
        } else {
          grad.addColorStop(0, '#5A0A35');
          grad.addColorStop(0.5, MAGENTA);
          grad.addColorStop(1, '#D23A86');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(-30, 10);
        ctx.lineTo(-4, -78);
        ctx.quadraticCurveTo(0, -86, 4, -78);
        ctx.lineTo(30, 10);
        ctx.closePath();
        ctx.fill();
        // feather barb facet
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.beginPath();
        ctx.moveTo(4, -78); ctx.lineTo(30, 10); ctx.lineTo(2, 10); ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 6. Chunky Pear-Shaped Body (crimson speckled)
      ctx.save();
      const bodyGrad = ctx.createLinearGradient(0, -120, 0, -20);
      bodyGrad.addColorStop(0, CRIMSON_DK);
      bodyGrad.addColorStop(0.6, CRIMSON);
      bodyGrad.addColorStop(1, '#B01C33');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, -68, 48, 54, 0, 0, Math.PI * 2);
      ctx.fill();
      speckle([[-36, -40], [-40, -58], [36, -44], [40, -60], [-30, -28], [30, -30]]);

      // 7. Segmented Magenta Belly Plate with Ember Flame "T" mark (shows below the cropped turtleneck)
      ctx.fillStyle = BELLY;
      ctx.beginPath();
      ctx.ellipse(0, -56, 28, 32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = BELLY_RIDGE;
      ctx.lineWidth = 2;
      for (let y = -66; y <= -32; y += 8) {
        const w = 20 - Math.abs(y + 52) * 0.35;
        ctx.beginPath();
        ctx.moveTo(-w, y);
        ctx.quadraticCurveTo(0, y + 2, w, y);
        ctx.stroke();
      }
      // flame "T" brushstroke
      ctx.fillStyle = EMBER;
      ctx.beginPath();
      ctx.moveTo(-11, -62); ctx.quadraticCurveTo(0, -66, 11, -63); ctx.lineTo(10, -59);
      ctx.quadraticCurveTo(0, -61, -10, -58); ctx.closePath();
      ctx.moveTo(-2.5, -60); ctx.lineTo(2.5, -60); ctx.quadraticCurveTo(4, -48, 0, -38);
      ctx.quadraticCurveTo(-4, -48, -2.5, -60); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = EMBER_LT;
      ctx.beginPath();
      ctx.ellipse(0, -44, 1.6, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // 8. Black Mock-Turtleneck (keynote-presenter style), cropped above the belly
      const knit = ctx.createLinearGradient(0, -122, 0, -72);
      knit.addColorStop(0, KNIT_LT);
      knit.addColorStop(1, KNIT);
      ctx.fillStyle = knit;
      ctx.beginPath();
      ctx.moveTo(-40, -98);
      ctx.quadraticCurveTo(-48, -86, -46, -74);
      ctx.quadraticCurveTo(0, -64, 46, -74);
      ctx.quadraticCurveTo(48, -86, 40, -98);
      ctx.quadraticCurveTo(26, -118, 0, -120);
      ctx.quadraticCurveTo(-26, -118, -40, -98);
      ctx.closePath();
      ctx.fill();
      // ribbed hem
      ctx.strokeStyle = '#3A3542';
      ctx.lineWidth = 1.2;
      for (let x = -40; x <= 40; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, -76 + Math.abs(x) * 0.05);
        ctx.lineTo(x, -71 + Math.abs(x) * 0.05);
        ctx.stroke();
      }
      // ribbed mock collar
      ctx.fillStyle = KNIT;
      ctx.beginPath();
      ctx.roundRect(-24, -128, 48, 14, 6);
      ctx.fill();
      ctx.strokeStyle = '#34303C';
      for (let x = -20; x <= 20; x += 5) {
        ctx.beginPath();
        ctx.moveTo(x, -126); ctx.lineTo(x, -116);
        ctx.stroke();
      }
      ctx.restore();

      // 9. Chubby Legs & Paws with White Claws
      ctx.save();
      for (const [x, stride] of [[-36, legStride], [12, -legStride]] as [number, number][]) {
        ctx.fillStyle = '#B01C33';
        ctx.beginPath();
        ctx.roundRect(x + stride * 0.5, -34, 24, 34, 10);
        ctx.fill();
        ctx.fillStyle = '#F4F1F7';
        ctx.beginPath();
        for (const dx of [4, 12, 20]) { ctx.moveTo(x + dx + 4 + stride * 0.5, 0); ctx.arc(x + dx + stride * 0.5, 0, 4, 0, Math.PI * 2); }
        ctx.fill();
      }
      ctx.restore();

      // 10. Cat-Dome Head, Face Mask, Eyes, Dragon Horns & Phoenix Crest
      ctx.save();
      ctx.translate(0, -175);
      ctx.rotate((Math.sin(walk) * 1.5 * Math.PI) / 180);

      // Swept-back dragon horns
      ctx.fillStyle = HORN;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(44 * side, -30);
        ctx.bezierCurveTo(60 * side, -52, 66 * side, -76, 58 * side, -98);
        ctx.bezierCurveTo(46 * side, -80, 30 * side, -60, 16 * side, -40);
        ctx.closePath();
        ctx.fill();
        // horn ridges
        ctx.strokeStyle = 'rgba(255, 210, 122, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(40 * side, -46); ctx.lineTo(50 * side, -50);
        ctx.moveTo(46 * side, -62); ctx.lineTo(56 * side, -66);
        ctx.stroke();
      }

      // Three-plume phoenix crest (glows softly)
      ctx.save();
      ctx.shadowColor = EMBER_HOT;
      ctx.shadowBlur = 10 * glowPulse;
      for (const [a, len, col] of [[-18, 40, CRIMSON_LT], [0, 54, EMBER_HOT], [18, 40, CRIMSON_LT]] as [number, number, string][]) {
        ctx.save();
        ctx.translate(0, -52);
        ctx.rotate(((a + Math.sin(walk * 2 + a) * 3) * Math.PI) / 180);
        const g = ctx.createLinearGradient(0, 0, 0, -len);
        g.addColorStop(0, MAGENTA);
        g.addColorStop(0.5, col);
        g.addColorStop(1, EMBER_LT);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-7, 0);
        ctx.quadraticCurveTo(-9, -len * 0.6, 0, -len);
        ctx.quadraticCurveTo(9, -len * 0.6, 7, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // Head Hood (crimson dome)
      const hoodGrad = ctx.createLinearGradient(0, -70, 0, 20);
      hoodGrad.addColorStop(0, '#6E0F27');
      hoodGrad.addColorStop(0.5, CRIMSON);
      hoodGrad.addColorStop(1, CRIMSON_DK);
      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.ellipse(0, -10, 64, 56, 0, 0, Math.PI * 2);
      ctx.fill();
      speckle([[-40, -34], [40, -34], [-52, -14], [52, -14], [-20, -52], [20, -52]], 2.4);

      // Forehead scales
      ctx.fillStyle = '#6E0F27';
      for (const [sx, sy] of [[-14, -42], [14, -42], [-28, -32], [28, -32]]) {
        ctx.beginPath();
        ctx.ellipse(sx, sy, 4, 7, (sx > 0 ? 25 : -25) * Math.PI / 180, 0, Math.PI * 2);
        ctx.fill();
      }

      // White Face Mask Opening
      ctx.fillStyle = '#FDFDFF';
      ctx.beginPath();
      ctx.ellipse(0, 4, 54, 42, 0, 0, Math.PI * 2);
      ctx.fill();

      // Forehead V-point
      ctx.fillStyle = '#6E0F27';
      ctx.beginPath();
      ctx.moveTo(-14, -28); ctx.lineTo(14, -28); ctx.lineTo(0, -10); ctx.closePath();
      ctx.fill();

      // Tutto's deep magenta bandit eye patches
      ctx.fillStyle = MAGENTA;
      ctx.beginPath();
      ctx.ellipse(-26, 2, 22, 17, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(26, 2, 22, 17, 0.15, 0, Math.PI * 2);
      ctx.fill();

      // Cheek blush (warm coral)
      ctx.fillStyle = 'rgba(255, 140, 120, 0.65)';
      ctx.beginPath();
      ctx.ellipse(-38, 16, 9, 5, 0, 0, Math.PI * 2);
      ctx.ellipse(38, 16, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Slanted black brow wedges (a touch softer: confident, not grumpy)
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(-44, -6); ctx.lineTo(-9, 2); ctx.lineTo(-11, 8); ctx.lineTo(-43, 0); ctx.closePath();
      ctx.moveTo(44, -6); ctx.lineTo(9, 2); ctx.lineTo(11, 8); ctx.lineTo(43, 0); ctx.closePath();
      ctx.fill();

      // Ember-gold slit-pupil eyes
      if (!blink) {
        ctx.fillStyle = '#C7550F';
        ctx.beginPath();
        ctx.ellipse(-24, 5, 10, 13, -0.05, 0, Math.PI * 2);
        ctx.ellipse(24, 5, 10, 13, 0.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = EMBER;
        ctx.beginPath();
        ctx.ellipse(-24, 6, 7, 9.5, 0, 0, Math.PI * 2);
        ctx.ellipse(24, 6, 7, 9.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.ellipse(-24, 6, 2.6, 8.5, 0, 0, Math.PI * 2);
        ctx.ellipse(24, 6, 2.6, 8.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-26, 2, 2.5, 0, Math.PI * 2);
        ctx.arc(22, 2, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-34, 6); ctx.quadraticCurveTo(-24, 12, -14, 6);
        ctx.moveTo(14, 6); ctx.quadraticCurveTo(24, 12, 34, 6);
        ctx.stroke();
      }

      // Small triangle nose & confident half-smile
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(-2.5, 14); ctx.lineTo(2.5, 14); ctx.lineTo(0, 17); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-8, 23);
      ctx.quadraticCurveTo(0, 30, 10, 21);
      ctx.stroke();
      ctx.restore();

      // 11. Arms in turtleneck sleeves: stylus (left) and drawing tablet (right, held up)
      ctx.save();
      const present = Math.sin(walk) * 1.5;            // tablet sways gently with the stride
      // Left sleeve + crimson paw + stylus
      ctx.fillStyle = KNIT;
      ctx.beginPath();
      ctx.roundRect(-46, -104, 16, 40, 8);
      ctx.fill();
      ctx.fillStyle = CRIMSON;
      ctx.beginPath();
      ctx.arc(-38, -62, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(-36, -64);
      ctx.rotate((-35 * Math.PI) / 180);
      ctx.fillStyle = '#E9E6EE';
      ctx.fillRect(-2, -26, 4, 28);
      ctx.fillStyle = EMBER_HOT;
      ctx.beginPath();
      ctx.moveTo(-2, -26); ctx.lineTo(2, -26); ctx.lineTo(0, -32); ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#F4F1FA';
      ctx.fillRect(-42, -56, 3, 4);
      ctx.fillRect(-38, -56, 3, 4);
      ctx.fillRect(-34, -56, 3, 4);

      // Right sleeve raised, holding the tablet at chest height
      ctx.fillStyle = KNIT;
      ctx.beginPath();
      ctx.roundRect(28, -104, 16, 34, 8);
      ctx.fill();

      ctx.save();
      ctx.translate(30, -98);
      ctx.rotate(((-8 + present) * Math.PI) / 180);
      // tablet body
      ctx.fillStyle = '#121016';
      ctx.strokeStyle = '#3A3542';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-24, -30, 46, 34, 5);
      ctx.fill();
      ctx.stroke();
      // glowing canvas screen with a brushstroke being drawn
      const scr = ctx.createLinearGradient(-20, -26, 18, 0);
      scr.addColorStop(0, '#FFF6EC');
      scr.addColorStop(1, '#FFE2C2');
      ctx.fillStyle = scr;
      ctx.beginPath();
      ctx.roundRect(-20, -26, 38, 26, 3);
      ctx.fill();
      const progress = (Math.sin(t * Math.PI) * 0.5 + 0.5);
      ctx.strokeStyle = CRIMSON;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, -8);
      ctx.bezierCurveTo(-8, -22, 0, -2, 6 * progress + 4 * (1 - progress), -18 * progress - 8 * (1 - progress));
      ctx.stroke();
      ctx.fillStyle = MAGENTA;
      ctx.beginPath();
      ctx.arc(10, -8, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // screen glow
      ctx.fillStyle = `rgba(255, 178, 62, ${0.12 + 0.12 * glowPulse})`;
      ctx.beginPath();
      ctx.roundRect(-26, -32, 50, 38, 7);
      ctx.fill();
      ctx.restore();

      // Right crimson paw gripping the tablet edge
      ctx.fillStyle = CRIMSON;
      ctx.beginPath();
      ctx.arc(36, -70, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    },
  },
};
