// Shop-measured library — the shape of a saved template and the API the wrap designer talks to.
// Pure (no Firebase): `shopTemplates.ts` is the Firestore implementation; the print lab uses `memoryShopLibrary`.

import type { WrapSurface } from './wrap';
import { templateFromSurfaces, type VehicleModelTemplate } from './vehicleModels';

/** Firestore document in `vehicleWrapTemplates` (see firestore.rules). */
export interface ShopTemplateDoc {
  ownerUid: string;
  shopName?: string;
  make: string;
  model: string;
  /** Lower-cased make/model for equality queries. */
  makeKey: string;
  modelKey: string;
  yearFrom: number;
  yearTo: number;
  configLabel: string;
  body?: VehicleModelTemplate['body'];
  lengthIn?: number;
  heightIn?: number;
  widthIn?: number;
  wheelbaseIn?: number;
  surfaces: WrapSurface[];
  notes?: string[];
  trust: 'shop-measured';
  measuredAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface ShopTemplateInput {
  shopName?: string;
  make: string;
  model: string;
  years: [number, number];
  configLabel: string;
  body?: VehicleModelTemplate['body'];
  lengthIn?: number;
  heightIn?: number;
  widthIn?: number;
  wheelbaseIn?: number;
  surfaces: WrapSurface[];
  notes?: string[];
}

export interface ShopLibrary {
  /** Signed-in installer's uid, or null (browse only). */
  uid(): string | null;
  list(make?: string): Promise<VehicleModelTemplate[]>;
  save(t: ShopTemplateInput): Promise<VehicleModelTemplate>;
}

const clean = (s: string, max: number) => s.trim().replace(/\s+/g, ' ').slice(0, max);

/** Validate an installer's input and build the document the rules accept. Throws a user-facing message. */
export function shopTemplateDoc(t: ShopTemplateInput, ownerUid: string, now = Date.now()): ShopTemplateDoc {
  const make = clean(t.make, 40), model = clean(t.model, 60), configLabel = clean(t.configLabel, 80);
  if (!make || !model) throw new Error('Enter the make and model.');
  const [a, b] = t.years.map(y => Math.round(y));
  if (!(a >= 1950 && b >= a && b <= 2100)) throw new Error('Enter the model years (e.g. 2020–2025).');
  if (!t.surfaces.length || t.surfaces.length > 8) throw new Error('A template needs 1–8 surfaces.');
  for (const s of t.surfaces) if (!(s.w > 0 && s.h > 0)) throw new Error(`${s.label}: measured width and height must be positive.`);
  // Firestore rejects `undefined` fields; drop them. Tape measurements carry a tenth of an inch at most.
  const opt = (k: string, v?: number) => (v != null && v > 0 ? { [k]: Math.round(v * 10) / 10 } : {});
  return {
    ownerUid, ...(t.shopName ? { shopName: clean(t.shopName, 60) } : {}),
    make, model, makeKey: make.toLowerCase(), modelKey: model.toLowerCase(), yearFrom: a, yearTo: b, configLabel,
    ...(t.body ? { body: t.body } : {}),
    ...opt('lengthIn', t.lengthIn), ...opt('heightIn', t.heightIn), ...opt('widthIn', t.widthIn), ...opt('wheelbaseIn', t.wheelbaseIn),
    surfaces: t.surfaces.map(s => JSON.parse(JSON.stringify(s)) as WrapSurface),
    ...(t.notes?.length ? { notes: t.notes.map(n => clean(n, 300)).slice(0, 10) } : {}),
    trust: 'shop-measured', measuredAt: now, createdAt: now, updatedAt: now,
  };
}

export function templateFromShopDoc(id: string, d: ShopTemplateDoc): VehicleModelTemplate {
  return templateFromSurfaces({
    id: `shop:${id}`, make: d.make, model: d.model, years: [d.yearFrom, d.yearTo], configLabel: d.configLabel, body: d.body,
    surfaces: d.surfaces, trust: 'shop-measured', lengthIn: d.lengthIn, heightIn: d.heightIn, widthIn: d.widthIn, wheelbaseIn: d.wheelbaseIn,
    notes: d.notes, shop: { name: d.shopName, ownerUid: d.ownerUid, measuredAt: d.measuredAt },
  });
}

/** In-memory library (print lab, tests). */
export function memoryShopLibrary(uid: string | null = 'lab-installer'): ShopLibrary {
  const docs = new Map<string, ShopTemplateDoc>();
  return {
    uid: () => uid,
    async list(make) {
      return [...docs].filter(([, d]) => !make || d.makeKey === make.toLowerCase()).map(([id, d]) => templateFromShopDoc(id, d));
    },
    async save(t) {
      if (!uid) throw new Error('Sign in to save to the shop library.');
      const id = `m${docs.size + 1}`, d = shopTemplateDoc(t, uid);
      docs.set(id, d);
      return templateFromShopDoc(id, d);
    },
  };
}
