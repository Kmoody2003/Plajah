// filmBooksSource — lets a Tela Grid link to a film production's books (app side; imports Firebase).
// Lists the productions the signed-in person is a member of and loads one as read-only Books
// (Tela Books format, with film tags on lines). Firestore rules gate every read by membership, so a
// shared workbook never shows figures to someone who isn't on the production.

import { auth } from '../../services/firebase';
import { registerFilmBooksSource } from '../tela/grid/runtime';
import { listMyProductions, loadFilmBooks } from '../../services/film/store';

registerFilmBooksSource({
  async listProductions() {
    const uid = auth.currentUser?.uid;
    if (!uid) return [];
    return (await listMyProductions(uid)).map(p => ({ id: p.id, title: p.title, owner: p.owner?.name }));
  },
  async load(productionId: string) {
    if (!auth.currentUser) throw new Error('Sign in to see this production’s books.');
    return (await loadFilmBooks(productionId)).books;
  },
  openProduction(productionId: string) {
    // The Film workspace shell listens for this (App.tsx wiring comes with that shell).
    window.dispatchEvent(new CustomEvent('plajah:open-film-production', { detail: { productionId } }));
  },
});
