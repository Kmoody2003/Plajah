import {
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Ray,
  SRGBColorSpace,
  Vector3,
} from 'three/webgpu';
import {
  PLAJAH_XR_THEME,
  type UiRect,
  type XrUiConfirmState,
  type XrUiHitTarget,
  type XrUiToastState,
  type XrUiWidget,
} from './types';

export interface XrUiPanelOptions {
  id: string;
  title?: string;
  subtitle?: string;
  /** Physical width in metres (e.g. 1.35 m at 1.55 m distance). */
  widthMetres: number;
  /** Physical height in metres. */
  heightMetres: number;
  /** Canvas pixel width (default 1024). */
  pixelWidth?: number;
  /** Canvas pixel height (default 768). */
  pixelHeight?: number;
  /** Optional gentle cylindrical curve radius in metres (0 = flat). */
  curveRadiusMetres?: number;
  /** Keep text/buttons crisp at distance with lazy turn-follow after 2 s. */
  lazyFollow?: boolean;
  /** Distance (m) used by lazy follow when easing round to the player. */
  followDistanceM?: number;
  /** Vertical offset below eye level (m) used by lazy follow (default -0.08 m). */
  followVerticalOffsetM?: number;
}

export interface PanelRayHit {
  u: number;
  v: number;
  distanceM: number;
  worldPoint: Vector3;
}

export interface PanelTouchResult {
  touching: boolean;
  hovering: boolean;
  u: number;
  v: number;
  signedDepthM: number;
}

/**
 * Pure canvas-pixel hit test against laid-out interactive targets.
 * Exported so unit tests verify panel hit testing without a WebGL/WebGPU context.
 */
export function hitTestTargets(
  targets: readonly XrUiHitTarget[],
  px: number,
  py: number,
): XrUiHitTarget | null {
  // Reverse scan so modal / later-drawn targets win
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    if (!t.interactive) continue;
    const r = t.rect;
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
      return t;
    }
  }
  return null;
}

/**
 * Pure ray-to-panel intersection in panel-local coordinates (supports both flat and curved panels).
 * Panel faces +Z in its local frame, spanning x in [-w/2, +w/2], y in [-h/2, +h/2].
 */
export function intersectLocalRayWithPanel(
  localOrigin: { x: number; y: number; z: number },
  localDir: { x: number; y: number; z: number },
  widthM: number,
  heightM: number,
  curveRadiusM = 0,
): { u: number; v: number; t: number; localHit: { x: number; y: number; z: number } } | null {
  if (curveRadiusM > widthM * 0.52) {
    // Cylinder centered at (0, 0, +curveRadiusM), inner concave surface at distance R facing +Z (toward viewer)
    const cx = 0;
    const cz = curveRadiusM;
    const ox = localOrigin.x - cx;
    const oz = localOrigin.z - cz;
    const dx = localDir.x;
    const dz = localDir.z;
    const a = dx * dx + dz * dz;
    if (a < 1e-8) return null;
    const b = 2 * (ox * dx + oz * dz);
    const c = ox * ox + oz * oz - curveRadiusM * curveRadiusM;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sqrtD = Math.sqrt(disc);
    const t1 = (-b - sqrtD) / (2 * a);
    const t2 = (-b + sqrtD) / (2 * a);
    // Pick nearest positive root that lands on the back arc (z <= cz)
    const halfArc = widthM / (2 * curveRadiusM);
    for (const t of [t1, t2]) {
      if (t <= 0.01 || t > 8.0) continue;
      const hx = localOrigin.x + localDir.x * t;
      const hy = localOrigin.y + localDir.y * t;
      const hz = localOrigin.z + localDir.z * t;
      const relZ = hz - cz;
      if (relZ >= 0) continue;
      const angle = Math.atan2(hx, -relZ); // 0 at center, + right, - left
      if (Math.abs(angle) > halfArc) continue;
      if (Math.abs(hy) > heightM * 0.5) continue;
      const u = (angle + halfArc) / (2 * halfArc);
      const v = 0.5 - hy / heightM;
      return { u, v, t, localHit: { x: hx, y: hy, z: hz } };
    }
    return null;
  }

  // Flat plane at local z = 0
  if (Math.abs(localDir.z) < 1e-6) return null;
  const t = -localOrigin.z / localDir.z;
  if (t <= 0.01 || t > 8.0) return null;
  const hx = localOrigin.x + localDir.x * t;
  const hy = localOrigin.y + localDir.y * t;
  if (Math.abs(hx) > widthM * 0.5 || Math.abs(hy) > heightM * 0.5) return null;
  const u = hx / widthM + 0.5;
  const v = 0.5 - hy / heightM;
  return { u, v, t, localHit: { x: hx, y: hy, z: 0 } };
}

/**
 * Pure fingertip touch-poke test in panel-local coordinates.
 */
