// Firestore-backed shop library (`vehicleWrapTemplates`): readable by everyone, each template written only by
// the installer who measured it. Rules: firestore.rules → match /vehicleWrapTemplates.

import { addDoc, collection, getDocs, limit, query, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { shopTemplateDoc, templateFromShopDoc, type ShopLibrary, type ShopTemplateDoc } from './shopLibrary';

const COL = 'vehicleWrapTemplates';

export const firestoreShopLibrary: ShopLibrary = {
  uid: () => auth.currentUser?.uid ?? null,
  async list(make) {
    const q = make ? query(collection(db, COL), where('makeKey', '==', make.toLowerCase()), limit(200)) : query(collection(db, COL), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map(d => templateFromShopDoc(d.id, d.data() as ShopTemplateDoc));
  },
  async save(t) {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Sign in to save to the shop library.');
    const d = shopTemplateDoc(t, uid);
    const ref = await addDoc(collection(db, COL), d);
    return templateFromShopDoc(ref.id, d);
  },
};
