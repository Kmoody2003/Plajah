// AskThisSource: the one hook a surface drops in. It owns the pack, its sources and the conversation.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ask } from '../../services/grounding/ask';
import { createBrowserEmbedder } from '../../services/grounding/browserEmbedder';
import { ingestText, newPack, type IngestInput } from '../../services/grounding/ingest';
import { chooseLane } from '../../services/grounding/lanes';
import { browserModel, desktopModel, releaseBrowserModel } from '../../services/grounding/models';
import { indexedDbStore, type GroundingStore } from '../../services/grounding/store';
import type { Answer, Embedder, Pack, SourceDoc, Viewer } from '../../services/grounding/types';

export interface GroundedPrefs {
  /** Meaning search: downloads a small embedding model on first use. */
  meaningSearch: boolean;
  /** Let a model in the browser write the answer. Larger download. */
  browserModel: boolean;
}

export type Turn = { id: number; question: string; answer?: Answer; error?: string };

const PREFS_KEY = 'plajah.grounding.prefs';
const readPrefs = (): GroundedPrefs => {
  const off = { meaningSearch: false, browserModel: false };
  try { return { ...off, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return off; }
};

export interface UseGroundedChatOptions {
  viewer: Viewer;
  /** Defaults to this account's device storage. */
  store?: GroundingStore;
  /** Create this pack with these sources the first time, when the account has none. */
  starter?: { name: string; sources: Omit<IngestInput, 'ownerUid'>[] };
}

export function useGroundedChat({ viewer, store: given, starter }: UseGroundedChatOptions) {
  const store = useMemo(() => given ?? indexedDbStore(viewer.uid), [given, viewer.uid]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [packId, setPackId] = useState<string>('');
  const [docs, setDocs] = useState<SourceDoc[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [prefs, setPrefsState] = useState<GroundedPrefs>(readPrefs);
  const abort = useRef<AbortController | null>(null);
  const embedder = useRef<Embedder | null>(null);
  const turnId = useRef(0);
  const pack = packs.find(p => p.id === packId);

  const fail = useCallback((e: unknown) => setLoadError(`Your sources could not be saved or read on this device. ${String((e as any)?.message || e)}`), []);

  useEffect(() => {
    let live = true;
    (async () => {
      let list = await store.listPacks(viewer.uid);
      if (!list.length) {
        // A fixed id, so a second run of this effect writes the same pack and not another one.
        const first = newPack(starter?.name ?? 'My sources', viewer.uid, { id: `pack_first_${viewer.uid}`, orgId: viewer.orgId });
        for (const s of starter?.sources ?? []) {
          const { doc } = ingestText(first.id, { ...s, ownerUid: viewer.uid });
          await store.saveDoc(doc);
          first.sourceIds.push(doc.source.id);
        }
        await store.savePack(first);
        list = [first];
      }
      if (live) { setPacks(list); setPackId(list[0].id); }
    })().catch(fail);
    return () => { live = false; };
    // The starter is read once, on first use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, viewer.uid]);

  useEffect(() => {
    if (!packId) return;
    let live = true;
    setTurns([]);
    store.listDocs(packId).then(d => { if (live) setDocs(d); }).catch(fail);
    return () => { live = false; };
  }, [store, packId, fail]);

  useEffect(() => () => { abort.current?.abort(); void embedder.current?.dispose?.(); }, []);

  const setPrefs = useCallback((next: Partial<GroundedPrefs>) => {
    setPrefsState(prev => {
      const merged = { ...prev, ...next };
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(merged)); } catch { /* preference just won't persist */ }
      if (!merged.meaningSearch) { void embedder.current?.dispose?.(); embedder.current = null; }
      if (!merged.browserModel) releaseBrowserModel();
      return merged;
    });
  }, []);

  const savePack = useCallback(async (next: Pack) => {
    const stamped = { ...next, updatedAt: Date.now() };
    await store.savePack(stamped);
    setPacks(list => (list.some(p => p.id === next.id) ? list.map(p => (p.id === next.id ? stamped : p)) : [...list, stamped]));
  }, [store]);

  const createPack = useCallback(async (name: string) => {
    const next = newPack(name, viewer.uid, { orgId: viewer.orgId });
    await savePack(next).catch(fail);
    setPackId(next.id);
  }, [viewer.uid, viewer.orgId, savePack, fail]);

  const addSources = useCallback(async (inputs: Omit<IngestInput, 'ownerUid'>[]) => {
    if (!pack) return;
    try {
      const ids = new Set(pack.sourceIds);
      const added: SourceDoc[] = [];
      for (const input of inputs) {
        if (!input.text.trim()) continue;
        const { doc } = ingestText(pack.id, { ...input, ownerUid: viewer.uid, orgId: pack.orgId });
        await store.saveDoc(doc);
        if (!ids.has(doc.source.id)) { ids.add(doc.source.id); added.push(doc); }
      }
      setDocs(d => [...d, ...added]);
      await savePack({ ...pack, sourceIds: [...ids] });
    } catch (e) { fail(e); }
  }, [pack, store, viewer.uid, savePack, fail]);

  const removeSource = useCallback(async (id: string) => {
    if (!pack) return;
    try {
      await store.removeDoc(id);
      setDocs(d => d.filter(x => x.source.id !== id));
      await savePack({ ...pack, sourceIds: pack.sourceIds.filter(s => s !== id) });
    } catch (e) { fail(e); }
  }, [pack, store, savePack, fail]);

  const send = useCallback(async (question: string) => {
    const q = question.trim();
    if (!q || !pack || busy) return;
    const id = ++turnId.current;
    setTurns(t => [...t, { id, question: q }]);
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const desktop = await desktopModel(controller.signal);
      const choice = chooseLane({
        desktopReady: !!desktop, browserReady: prefs.browserModel,
        // The cloud lane is not built (spec step 5), so the tier cannot change the choice yet.
        tier: 'FREE', cloudBuilt: false, packLocalOnly: pack.localOnly, cloudConsent: false,
      });
      let model = desktop ?? undefined;
      if (prefs.meaningSearch) {
        // Never the embedder and the chat model at once in a browser tab.
        if (choice.lane === 'browser') releaseBrowserModel();
        embedder.current ??= createBrowserEmbedder();
      }
      const search = prefs.meaningSearch ? embedder.current! : undefined;
      if (choice.lane === 'browser') {
        // Warm the chat model on its first call, after the embedder has been closed by ask().
        let warmed: Awaited<ReturnType<typeof browserModel>> = null;
        model = {
          lane: 'browser', label: 'Small model in this browser',
          call: async (...args) => {
            warmed ??= await browserModel(setStatus);
            if (!warmed) throw new Error('The in-browser model could not start on this device.');
            return warmed.call(...args);
          },
        };
      }
      const answer = await ask({
        question: q, pack, docs, viewer, embedder: search, vectors: store, model,
        laneWhy: choice.why, signal: controller.signal, onProgress: setStatus,
      });
      setTurns(t => t.map(x => (x.id === id ? { ...x, answer } : x)));
    } catch (e: any) {
      const error = e?.name === 'AbortError' ? 'Stopped.' : String(e?.message || e);
      setTurns(t => t.map(x => (x.id === id ? { ...x, error } : x)));
    } finally {
      setBusy(false);
      setStatus('');
    }
  }, [pack, docs, viewer, store, prefs, busy]);

  const stop = useCallback(() => abort.current?.abort(), []);

  return { packs, pack, packId, setPackId, createPack, savePack, docs, addSources, removeSource, turns, send, stop, busy, status, loadError, prefs, setPrefs };
}

export type GroundedChat = ReturnType<typeof useGroundedChat>;