export function evaluateLocalTouchOnPanel(
  localTip: { x: number; y: number; z: number },
  widthM: number,
  heightM: number,
  curveRadiusM = 0,
): PanelTouchResult {
  let surfaceZ = 0;
  let u = 0.5;
  if (curveRadiusM > widthM * 0.52) {
    const halfArc = widthM / (2 * curveRadiusM);
    const angle = Math.atan2(localTip.x, Math.max(0.05, curveRadiusM - localTip.z));
    if (Math.abs(angle) > halfArc + 0.03) {
      return { touching: false, hovering: false, u: -1, v: -1, signedDepthM: 99 };
    }
    u = (angle + halfArc) / (2 * halfArc);
    surfaceZ = curveRadiusM - Math.cos(angle) * curveRadiusM;
  } else {
    if (Math.abs(localTip.x) > widthM * 0.5 + 0.02) {
      return { touching: false, hovering: false, u: -1, v: -1, signedDepthM: 99 };
    }
    u = localTip.x / widthM + 0.5;
  }

  if (Math.abs(localTip.y) > heightM * 0.5 + 0.02) {
    return { touching: false, hovering: false, u: -1, v: -1, signedDepthM: 99 };
  }
  const v = 0.5 - localTip.y / heightM;
  const depth = localTip.z - surfaceZ; // + in front of panel, 0 on surface, - pushed through

  const inBounds = u >= 0 && u <= 1 && v >= 0 && v <= 1;
  return {
    touching: inBounds && depth <= 0.018 && depth >= -0.065,
    hovering: inBounds && depth <= 0.095 && depth >= -0.065,
    u: Math.max(0, Math.min(1, u)),
    v: Math.max(0, Math.min(1, v)),
    signedDepthM: depth,
  };
}

