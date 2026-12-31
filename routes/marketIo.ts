// Firestore REST persistence + Firebase ID token resolution for routes/market.ts.
// Same lightweight server-account pattern as routes/makerBuild.ts.

import type { Request } from 'express';
import { fsCreate, fsDelete, fsGet, fsList, fsSet, verifyIdToken } from '../services/firebaseAdminRest';
import type { MarketProducer, MarketQuote, MarketRequest } from '../services/market/types';
import type { MarketStore } from './market';

const PRODUCERS = 'marketProducers';
const REQUESTS = 'marketRequests';

const stripUndefined = (v: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(v));

export const marketStore: MarketStore = {
  async listProducers() {
    const rows = await fsList(PRODUCERS, { maxDocs: 500 });
    return rows.map(r => ({ ...(r.data as MarketProducer), uid: (r.data as any)?.uid || r.id }));
  },
  async getProducer(uid) {
    const doc = await fsGet(`${PRODUCERS}/${uid}`);
    return doc ? ({ ...(doc as MarketProducer), uid: (doc as any).uid || uid }) : null;
  },
  async saveProducer(uid, data) {
    return fsSet(`${PRODUCERS}/${uid}`, stripUndefined(data));
  },
  async deleteProducer(uid) {
    return fsDelete(`${PRODUCERS}/${uid}`);
  },
  async listRequests() {
    const rows = await fsList(REQUESTS, { maxDocs: 300 });
    return rows.map(r => ({ ...(r.data as MarketRequest), id: r.id }));
  },
  async getRequest(id) {
    const doc = await fsGet(`${REQUESTS}/${id}`);
    return doc ? ({ ...(doc as MarketRequest), id }) : null;
  },
  async createRequest(data) {
    return fsCreate(REQUESTS, stripUndefined(data));
  },
  async updateRequest(id, data) {
    const { id: _ignore, ...rest } = data;
    return fsSet(`${REQUESTS}/${id}`, stripUndefined(rest));
  },
  async listQuotes(requestId) {
    const rows = await fsList(`${REQUESTS}/${requestId}/quotes`, { maxDocs: 100 });
    return rows.map(r => ({ ...(r.data as MarketQuote), id: r.id, requestId }));
  },
  async createQuote(requestId, data) {
    return fsCreate(`${REQUESTS}/${requestId}/quotes`, stripUndefined(data));
  },
};

export async function marketUidOf(req: Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  return verifyIdToken(authHeader.slice(7));
}
