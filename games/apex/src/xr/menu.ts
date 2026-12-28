import type { XrComfortSettings, XrVignetteLevel } from '../../../../playkit/xr/comfort';
import type { XrViewMode } from '../../../../playkit/xr/detect';
import {
  createXrUiPanel,
  type XrUiPanel,
  type XrUiWidget,
} from '../../../../playkit/xr/ui';
import type { InfotainmentSnapshot } from '../cockpitInfotainment';
import type { CarSpec } from '../manufacturers';
import type { CarState } from '../physics';
import type { CourseHeightField } from './course';
import { formatLapTime, type LapTimingState } from './drive';

export type ApexVrExperienceMode = 'lobby' | 'cockpit' | 'drive' | 'stage0';
export type LobbyTab = 'play' | 'comfort' | 'view' | 'system';

export interface ApexVrMenuCallbacks {
  onSelectExperience: (mode: ApexVrExperienceMode) => void;
  onRecenter: () => void;
  onResetGrid: () => void;
  onUpdateComfort: (patch: Partial<XrComfortSettings>) => void;
  onSelectViewMode: (mode: XrViewMode) => void;
  onSetDepthStrength: (depth: number) => void;
  onTogglePauseMenu: (open: boolean) => void;
}

export interface ApexVrMenuState {
  experience: ApexVrExperienceMode;
  comfort: XrComfortSettings;
  viewMode: XrViewMode;
  depthStrength: number;
  backend: string;
  chipLabel: string;
  fps: number;
  targetHz: number;
  drawCalls: number;
  triangles: number;
  carReady: boolean;
  courseReady: boolean;
  carBudgetText: string;
  lapState: LapTimingState | null;
}

export interface ApexVrMenus {
  readonly lobbyPanel: XrUiPanel;
  readonly pausePanel: XrUiPanel;
  readonly wristPanel: XrUiPanel;
  readonly isPauseOpen: boolean;
  setPauseOpen: (open: boolean) => void;
  sync: (state: ApexVrMenuState) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
  dispose: () => void;
}

/**
 * Draws a crisp stylized thumbnail of Vintner's Vale Circuit inside the Lobby Play card.
 */
function drawVintnersCardThumb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const sky = ctx.createLinearGradient(x, y, x, y + h);
  sky.addColorStop(0, '#3a6fa8');
  sky.addColorStop(0.55, '#d9b589');
  sky.addColorStop(1, '#39572b');
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, h);

  // Rolling vineyard hills
  ctx.fillStyle = '#476b30';
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.62);
  ctx.quadraticCurveTo(x + w * 0.3, y + h * 0.44, x + w * 0.62, y + h * 0.58);
  ctx.quadraticCurveTo(x + w * 0.85, y + h * 0.48, x + w, y + h * 0.6);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();

  // Circuit track ribbon sweep
  ctx.strokeStyle = '#252730';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.14, y + h * 0.85);
  ctx.bezierCurveTo(x + w * 0.25, y + h * 0.52, x + w * 0.72, y + h * 0.45, x + w * 0.86, y + h * 0.78);
  ctx.stroke();

  ctx.strokeStyle = '#ff8c00';
  ctx.lineWidth = 3;
  ctx.stroke();
}