function createCurvedPanelGeometry(
  widthM: number,
  heightM: number,
  curveRadiusM: number,
  segments = 24,
): PlaneGeometry | CylinderGeometry {
  if (curveRadiusM <= widthM * 0.52) {
    return new PlaneGeometry(widthM, heightM);
  }
  const thetaLength = widthM / curveRadiusM;
  const thetaStart = Math.PI - thetaLength * 0.5;
  const geo = new CylinderGeometry(
    curveRadiusM,
    curveRadiusM,
    heightM,
    segments,
    1,
    true,
    thetaStart,
    thetaLength,
  );
  // Move cylinder center from (0,0,0) to (0,0,+R) so the inner panel center sits at (0,0,0) facing +Z
  geo.translate(0, 0, curveRadiusM);
  // Flip U so text reads left-to-right from the inside of the cylinder
  const uvAttr = geo.getAttribute('uv');
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setX(i, 1 - uvAttr.getX(i));
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export interface XrUiPanel {
  readonly id: string;
  readonly mesh: Mesh;
  readonly widthMetres: number;
  readonly heightMetres: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly curveRadiusMetres: number;
  readonly lazyFollow: boolean;
  readonly followDistanceM: number;
  readonly followVerticalOffsetM: number;
  /** Set visible widgets and mark dirty. */
  setWidgets: (widgets: XrUiWidget[]) => void;
  setHeader: (title: string, subtitle?: string) => void;
  showToast: (message: string, tone?: 'info' | 'success' | 'warning', durationMs?: number) => void;
  showConfirm: (confirm: XrUiConfirmState | null) => void;
  getInteractiveTargets: () => readonly XrUiHitTarget[];
  /** Raycast from world space onto the panel surface. */
  raycastWorld: (origin: Vector3, dir: Vector3) => PanelRayHit | null;
  /** Test fingertip world point against the panel surface. */
  touchWorld: (tipWorld: Vector3) => PanelTouchResult;
  /** Look up hit target for normalized panel UV [0..1]. */
  hitTestUv: (u: number, v: number) => XrUiHitTarget | null;
  /** Visual feedback state controlled by XrUiManager. */
  setInteractionState: (state: {
    hoveredKey: string | null;
    pressedKey: string | null;
    focusedKey: string | null;
    cursorUv: { u: number; v: number } | null;
  }) => void;
  /** Redraws canvas texture ONLY if dirty or toast expired. */
  flush: (nowMs: number) => boolean;
  /** Update lazy follow when player turns away > 2 s. */
  updateLazyFollow: (
    dtSec: number,
    headWorldPos: Vector3,
    headWorldForward: Vector3,
  ) => void;
  dispose: () => void;
}

const _invMat = new Matrix4();
const _localRay = new Ray();
const _localTip = new Vector3();
const _panelPos = new Vector3();
const _toPanel = new Vector3();
const _targetPos = new Vector3();

export function createXrUiPanel(options: XrUiPanelOptions): XrUiPanel {
  const pixelWidth = options.pixelWidth ?? 1024;
  const pixelHeight = options.pixelHeight ?? 768;
  const curveRadiusMetres = options.curveRadiusMetres ?? 0;
  const lazyFollow = options.lazyFollow ?? false;
  const followDistanceM = options.followDistanceM ?? 1.55;
  const followVerticalOffsetM = options.followVerticalOffsetM ?? -0.06;

  let title = options.title ?? '';
  let subtitle = options.subtitle ?? '';
  let widgets: XrUiWidget[] = [];
  let targets: XrUiHitTarget[] = [];
  let toast: XrUiToastState | null = null;
  let confirmModal: XrUiConfirmState | null = null;
  let hoveredKey: string | null = null;
  let pressedKey: string | null = null;
  let focusedKey: string | null = null;
  let cursorUv: { u: number; v: number } | null = null;
  let dirty = true;

  // Lazy follow state (docs/PLAJAH_XR.md Section 4: never stick to face; ease round after >2s turned away)
  let turnedAwaySec = 0;
  let easingToUser = false;
  const easeTarget = new Vector3();

  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let texture: CanvasTexture | null = null;

  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    ctx = canvas.getContext('2d');
    texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
  }

  const geo = createCurvedPanelGeometry(
    options.widthMetres,
    options.heightMetres,
    curveRadiusMetres,
  );
  const mat = new MeshBasicNodeMaterial({
    map: texture ?? undefined,
    transparent: true,
    side: DoubleSide,
    toneMapped: false,
  });
  // Panel texture is already sRGB; bypass inline output transform to preserve exact colors & contrast.
  mat.userData.bypassOutputTransform = true;

  const mesh = new Mesh(geo, mat);
  mesh.name = `XrUiPanel_${options.id}`;

  const targetKey = (t: XrUiHitTarget) =>
    t.subId ? `${t.widgetId}:${t.subId}` : t.widgetId;

  const layoutWidgets = (): XrUiHitTarget[] => {
    const out: XrUiHitTarget[] = [];
    const padX = Math.round(pixelWidth * 0.045);
    const usableW = pixelWidth - padX * 2;
    const gap = Math.max(14, Math.round(pixelHeight * 0.02));
    let y = title ? Math.round(pixelHeight * 0.145) : Math.round(pixelHeight * 0.055);

    for (let i = 0; i < widgets.length; i++) {
      const w = widgets[i];
      if (w.rect) {
        out.push({
          widgetId: w.id,
          kind: w.kind,
          rect: w.rect,
          interactive: !w.disabled && w.kind !== 'label' && w.kind !== 'divider',
          widget: w,
        });
        continue;
      }

      if (w.kind === 'button' && w.rowGroup) {
        // Collect consecutive buttons sharing the same rowGroup
        const groupBtns: typeof w[] = [w];
        while (
          i + 1 < widgets.length &&
          widgets[i + 1].kind === 'button' &&
          (widgets[i + 1] as typeof w).rowGroup === w.rowGroup
        ) {
          i += 1;
          groupBtns.push(widgets[i] as typeof w);
        }
        const btnH = Math.max(70, Math.round(pixelHeight * 0.105));
        const colW = (usableW - gap * (groupBtns.length - 1)) / groupBtns.length;
        for (let c = 0; c < groupBtns.length; c++) {
          const btn = groupBtns[c];
          out.push({
            widgetId: btn.id,
            kind: 'button',
            rect: {
              x: Math.round(padX + c * (colW + gap)),
              y,
              w: Math.round(colW),
              h: btnH,
            },
            interactive: !btn.disabled,
            widget: btn,
          });
        }
        y += btnH + gap;
        continue;
      }

      switch (w.kind) {
        case 'label': {
          const h =
            w.size === 'title'
              ? 64
              : w.size === 'heading'
                ? 48
                : w.subtext
                  ? 56
                  : 36;
          out.push({
            widgetId: w.id,
            kind: 'label',
            rect: { x: padX, y, w: usableW, h },
            interactive: false,
            widget: w,
          });
          y += h + Math.round(gap * 0.6);
          break;
        }
        case 'divider': {
          out.push({
            widgetId: w.id,
            kind: 'divider',
            rect: { x: padX, y: y + 4, w: usableW, h: 2 },
            interactive: false,
            widget: w,
          });
          y += 14;
          break;
        }
        case 'tabs': {
          const tabH = Math.max(58, Math.round(pixelHeight * 0.082));
          const count = Math.max(1, w.tabs.length);
          const tabW = (usableW - gap * (count - 1)) / count;
          for (let ti = 0; ti < w.tabs.length; ti++) {
            out.push({
              widgetId: w.id,
              subId: w.tabs[ti].id,
              kind: 'tabs',
              rect: {
                x: Math.round(padX + ti * (tabW + gap)),
                y,
                w: Math.round(tabW),
                h: tabH,
              },
              interactive: !w.disabled,
              widget: w,
            });
          }
          y += tabH + gap;
          break;
        }
        case 'button': {
          const h = Math.max(72, Math.round(pixelHeight * 0.105));
          out.push({
            widgetId: w.id,
            kind: 'button',
            rect: { x: padX, y, w: usableW, h },
            interactive: !w.disabled,
            widget: w,
          });
          y += h + gap;
          break;
        }
        case 'toggle': {
          const h = Math.max(66, Math.round(pixelHeight * 0.092));
          out.push({
            widgetId: w.id,
            kind: 'toggle',
            rect: { x: padX, y, w: usableW, h },
            interactive: !w.disabled,
            widget: w,
          });
          y += h + gap;
          break;
        }
        case 'slider': {
          const h = Math.max(78, Math.round(pixelHeight * 0.108));
          out.push({
            widgetId: w.id,
            kind: 'slider',
            rect: { x: padX, y, w: usableW, h },
            interactive: !w.disabled,
            widget: w,
          });
          y += h + gap;
          break;
        }
        case 'card': {
          const h = Math.max(118, Math.round(pixelHeight * 0.165));
          out.push({
            widgetId: w.id,
            kind: 'card',
            rect: { x: padX, y, w: usableW, h },
            interactive: !w.disabled && Boolean(w.onPress),
            widget: w,
          });
          y += h + gap;
          break;
        }
        case 'list': {
          const maxVis = w.maxVisible ?? 4;
          const offset = w.scrollOffset ?? 0;
          const rowH = Math.max(58, Math.round(pixelHeight * 0.08));
          const slice = w.items.slice(offset, offset + maxVis);
          for (let ri = 0; ri < slice.length; ri++) {
            out.push({
              widgetId: w.id,
              subId: slice[ri].id,
              kind: 'list',
              rect: {
                x: padX,
                y: y + ri * (rowH + 10),
                w: usableW,
                h: rowH,
              },
              interactive: !w.disabled,
              widget: w,
            });
          }
          y += slice.length * (rowH + 10) + gap;
          break;
        }
      }
    }

    // Modal confirmation dialog overrides interaction cleanly when active
    if (confirmModal) {
      const boxW = Math.round(pixelWidth * 0.72);
      const boxH = Math.round(pixelHeight * 0.42);
      const bx = Math.round((pixelWidth - boxW) * 0.5);
      const by = Math.round((pixelHeight - boxH) * 0.5);
      const btnH = 74;
      const btnW = Math.round((boxW - 72) * 0.5);
      const btnY = by + boxH - btnH - 28;
      // Disable background targets while confirm modal is open
      for (const t of out) t.interactive = false;
      out.push({
        widgetId: '__confirm_cancel',
        kind: 'button',
        rect: { x: bx + 24, y: btnY, w: btnW, h: btnH },
        interactive: true,
        widget: {
          id: '__confirm_cancel',
          kind: 'button',
          label: confirmModal.cancelLabel,
          variant: 'secondary',
          onPress: () => {
            const cb = confirmModal?.onCancel;
            confirmModal = null;
            dirty = true;
            cb?.();
          },
        },
      });
      out.push({
        widgetId: '__confirm_ok',
        kind: 'button',
        rect: { x: bx + 48 + btnW, y: btnY, w: btnW, h: btnH },
        interactive: true,
        widget: {
          id: '__confirm_ok',
          kind: 'button',
          label: confirmModal.confirmLabel,
          variant: 'action',
          onPress: () => {
            const cb = confirmModal?.onConfirm;
            confirmModal = null;
            dirty = true;
            cb?.();
          },
        },
      });
    }

    return out;
  };

  const redraw = (nowMs: number) => {
    targets = layoutWidgets();
    if (!ctx || !texture) return;

    const W = pixelWidth;
    const H = pixelHeight;
    ctx.clearRect(0, 0, W, H);

    // Rounded panel backdrop with high-contrast Plajah dark glass surface
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, PLAJAH_XR_THEME.panelBgTop);
    bgGrad.addColorStop(1, PLAJAH_XR_THEME.panelBgBottom);
    roundRect(ctx, 8, 8, W - 16, H - 16, 36);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Subtle Plajah brand gradient border
    const borderGrad = ctx.createLinearGradient(0, 0, W, H);
    borderGrad.addColorStop(0, PLAJAH_XR_THEME.purple);
    borderGrad.addColorStop(0.5, PLAJAH_XR_THEME.magenta);
    borderGrad.addColorStop(1, PLAJAH_XR_THEME.cyan);
    ctx.lineWidth = 4;
    ctx.strokeStyle = borderGrad;
    ctx.stroke();

    // Header
    if (title) {
      const padX = Math.round(W * 0.045);
      ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
      ctx.font = `800 ${Math.round(H * 0.048)}px ${PLAJAH_XR_THEME.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(title, padX, Math.round(H * 0.042));

      if (subtitle) {
        ctx.fillStyle = PLAJAH_XR_THEME.textSecondary;
        ctx.font = `500 ${Math.round(H * 0.028)}px ${PLAJAH_XR_THEME.fontFamily}`;
        ctx.fillText(subtitle, padX, Math.round(H * 0.098));
      }

      // Thin brand accent bar under header
      const barY = Math.round(H * 0.132);
      const barGrad = ctx.createLinearGradient(padX, 0, W - padX, 0);
      barGrad.addColorStop(0, PLAJAH_XR_THEME.orange);
      barGrad.addColorStop(0.5, PLAJAH_XR_THEME.magenta);
      barGrad.addColorStop(1, 'rgba(0,218,243,0.15)');
      ctx.fillStyle = barGrad;
      ctx.fillRect(padX, barY, W - padX * 2, 3);
    }

    // Draw every widget
    for (const t of targets) {
      if (t.widgetId.startsWith('__confirm_')) continue;
      const r: UiRect = t.rect;
      const key = targetKey(t);
      const isHovered = hoveredKey === key;
      const isPressed = pressedKey === key;
      const isFocused = focusedKey === key;
      const w = t.widget;

      switch (w.kind) {
        case 'label': {
          const fs =
            w.size === 'title'
              ? 40
              : w.size === 'heading'
                ? 30
                : w.size === 'caption'
                  ? 22
                  : 26;
          ctx.font = `${w.size === 'title' || w.size === 'heading' ? '700' : '500'} ${fs}px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.fillStyle =
            w.accent === 'cyan'
              ? PLAJAH_XR_THEME.cyan
              : w.accent === 'orange'
                ? PLAJAH_XR_THEME.orange
                : w.accent === 'success'
                  ? PLAJAH_XR_THEME.success
                  : w.accent === 'secondary'
                    ? PLAJAH_XR_THEME.textSecondary
                    : PLAJAH_XR_THEME.textPrimary;
          ctx.textAlign = w.align ?? 'left';
          ctx.textBaseline = 'top';
          const tx =
            w.align === 'center'
              ? r.x + r.w * 0.5
              : w.align === 'right'
                ? r.x + r.w
                : r.x;
          ctx.fillText(w.text, tx, r.y);
          if (w.subtext) {
            ctx.font = `500 22px ${PLAJAH_XR_THEME.fontFamily}`;
            ctx.fillStyle = PLAJAH_XR_THEME.textSecondary;
            ctx.fillText(w.subtext, tx, r.y + fs + 4);
          }
          break;
        }
        case 'divider': {
          ctx.fillStyle = 'rgba(208, 188, 255, 0.22)';
          ctx.fillRect(r.x, r.y, r.w, 2);
          break;
        }
        case 'tabs': {
          const tab = w.tabs.find((x) => x.id === t.subId);
          if (!tab) break;
          const active = w.activeId === tab.id;
          roundRect(ctx, r.x, r.y, r.w, r.h, 24);
          if (active) {
            const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
            g.addColorStop(0, PLAJAH_XR_THEME.purple);
            g.addColorStop(1, PLAJAH_XR_THEME.magenta);
            ctx.fillStyle = g;
          } else {
            ctx.fillStyle = isPressed
              ? PLAJAH_XR_THEME.cardActiveBg
              : isHovered
                ? PLAJAH_XR_THEME.cardHoverBg
                : PLAJAH_XR_THEME.cardBg;
          }
          ctx.fill();
          ctx.lineWidth = isFocused || isHovered ? 3 : 1.5;
          ctx.strokeStyle = isFocused
            ? PLAJAH_XR_THEME.borderFocus
            : active
              ? '#ffffff'
              : PLAJAH_XR_THEME.border;
          ctx.stroke();

          ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
          ctx.font = `700 26px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tab.label, r.x + r.w * 0.5, r.y + r.h * 0.5);
          break;
        }
        case 'button': {
          roundRect(ctx, r.x, r.y, r.w, r.h, r.h * 0.45);
          if (w.variant === 'action') {
            const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y);
            g.addColorStop(0, isPressed ? '#b00046' : PLAJAH_XR_THEME.magenta);
            g.addColorStop(1, isPressed ? '#cc6f00' : PLAJAH_XR_THEME.orange);
            ctx.fillStyle = g;
          } else if (w.variant === 'primary') {
            const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y);
            g.addColorStop(0, PLAJAH_XR_THEME.purple);
            g.addColorStop(1, PLAJAH_XR_THEME.magenta);
            ctx.fillStyle = g;
          } else if (w.variant === 'danger') {
            ctx.fillStyle = isPressed ? '#991b1b' : '#b91c1c';
          } else {
            ctx.fillStyle = isPressed
              ? PLAJAH_XR_THEME.cardActiveBg
              : isHovered
                ? PLAJAH_XR_THEME.cardHoverBg
                : PLAJAH_XR_THEME.cardBg;
          }
          ctx.fill();

          ctx.lineWidth = isFocused || isPressed ? 4 : isHovered ? 3 : 1.8;
          ctx.strokeStyle = isPressed
            ? PLAJAH_XR_THEME.orange
            : isFocused
              ? PLAJAH_XR_THEME.cyan
              : isHovered
                ? PLAJAH_XR_THEME.lilac
                : PLAJAH_XR_THEME.border;
          ctx.stroke();

          ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
          ctx.font = `700 28px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const textY = w.subtitle ? r.y + r.h * 0.38 : r.y + r.h * 0.5;
          ctx.fillText(w.label, r.x + r.w * 0.5, textY);

          if (w.subtitle) {
            ctx.fillStyle = 'rgba(247, 245, 255, 0.82)';
            ctx.font = `500 20px ${PLAJAH_XR_THEME.fontFamily}`;
            ctx.fillText(w.subtitle, r.x + r.w * 0.5, r.y + r.h * 0.72);
          }
          if (w.badge) {
            ctx.fillStyle = PLAJAH_XR_THEME.cyan;
            ctx.font = `700 20px ${PLAJAH_XR_THEME.fontFamily}`;
            ctx.textAlign = 'right';
            ctx.fillText(w.badge, r.x + r.w - 26, r.y + r.h * 0.5);
          }
          break;
        }
        case 'toggle': {
          roundRect(ctx, r.x, r.y, r.w, r.h, 20);
          ctx.fillStyle = isHovered
            ? PLAJAH_XR_THEME.cardHoverBg
            : PLAJAH_XR_THEME.cardBg;
          ctx.fill();
          ctx.lineWidth = isFocused ? 4 : isHovered ? 2.5 : 1.5;
          ctx.strokeStyle = isFocused
            ? PLAJAH_XR_THEME.cyan
            : isHovered
              ? PLAJAH_XR_THEME.lilac
              : PLAJAH_XR_THEME.border;
          ctx.stroke();

          ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
          ctx.font = `700 26px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(w.label, r.x + 26, w.subtitle ? r.y + r.h * 0.36 : r.y + r.h * 0.5);
          if (w.subtitle) {
            ctx.fillStyle = PLAJAH_XR_THEME.textSecondary;
            ctx.font = `500 20px ${PLAJAH_XR_THEME.fontFamily}`;
            ctx.fillText(w.subtitle, r.x + 26, r.y + r.h * 0.72);
          }

          // Pill switch
          const swW = 84;
          const swH = 42;
          const swX = r.x + r.w - swW - 24;
          const swY = r.y + (r.h - swH) * 0.5;
          roundRect(ctx, swX, swY, swW, swH, swH * 0.5);
          ctx.fillStyle = w.value ? PLAJAH_XR_THEME.success : '#383252';
          ctx.fill();
          const knobX = w.value ? swX + swW - swH * 0.5 : swX + swH * 0.5;
          ctx.beginPath();
          ctx.arc(knobX, swY + swH * 0.5, swH * 0.39, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          break;
        }
        case 'slider': {
          roundRect(ctx, r.x, r.y, r.w, r.h, 20);
          ctx.fillStyle = isHovered
            ? PLAJAH_XR_THEME.cardHoverBg
            : PLAJAH_XR_THEME.cardBg;
          ctx.fill();
          ctx.lineWidth = isFocused ? 4 : isHovered ? 2.5 : 1.5;
          ctx.strokeStyle = isFocused
            ? PLAJAH_XR_THEME.cyan
            : isHovered
              ? PLAJAH_XR_THEME.lilac
              : PLAJAH_XR_THEME.border;
          ctx.stroke();

          ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
          ctx.font = `700 24px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(w.label, r.x + 24, r.y + 12);

          const valText = w.formatValue ? w.formatValue(w.value) : w.value.toFixed(2);
          ctx.fillStyle = PLAJAH_XR_THEME.cyan;
          ctx.textAlign = 'right';
          ctx.fillText(valText, r.x + r.w - 24, r.y + 12);

          const trackX = r.x + 26;
          const trackW = r.w - 52;
          const trackY = r.y + r.h - 24;
          const frac = Math.max(
            0,
            Math.min(1, (w.value - w.min) / Math.max(1e-5, w.max - w.min)),
          );
          roundRect(ctx, trackX, trackY - 6, trackW, 12, 6);
          ctx.fillStyle = '#332c4c';
          ctx.fill();

          const fillGrad = ctx.createLinearGradient(trackX, 0, trackX + trackW, 0);
          fillGrad.addColorStop(0, PLAJAH_XR_THEME.purple);
          fillGrad.addColorStop(1, PLAJAH_XR_THEME.cyan);
          roundRect(ctx, trackX, trackY - 6, Math.max(12, trackW * frac), 12, 6);
          ctx.fillStyle = fillGrad;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(trackX + trackW * frac, trackY, 15, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          break;
        }
        case 'card': {
          roundRect(ctx, r.x, r.y, r.w, r.h, 24);
          ctx.fillStyle = isPressed
            ? PLAJAH_XR_THEME.cardActiveBg
            : isHovered
              ? PLAJAH_XR_THEME.cardHoverBg
              : PLAJAH_XR_THEME.cardBg;
          ctx.fill();
          ctx.lineWidth = isFocused ? 4 : isHovered ? 3 : 2;
          ctx.strokeStyle = isFocused
            ? PLAJAH_XR_THEME.cyan
            : w.accentHex ?? PLAJAH_XR_THEME.border;
          ctx.stroke();

          const thumbW = Math.round(r.h * 1.15);
          const thumbH = r.h - 24;
          const thumbX = r.x + 14;
          const thumbY = r.y + 12;
          roundRect(ctx, thumbX, thumbY, thumbW, thumbH, 16);
          ctx.fillStyle = '#110e1d';
          ctx.fill();
          if (w.drawThumb) {
            ctx.save();
            ctx.beginPath();
            roundRect(ctx, thumbX, thumbY, thumbW, thumbH, 16);
            ctx.clip();
            w.drawThumb(ctx, thumbX, thumbY, thumbW, thumbH);
            ctx.restore();
          }

          const textX = thumbX + thumbW + 24;
          ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
          ctx.font = `800 30px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(w.title, textX, r.y + 22);

          ctx.fillStyle = PLAJAH_XR_THEME.textSecondary;
          ctx.font = `500 22px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.fillText(w.subtitle, textX, r.y + 64);

          if (w.tag) {
            ctx.fillStyle = w.accentHex ?? PLAJAH_XR_THEME.orange;
            ctx.font = `700 20px ${PLAJAH_XR_THEME.fontFamily}`;
            ctx.textAlign = 'right';
            ctx.fillText(w.tag, r.x + r.w - 24, r.y + 24);
          }
          break;
        }
        case 'list': {
          const item = w.items.find((x) => x.id === t.subId);
          if (!item) break;
          roundRect(ctx, r.x, r.y, r.w, r.h, 16);
          ctx.fillStyle = item.selected
            ? PLAJAH_XR_THEME.cardActiveBg
            : isHovered
              ? PLAJAH_XR_THEME.cardHoverBg
              : PLAJAH_XR_THEME.cardBg;
          ctx.fill();
          ctx.lineWidth = isFocused ? 3.5 : item.selected ? 2.5 : 1.5;
          ctx.strokeStyle = isFocused
            ? PLAJAH_XR_THEME.cyan
            : item.selected
              ? PLAJAH_XR_THEME.orange
              : PLAJAH_XR_THEME.border;
          ctx.stroke();

          ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
          ctx.font = `700 25px ${PLAJAH_XR_THEME.fontFamily}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(item.label, r.x + 22, r.y + r.h * 0.5);
          if (item.meta) {
            ctx.fillStyle = PLAJAH_XR_THEME.textSecondary;
            ctx.font = `500 21px ${PLAJAH_XR_THEME.fontFamily}`;
            ctx.textAlign = 'right';
            ctx.fillText(item.meta, r.x + r.w - 22, r.y + r.h * 0.5);
          }
          break;
        }
      }
    }

    // Modal confirm overlay
    if (confirmModal) {
      ctx.fillStyle = 'rgba(5, 4, 12, 0.72)';
      roundRect(ctx, 8, 8, W - 16, H - 16, 36);
      ctx.fill();

      const boxW = Math.round(W * 0.72);
      const boxH = Math.round(H * 0.42);
      const bx = Math.round((W - boxW) * 0.5);
      const by = Math.round((H - boxH) * 0.5);
      roundRect(ctx, bx, by, boxW, boxH, 28);
      ctx.fillStyle = '#18132c';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = PLAJAH_XR_THEME.orange;
      ctx.stroke();

      ctx.fillStyle = PLAJAH_XR_THEME.textPrimary;
      ctx.font = `800 34px ${PLAJAH_XR_THEME.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(confirmModal.title, W * 0.5, by + 32);

      ctx.fillStyle = PLAJAH_XR_THEME.textSecondary;
      ctx.font = `500 24px ${PLAJAH_XR_THEME.fontFamily}`;
      ctx.fillText(confirmModal.message, W * 0.5, by + 88);

      for (const ct of targets) {
        if (!ct.widgetId.startsWith('__confirm_')) continue;
        const r = ct.rect;
        const k = targetKey(ct);
        const btn = ct.widget as Extract<XrUiWidget, { kind: 'button' }>;
        roundRect(ctx, r.x, r.y, r.w, r.h, r.h * 0.45);
        ctx.fillStyle =
          btn.variant === 'action' ? PLAJAH_XR_THEME.orange : PLAJAH_XR_THEME.cardBg;
        ctx.fill();
        ctx.lineWidth = hoveredKey === k || focusedKey === k ? 4 : 2;
        ctx.strokeStyle =
          hoveredKey === k || focusedKey === k ? PLAJAH_XR_THEME.cyan : '#ffffff44';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 26px ${PLAJAH_XR_THEME.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(btn.label, r.x + r.w * 0.5, r.y + r.h * 0.5);
      }
    }

    // Toast banner along bottom edge
    if (toast && toast.expiresAtMs > nowMs) {
      const th = 56;
      const tw = Math.round(W * 0.78);
      const tx = Math.round((W - tw) * 0.5);
      const ty = H - th - 26;
      roundRect(ctx, tx, ty, tw, th, 28);
      ctx.fillStyle =
        toast.tone === 'success'
          ? 'rgba(6, 214, 160, 0.92)'
          : toast.tone === 'warning'
            ? 'rgba(245, 158, 11, 0.94)'
            : 'rgba(0, 218, 243, 0.92)';
      ctx.fill();
      ctx.fillStyle = '#090812';
      ctx.font = `800 24px ${PLAJAH_XR_THEME.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(toast.message, W * 0.5, ty + th * 0.5);
    }

    // Crisp pointer / fingertip hover reticle on panel surface
    if (cursorUv) {
      const cx = cursorUv.u * W;
      const cy = cursorUv.v * H;
      ctx.beginPath();
      ctx.arc(cx, cy, pressedKey ? 12 : 9, 0, Math.PI * 2);
      ctx.fillStyle = pressedKey ? PLAJAH_XR_THEME.orange : PLAJAH_XR_THEME.cyan;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    texture.needsUpdate = true;
  };

  return {
    id: options.id,
    mesh,
    widthMetres: options.widthMetres,
    heightMetres: options.heightMetres,
    pixelWidth,
    pixelHeight,
    curveRadiusMetres,
    lazyFollow,
    followDistanceM,
    followVerticalOffsetM,
    setWidgets(next) {
      widgets = next;
      dirty = true;
    },
    setHeader(nextTitle, nextSubtitle = '') {
      if (title === nextTitle && subtitle === nextSubtitle) return;
      title = nextTitle;
      subtitle = nextSubtitle;
      dirty = true;
    },
    showToast(message, tone = 'info', durationMs = 2600) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      toast = { message, tone, expiresAtMs: now + durationMs };
      dirty = true;
    },
    showConfirm(next) {
      confirmModal = next;
      dirty = true;
    },
    getInteractiveTargets() {
      if (targets.length === 0 && widgets.length > 0) {
        targets = layoutWidgets();
      }
      return targets.filter((t) => t.interactive);
    },
    raycastWorld(origin, dir) {
      if (!mesh.visible) return null;
      mesh.updateMatrixWorld(true);
      _invMat.copy(mesh.matrixWorld).invert();
      _localRay.origin.copy(origin);
      _localRay.direction.copy(dir).normalize();
      _localRay.applyMatrix4(_invMat);

      const hit = intersectLocalRayWithPanel(
        _localRay.origin,
        _localRay.direction,
        options.widthMetres,
        options.heightMetres,
        curveRadiusMetres,
      );
      if (!hit) return null;
      const worldPoint = new Vector3(
        hit.localHit.x,
        hit.localHit.y,
        hit.localHit.z,
      ).applyMatrix4(mesh.matrixWorld);
      return {
        u: hit.u,
        v: hit.v,
        distanceM: origin.distanceTo(worldPoint),
        worldPoint,
      };
    },
    touchWorld(tipWorld) {
      if (!mesh.visible) {
        return { touching: false, hovering: false, u: -1, v: -1, signedDepthM: 99 };
      }
      mesh.updateMatrixWorld(true);
      _invMat.copy(mesh.matrixWorld).invert();
      _localTip.copy(tipWorld).applyMatrix4(_invMat);
      return evaluateLocalTouchOnPanel(
        _localTip,
        options.widthMetres,
        options.heightMetres,
        curveRadiusMetres,
      );
    },
    hitTestUv(u, v) {
      if (targets.length === 0 && widgets.length > 0) {
        targets = layoutWidgets();
      }
      return hitTestTargets(targets, u * pixelWidth, v * pixelHeight);
    },
    setInteractionState(next) {
      const uvChanged =
        (cursorUv === null) !== (next.cursorUv === null) ||
        (cursorUv !== null &&
          next.cursorUv !== null &&
          (Math.abs(cursorUv.u - next.cursorUv.u) > 0.008 ||
            Math.abs(cursorUv.v - next.cursorUv.v) > 0.008));

      if (
        hoveredKey !== next.hoveredKey ||
        pressedKey !== next.pressedKey ||
        focusedKey !== next.focusedKey ||
        uvChanged
      ) {
        hoveredKey = next.hoveredKey;
        pressedKey = next.pressedKey;
        focusedKey = next.focusedKey;
        cursorUv = next.cursorUv ? { ...next.cursorUv } : null;
        dirty = true;
      }
    },
    flush(nowMs) {
      if (toast && nowMs >= toast.expiresAtMs) {
        toast = null;
        dirty = true;
      }
      if (!dirty) return false;
      dirty = false;
      redraw(nowMs);
      return true;
    },
    updateLazyFollow(dtSec, headWorldPos, headWorldForward) {
      if (!lazyFollow || !mesh.visible) return;
      mesh.getWorldPosition(_panelPos);
      _toPanel.copy(_panelPos).sub(headWorldPos);
      _toPanel.y = 0;
      const horizFwd = _targetPos.set(headWorldForward.x, 0, headWorldForward.z);
      if (horizFwd.lengthSq() < 1e-4 || _toPanel.lengthSq() < 1e-4) return;
      horizFwd.normalize();
      _toPanel.normalize();
      const dot = Math.max(-1, Math.min(1, horizFwd.dot(_toPanel)));
      const angleRad = Math.acos(dot);

      // Panels stay put; only ease round if turned > 55 deg away for > 2.0 s
      if (angleRad > (55 * Math.PI) / 180) {
        turnedAwaySec += dtSec;
        if (turnedAwaySec >= 2.0) {
          easingToUser = true;
          easeTarget.set(
            headWorldPos.x + horizFwd.x * followDistanceM,
            headWorldPos.y + followVerticalOffsetM,
            headWorldPos.z + horizFwd.z * followDistanceM,
          );
        }
      } else {
        turnedAwaySec = 0;
      }

      if (easingToUser) {
        const alpha = 1 - Math.exp(-4.5 * Math.min(0.1, dtSec));
        mesh.position.lerp(easeTarget, alpha);
        const yawToHead = Math.atan2(
          headWorldPos.x - mesh.position.x,
          headWorldPos.z - mesh.position.z,
        );
        // Smooth yaw interpolation
        let diff = yawToHead - mesh.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        mesh.rotation.y += diff * alpha;
        if (mesh.position.distanceTo(easeTarget) < 0.03 && Math.abs(diff) < 0.03) {
          easingToUser = false;
          turnedAwaySec = 0;
        }
      }
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      texture?.dispose();
    },
  };
}
