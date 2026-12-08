/**
 * services/forge/forgeHandoff.ts — "Push Anywhere" cross-platform handoff for Plajah Forge.
 * Lets users push any generated image, video, audio clip, or 3D asset straight into:
 *  - Photos Library (private cloud archive, badged with AI tags)
 *  - Tutto / Tela (new layered document)
 *  - Fabula (new video production with clip in bin & on V1)
 *  - Lorea Comics (active comic studio panel/asset)
 *  - Chora Studio (album cover or audio track/stem)
 *  - Social Post (draft with AI-generated label)
 *  - Backstage Drop (creator membership release draft)
 *  - Merch Store (print-ready product draft)
 */
import type { MakeOutput } from '../make/types';
import { startFabulaProject, startTelaProject } from '../make/handoff';
import { outputToFile } from '../genCloud/client';

export type ForgePushTarget =
  | 'photos'
  | 'tela'
  | 'fabula'
  | 'lorea'
  | 'chora'
  | 'social'
  | 'backstage'
  | 'merch';

export interface ForgePushDescriptor {
  id: ForgePushTarget;
  label: string;
  blurb: string;
  supports: Array<'image' | 'video' | 'audio'>;
}

export const FORGE_PUSH_TARGETS: ForgePushDescriptor[] = [
  { id: 'photos', label: 'Photos Library', blurb: 'Save to private archive', supports: ['image', 'video'] },
  { id: 'tela', label: 'Tutto (Tela)', blurb: 'Open as editable layers', supports: ['image'] },
  { id: 'lorea', label: 'Lorea Comics', blurb: 'Drop into comic panel', supports: ['image'] },
  { id: 'fabula', label: 'Fabula Timeline', blurb: 'Add clip to video track', supports: ['image', 'video', 'audio'] },
  { id: 'chora', label: 'Chora Studio', blurb: 'Cover art or audio stem', supports: ['image', 'audio'] },
  { id: 'social', label: 'Social Post', blurb: 'Draft with AI badge', supports: ['image', 'video', 'audio'] },
  { id: 'backstage', label: 'Backstage Drop', blurb: 'Member-only release', supports: ['image', 'video', 'audio'] },
  { id: 'merch', label: 'Merch Store', blurb: 'Print-ready product', supports: ['image'] },
];

export interface ForgeHandoffPayload {
  url: string;
  mime: string;
  title: string;
  prompt?: string;
  aiGenerated: true;
  createdAt: number;
}

const storageKey = (target: ForgePushTarget) => `plajah:forge-handoff-${target}`;

export function takeForgeHandoff(target: ForgePushTarget): ForgeHandoffPayload | null {
  try {
    const raw = sessionStorage.getItem(storageKey(target));
    if (!raw) return null;
    sessionStorage.removeItem(storageKey(target));
    return JSON.parse(raw) as ForgeHandoffPayload;
  } catch {
    return null;
  }
}

export async function pushForgeAsset(
  target: ForgePushTarget,
  output: MakeOutput,
  meta: { title: string; prompt?: string },
): Promise<{ ok: boolean; message: string }> {
  const title = (meta.title || 'Plajah Forge Creation').slice(0, 90);
  const payload: ForgeHandoffPayload = {
    url: output.url,
    mime: output.mime || 'image/png',
    title,
    prompt: meta.prompt,
    aiGenerated: true,
    createdAt: Date.now(),
  };

  if (target === 'tela') {
    startTelaProject(output, title);
    return { ok: true, message: 'Opening in Tutto (Tela)…' };
  }

  if (target === 'fabula') {
    await startFabulaProject(output, title);
    return { ok: true, message: 'Opening in Fabula timeline…' };
  }

  if (target === 'photos') {
    const file = await outputToFile(
      { url: output.url, mime: output.mime, width: output.width, height: output.height, seconds: output.seconds },
      title.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 48) || 'plajah-forge',
    );
    const { uploadLibraryPhoto } = await import('../photos/photoService');
    const saved = await uploadLibraryPhoto(file, {
      title,
      description: meta.prompt || 'Created with Plajah Forge',
      tags: ['ai', 'synthetic', 'plajah-forge'],
      privacy: 'PRIVATE',
      isPublic: false,
    });
    if (!saved) return { ok: false, message: 'Sign in to save into your Photos Library.' };
    return { ok: true, message: 'Saved to your private Photos Library (badged AI).' };
  }

  // Stage payload in sessionStorage + emit platform-wide event so any listening room consumes it cleanly.
  try {
    sessionStorage.setItem(storageKey(target), JSON.stringify(payload));
  } catch {
    /* ignore storage limits */
  }
  window.dispatchEvent(new CustomEvent(`plajah:forge-push-${target}`, { detail: payload }));
  window.dispatchEvent(new CustomEvent('plajah:forge-push', { detail: { target, payload } }));

  const labels: Record<ForgePushTarget, string> = {
    photos: 'Photos Library',
    tela: 'Tutto (Tela)',
    fabula: 'Fabula',
    lorea: 'Lorea Comics',
    chora: 'Chora Studio',
    social: 'Social Post',
    backstage: 'Backstage Drop',
    merch: 'Merch Store',
  };
  return { ok: true, message: `Sent to ${labels[target]}` };
}