export function createApexVrMenus(callbacks: ApexVrMenuCallbacks): ApexVrMenus {
  let activeTab: LobbyTab = 'play';
  let pauseOpen = false;
  let lastState: ApexVrMenuState | null = null;

  // 1. Curved Main Lobby Panel (1.42 m x 0.96 m at 1.58 m distance — comfortable >= 22 mm text!)
  const lobbyPanel = createXrUiPanel({
    id: 'apex-lobby',
    title: 'PLAJAH MOTORSPORT: APEX VR',
    subtitle: 'Kestrel Sovereign GT-R · Ironport Grand Circuit (4.20 km)',
    widthMetres: 1.44,
    heightMetres: 0.96,
    pixelWidth: 1024,
    pixelHeight: 720,
    curveRadiusMetres: 2.3,
    lazyFollow: true,
    followDistanceM: 1.58,
    followVerticalOffsetM: -0.06,
  });
  lobbyPanel.mesh.position.set(0, 1.44, -1.62);

  // 2. Compact In-Car Pause / Dash Overlay Panel (appears only when user taps dash / wrist / B)
  const pausePanel = createXrUiPanel({
    id: 'apex-pause',
    title: 'COCKPIT MENU · PAUSED',
    subtitle: 'Tap any control, touch the dash, or press B to resume',
    widthMetres: 0.86,
    heightMetres: 0.64,
    pixelWidth: 880,
    pixelHeight: 660,
    curveRadiusMetres: 1.45,
    lazyFollow: false,
  });
  pausePanel.mesh.visible = false;

  // 3. Glance-to-reveal Left Wrist Quick Menu (0.24 m x 0.18 m)
  const wristPanel = createXrUiPanel({
    id: 'apex-wrist',
    title: 'APEX WRIST',
    widthMetres: 0.25,
    heightMetres: 0.2,
    pixelWidth: 512,
    pixelHeight: 420,
    lazyFollow: false,
  });
  wristPanel.mesh.visible = false;

  const rebuildLobby = (s: ApexVrMenuState) => {
    const widgets: XrUiWidget[] = [
      {
        id: 'lobby-tabs',
        kind: 'tabs',
        activeId: activeTab,
        tabs: [
          { id: 'play', label: 'Drive' },
          { id: 'comfort', label: 'Comfort' },
          { id: 'view', label: 'View Mode' },
          { id: 'system', label: 'XR Stats' },
        ],
        onSelect: (id) => {
          activeTab = id as LobbyTab;
          if (lastState) rebuildLobby(lastState);
        },
      },
    ];

    if (activeTab === 'play') {
      const readyTag =
        s.carReady && s.courseReady
          ? 'READY · 4.75 KM'
          : !s.carReady
            ? 'LOADING CAR...'
            : 'LOADING TRACK...';
      widgets.push(
        {
          id: 'card-vintners',
          kind: 'card',
          title: "Drive Vintner's Vale Circuit",
          subtitle: 'Hot lap from the driver seat · Kestrel Sovereign GT-R',
          tag: readyTag,
          accentHex: '#FF8C00',
          drawThumb: drawVintnersCardThumb,
          onPress: () => callbacks.onSelectExperience('drive'),
        },
        {
          id: 'btn-drive-now',
          kind: 'button',
          label: "Enter Driver's Seat — Drive Vintner's Vale",
          subtitle: 'Grab wheel with hands or controllers · RT gas / LT brake / Auto-throttle for hands',
          variant: 'action',
          onPress: () => callbacks.onSelectExperience('drive'),
        },
        {
          id: 'btn-sit-cockpit',
          kind: 'button',
          label: 'Sit in Car (Static Showroom)',
          rowGroup: 'secondary-row',
          variant: 'primary',
          onPress: () => callbacks.onSelectExperience('cockpit'),
        },
        {
          id: 'btn-recenter',
          kind: 'button',
          label: 'Recenter Seat',
          rowGroup: 'secondary-row',
          variant: 'secondary',
          onPress: () => callbacks.onRecenter(),
        },
        {
          id: 'btn-stage0',
          kind: 'button',
          label: s.experience === 'stage0' ? 'Back to Apex Lobby' : 'Stage 0 Proof Room (100 Boxes)',
          variant: 'secondary',
          onPress: () =>
            callbacks.onSelectExperience(
              s.experience === 'stage0' ? 'lobby' : 'stage0',
            ),
        },
      );
    } else if (activeTab === 'comfort') {
      const vigOrder: XrVignetteLevel[] = ['off', 'light', 'strong'];
      const nextVig = () => {
        const idx = (vigOrder.indexOf(s.comfort.vignette) + 1) % vigOrder.length;
        callbacks.onUpdateComfort({ vignette: vigOrder[idx] });
      };
      widgets.push(
        {
          id: 'btn-vig',
          kind: 'button',
          label: `Turn Vignette: ${s.comfort.vignette.toUpperCase()}`,
          subtitle: 'Grows gently while turning, never from straight-line speed',
          variant: 'secondary',
          onPress: nextVig,
        },
        {
          id: 'tog-horizon',
          kind: 'toggle',
          label: 'Horizon Hold (Soften Pitch & Roll)',
          subtitle: s.comfort.horizonHold
            ? 'On — comfortable horizon lock'
            : 'Off — full car motion',
          value: s.comfort.horizonHold,
          onChange: (v) => callbacks.onUpdateComfort({ horizonHold: v }),
        },
        {
          id: 'tog-steering',
          kind: 'toggle',
          label: '3D Wheel Grab Steering',
          subtitle:
            s.comfort.steeringMode === 'wheel'
              ? 'Hold rim with hands/grips (stick still works)'
              : 'Thumbstick primary steering',
          value: s.comfort.steeringMode === 'wheel',
          onChange: (v) =>
            callbacks.onUpdateComfort({ steeringMode: v ? 'wheel' : 'stick' }),
        },
        {
          id: 'tog-hand-gas',
          kind: 'toggle',
          label: 'Hands-Only Auto Throttle',
          subtitle:
            s.comfort.handThrottleMode === 'auto'
              ? 'Eases automatically for corners · left pinch brakes'
              : 'Manual right-pinch gas · left-pinch brake',
          value: s.comfort.handThrottleMode === 'auto',
          onChange: (v) =>
            callbacks.onUpdateComfort({
              handThrottleMode: v ? 'auto' : 'manual-pinch',
            }),
        },
        {
          id: 'sld-height',
          kind: 'slider',
          label: 'Seat Height Offset',
          min: -0.2,
          max: 0.2,
          step: 0.02,
          value: s.comfort.seatedHeightOffsetM,
          formatValue: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)} cm`,
          onChange: (v) => callbacks.onUpdateComfort({ seatedHeightOffsetM: v }),
        },
        {
          id: 'tog-sim',
          kind: 'toggle',
          label: 'Simulation Tyre Model',
          subtitle:
            s.comfort.drivingModel === 'simulation'
              ? 'Pure Pacejka tyres + STM'
              : 'Arcade assist (forgiving drift)',
          value: s.comfort.drivingModel === 'simulation',
          onChange: (v) =>
            callbacks.onUpdateComfort({
              drivingModel: v ? 'simulation' : 'arcade',
            }),
        },
      );
    } else if (activeTab === 'view') {
      widgets.push(
        {
          id: 'lbl-view',
          kind: 'label',
          text: `Active Mode: ${s.viewMode.toUpperCase()}`,
          subtext: 'Switch instantly between 6DoF VR, 3D Movie screen, 180°, or 360°',
          accent: 'cyan',
        },
        {
          id: 'vm-immersive',
          kind: 'button',
          label: 'Immersive 6DoF',
          rowGroup: 'vm-row-1',
          variant: s.viewMode === 'immersive' ? 'action' : 'secondary',
          onPress: () => callbacks.onSelectViewMode('immersive'),
        },
        {
          id: 'vm-stereo2d',
          kind: 'button',
          label: '2D + 3D Movie',
          rowGroup: 'vm-row-1',
          variant: s.viewMode === 'stereo-2d' ? 'action' : 'secondary',
          onPress: () => callbacks.onSelectViewMode('stereo-2d'),
        },
        {
          id: 'vm-180',
          kind: 'button',
          label: '180° Dome',
          rowGroup: 'vm-row-2',
          variant: s.viewMode === 'cinema-180' ? 'action' : 'secondary',
          onPress: () => callbacks.onSelectViewMode('cinema-180'),
        },
        {
          id: 'vm-360',
          kind: 'button',
          label: '360° Wrap',
          rowGroup: 'vm-row-2',
          variant: s.viewMode === 'cinema-360' ? 'action' : 'secondary',
          onPress: () => callbacks.onSelectViewMode('cinema-360'),
        },
        {
          id: 'sld-depth',
          kind: 'slider',
          label: '3D Movie Depth Strength',
          min: 0,
          max: 1,
          step: 0.05,
          value: s.depthStrength,
          formatValue: (v) => `${Math.round(v * 100)}%`,
          onChange: (v) => callbacks.onSetDepthStrength(v),
        },
      );
    } else {
      widgets.push(
        {
          id: 'lbl-sys1',
          kind: 'label',
          text: `Backend: ${s.backend.toUpperCase()} · ${s.fps.toFixed(1)} / ${s.targetHz} Hz`,
          subtext: `Chip: ${s.chipLabel}`,
          accent: 'success',
          size: 'heading',
        },
        {
          id: 'lbl-sys2',
          kind: 'label',
          text: `Scene: ${s.drawCalls} draws · ${s.triangles.toLocaleString()} tris`,
          subtext: s.carBudgetText,
          accent: 'secondary',
        },
        {
          id: 'lbl-sys3',
          kind: 'label',
          text: s.lapState?.bestLapSec
            ? `Best Lap: ${formatLapTime(s.lapState.bestLapSec)} · Laps: ${s.lapState.completedLaps}`
            : 'No completed lap yet — drive Vintner\'s Vale to set a time!',
          accent: 'orange',
        },
        {
          id: 'btn-sys-recenter',
          kind: 'button',
          label: 'Recenter Head Pose Now',
          variant: 'primary',
          onPress: () => callbacks.onRecenter(),
        },
      );
    }

    lobbyPanel.setWidgets(widgets);
  };

  const rebuildPause = (s: ApexVrMenuState) => {
    const lap = s.lapState;
    const widgets: XrUiWidget[] = [
      {
        id: 'p-lap',
        kind: 'label',
        text: lap
          ? `Lap ${lap.currentLap}/${lap.totalLaps} · ${formatLapTime(lap.lapTimeSec)} · ${lap.cornerName}`
          : 'Seated inside Kestrel Sovereign GT-R',
        subtext:
          lap?.bestLapSec != null
            ? `Best: ${formatLapTime(lap.bestLapSec)} · ${s.backend.toUpperCase()} ${s.fps.toFixed(0)} Hz`
            : `${s.backend.toUpperCase()} · ${s.fps.toFixed(0)} Hz · ${s.drawCalls} draws`,
        accent: 'cyan',
      },
      {
        id: 'p-resume',
        kind: 'button',
        label: 'Resume Driving',
        variant: 'action',
        onPress: () => callbacks.onTogglePauseMenu(false),
      },
      {
        id: 'p-recenter',
        kind: 'button',
        label: 'Recenter Seat',
        rowGroup: 'p-row',
        variant: 'primary',
        onPress: () => callbacks.onRecenter(),
      },
      {
        id: 'p-reset',
        kind: 'button',
        label: 'Reset to Start Grid',
        rowGroup: 'p-row',
        variant: 'secondary',
        onPress: () => {
          callbacks.onResetGrid();
          callbacks.onTogglePauseMenu(false);
        },
      },
      {
        id: 'p-vig',
        kind: 'toggle',
        label: 'Horizon Hold Comfort',
        value: s.comfort.horizonHold,
        onChange: (v) => callbacks.onUpdateComfort({ horizonHold: v }),
      },
      {
        id: 'p-lobby',
        kind: 'button',
        label: 'Return to Apex VR Lobby',
        variant: 'danger',
        onPress: () => {
          callbacks.onTogglePauseMenu(false);
          callbacks.onSelectExperience('lobby');
        },
      },
    ];
    pausePanel.setWidgets(widgets);
  };

  const rebuildWrist = () => {
    wristPanel.setWidgets([
      {
        id: 'w-menu',
        kind: 'button',
        label: pauseOpen ? 'Resume' : 'Pause / Menu',
        variant: 'action',
        onPress: () => callbacks.onTogglePauseMenu(!pauseOpen),
      },
      {
        id: 'w-recenter',
        kind: 'button',
        label: 'Recenter Seat',
        variant: 'primary',
        onPress: () => callbacks.onRecenter(),
      },
      {
        id: 'w-lobby',
        kind: 'button',
        label: 'Lobby',
        variant: 'secondary',
        onPress: () => {
          callbacks.onTogglePauseMenu(false);
          callbacks.onSelectExperience('lobby');
        },
      },
    ]);
  };

  rebuildWrist();

  return {
    lobbyPanel,
    pausePanel,
    wristPanel,
    get isPauseOpen() {
      return pauseOpen;
    },
    setPauseOpen(open) {
      pauseOpen = open;
      pausePanel.mesh.visible = open;
      rebuildWrist();
      if (lastState) rebuildPause(lastState);
    },
    sync(state) {
      lastState = state;
      lobbyPanel.mesh.visible =
        state.experience === 'lobby' || state.experience === 'stage0';
      pausePanel.mesh.visible =
        pauseOpen && (state.experience === 'drive' || state.experience === 'cockpit');
      rebuildLobby(state);
      if (pauseOpen) rebuildPause(state);
    },
    showToast(msg, tone = 'info') {
      lobbyPanel.showToast(msg, tone);
      pausePanel.showToast(msg, tone);
    },
    dispose() {
      lobbyPanel.dispose();
      pausePanel.dispose();
      wristPanel.dispose();
    },
  };
}

/**
 * Builds the live `InfotainmentSnapshot` fed into Apex's real 3D cockpit dash screen
 * (`carKit.ts` + `cockpitInfotainment.ts`), displaying Vintner's Vale live GPS map + lap telemetry.
 */
export function buildVrInfotainmentSnapshot(options: {
  spec: CarSpec;
  carState: CarState;
  throttle: number;
  brake: number;
  course: CourseHeightField | null;
  courseName?: string;
  lapState: LapTimingState | null;
  accentHex: string;
}): InfotainmentSnapshot {
  const { spec, carState, throttle, brake, course, lapState, accentHex } = options;
  const trackTitle = options.courseName ?? 'Ironport Grand Circuit';
  return {
    tab: 'nav',
    ambientHex: accentHex,
    nav: {
      routeName: lapState
        ? `${trackTitle} · ${lapState.cornerName}`
        : trackTitle,
      routePts: course?.routePts ?? [],
      playerX: carState.pos.x,
      playerZ: carState.pos.z,
      playerYaw: carState.yaw,
      rivals: [],
      lapText: lapState
        ? `LAP ${lapState.currentLap}/${lapState.totalLaps}  ${formatLapTime(lapState.lapTimeSec)}`
        : 'STATIC SHOWROOM',
      posText: lapState?.bestLapSec
        ? `BEST ${formatLapTime(lapState.bestLapSec)}`
        : 'HOT LAP',
      closed: true,
    },
    media: {
      source: 'soundtrack',
      playing: false,
      title: 'Apex VR Telemetry',
      artist: spec.manufacturer,
      subtitle: 'Touch screen for Cockpit Menu',
      progress01: lapState?.lapProgress01 ?? 0,
      durationSec: 0,
      currentSec: lapState?.lapTimeSec ?? 0,
      musicVol: 0.7,
      engineVol: 0.85,
      stationName: 'Apex Pit Radio',
      stationIdx: 0,
      stationCount: 1,
      trackIdx: 0,
      trackCount: 1,
      radioHostOn: false,
      accentHex,
    },
    car: {
      carName: `${spec.manufacturer} ${spec.model}`,
      rpm: carState.rpm,
      redlineRpm: spec.engine.redlineRpm,
      maxRpm: Math.ceil((spec.engine.redlineRpm + 800) / 1000) * 1000,
      speedMph: Math.abs(carState.forwardSpeed) * 2.23694,
      maxMph: Math.round(spec.topSpeedMps * 2.23694 * 1.15),
      gear: carState.forwardSpeed < -0.5 ? -1 : carState.gear,
      throttle,
      brake,
      hp: spec.engine.peakHp,
      drivetrain: spec.drivetrain,
      isEv: spec.engine.aspiration === 'Electric',
      headlightsOn: true,
    },
  };
}
