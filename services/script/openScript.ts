// Open a Lorea screenplay — always in Tela. Lorea is the service (the script record); Tela script mode is
// where it is written (components/tela/script/TelaScriptMode.tsx). Every "write a script" entry point in the
// app comes through here: Lorea's shelf and Writers Desk, Worlds, the creator dashboard, Plan, Tela itself.
import type { ScriptData, ScriptFormat } from '../../types';
import { auth } from '../firebase';
import { blankScript } from './screenplay';
import { createScript, fetchScript } from './scriptStore';

export interface OpenScreenplayOptions {
  /** An existing script; when it doesn't exist yet a blank one is made with this id. */
  scriptId?: string;
  format?: ScriptFormat;
  title?: string;
  worldId?: string;
  /** Where "Back" in Tela goes (an App view, e.g. 'BOOKS' for Lorea). */
  returnTo?: { label: string; view?: string };
}

/** Make (if needed) and open the screenplay in Tela. Throws when signed out — screenplays live in the cloud. */
export async function openScreenplay(opts: OpenScreenplayOptions = {}): Promise<ScriptData> {
  const u = auth.currentUser;
  if (!u || u.isAnonymous) throw new Error('Sign in to write a screenplay — your script is saved to your account.');
  let script = opts.scriptId ? await fetchScript(opts.scriptId) : null;
  if (!script) script = await createScript(blankScript({ id: opts.scriptId, title: opts.title, ownerId: u.uid, format: opts.format, linkedWorldId: opts.worldId }));
  const { openLoreaScriptInTela, scriptTelaDocId } = await import('../telaDomainAdapters');
  await openLoreaScriptInTela(script, u.uid);
  window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: { docId: scriptTelaDocId(script.id), ...(opts.returnTo ? { returnTo: opts.returnTo } : {}) } }));
  return script;
}
