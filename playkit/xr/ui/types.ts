/**
 * Plajah XR Headset UI Design Tokens & Widget Schema
 * Follows docs/PLAJAH_DESIGN_SYSTEM.md and docs/PLAJAH_XR.md Section 4:
 * - Contrast >= 4.5:1 over any passthrough or 3D background
 * - Starting physical sizes at 1 m: body text >= 22 mm, button >= 60 mm, gap >= 12 mm, touch >= 30 mm
 * - One canvas texture on one mesh = 1 draw call per panel, redrawn only when state changes.
 */

export const PLAJAH_XR_THEME = {
  // Brand tokens (theme-invariant)
  purple: '#6B0099',
  magenta: '#D40055',
  orange: '#FF8C00',
  cyan: '#00DAF3',
  lilac: '#D0BCFF',
  // Semantic tokens (status only)
  success: '#06D6A0',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#3B82F6',
  // High-contrast dark glass surfaces (>= 4.5:1 over passthrough)
  panelBg: 'rgba(13, 11, 22, 0.94)',
  panelBgTop: '#161128',
  panelBgBottom: '#0c0a16',
  cardBg: '#1c1730',
  cardHoverBg: '#272042',
  cardActiveBg: '#341e4f',
  border: 'rgba(208, 188, 255, 0.28)',
  borderFocus: '#00DAF3',
  borderActive: '#FF8C00',
  textPrimary: '#F7F5FF',
  textSecondary: '#C5BBE0',
  textMuted: '#998EC0',
  fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
} as const;

export interface UiRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface XrUiBaseWidget {
  id: string;
  /** Normalized or pixel rect; when omitted, auto-laid out cleanly by the panel flow engine. */
  rect?: UiRect;
  disabled?: boolean;
}

export interface XrUiLabelWidget extends XrUiBaseWidget {
  kind: 'label';
  text: string;
  subtext?: string;
  align?: 'left' | 'center' | 'right';
  accent?: 'primary' | 'secondary' | 'cyan' | 'orange' | 'success';
  size?: 'title' | 'heading' | 'body' | 'caption';
}

export interface XrUiDividerWidget extends XrUiBaseWidget {
  kind: 'divider';
}

export interface XrUiButtonWidget extends XrUiBaseWidget {
  kind: 'button';
  label: string;
  subtitle?: string;
  variant?: 'primary' | 'action' | 'secondary' | 'danger' | 'ghost';
  badge?: string;
  /** Optional row group index so buttons sit side by side. */
  rowGroup?: string;
  onPress: () => void;
}

export interface XrUiToggleWidget extends XrUiBaseWidget {
  kind: 'toggle';
  label: string;
  subtitle?: string;
  value: boolean;
  onChange: (next: boolean) => void;
}

export interface XrUiSliderWidget extends XrUiBaseWidget {
  kind: 'slider';
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  formatValue?: (v: number) => string;
  onChange: (next: number) => void;
}

export interface XrUiTabsWidget extends XrUiBaseWidget {
  kind: 'tabs';
  tabs: ReadonlyArray<{ id: string; label: string }>;
  activeId: string;
  onSelect: (id: string) => void;
}

export interface XrUiListItem {
  id: string;
  label: string;
  meta?: string;
  selected?: boolean;
}

export interface XrUiListWidget extends XrUiBaseWidget {
  kind: 'list';
  items: ReadonlyArray<XrUiListItem>;
  maxVisible?: number;
  scrollOffset?: number;
  onSelect: (id: string) => void;
}

export interface XrUiCardWidget extends XrUiBaseWidget {
  kind: 'card';
  title: string;
  subtitle: string;
  tag?: string;
  accentHex?: string;
  /** Optional custom picture drawer called inside the card's thumbnail box. */
  drawThumb?: (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
  ) => void;
  onPress?: () => void;
}

export type XrUiWidget =
  | XrUiLabelWidget
  | XrUiDividerWidget
  | XrUiButtonWidget
  | XrUiToggleWidget
  | XrUiSliderWidget
  | XrUiTabsWidget
  | XrUiListWidget
  | XrUiCardWidget;

export interface XrUiHitTarget {
  widgetId: string;
  subId?: string;
  kind: XrUiWidget['kind'];
  rect: UiRect; // canvas pixel coordinates
  interactive: boolean;
  widget: XrUiWidget;
}

export interface XrUiToastState {
  message: string;
  tone: 'info' | 'success' | 'warning';
  expiresAtMs: number;
}

export interface XrUiConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel?: () => void;
}
