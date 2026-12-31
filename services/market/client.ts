// Client adapter for Plajah Local Market.
// Swappable interface (just like services/trainers/client.ts) so the real /api/market server
// and the local preview lab share the exact same UI components.

import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import { reportContent, type ReportReason } from '../contentSafetyService';
import type {
  MarketProducer,
  MarketQuote,
  MarketQuoteDraft,
  MarketRequestDraft,
  ProducerCategory,
  ProducerDraft,
  FulfillmentMode,
  PublicMarketRequest,
  PublicProducer,
} from './types';

export interface ProducerFilter {
  category?: ProducerCategory | '';
  mode?: FulfillmentMode | '';
  city?: string;
  q?: string;
  ebt?: boolean;
}

export interface RequestFilter {
  category?: ProducerCategory | '';
  city?: string;
}

export interface MyProducerResponse {
  producer: MarketProducer | null;
  missing: string[];
  listed: boolean;
}

export interface MarketApi {
  watchSignedIn(cb: (signedIn: boolean) => void): () => void;
  listProducers(filter?: ProducerFilter): Promise<PublicProducer[]>;
  myProducer(): Promise<MyProducerResponse>;
  saveProducer(draft: ProducerDraft): Promise<MyProducerResponse>;
  deleteProducer(): Promise<void>;
  listRequests(filter?: RequestFilter): Promise<PublicMarketRequest[]>;
  postRequest(draft: MarketRequestDraft): Promise<{ id: string }>;
  closeRequest(requestId: string): Promise<void>;
  listQuotes(requestId: string): Promise<MarketQuote[]>;
  postQuote(requestId: string, draft: MarketQuoteDraft): Promise<{ id: string }>;
  reportProducer(producer: PublicProducer, reason: ReportReason): Promise<{ duplicate: boolean }>;
}

async function call<T>(path: string, method = 'GET', body?: unknown, requireAuth = false): Promise<T> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (requireAuth && !token) throw new Error('Sign in with your Plajah account first.');
  const res = await fetch(`/api/market${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error || (res.status === 404 ? 'Local Market is not open on this server yet.' : `Request failed (${res.status}).`));
  }
  return data as T;
}

export const marketApi: MarketApi = {
  watchSignedIn: cb => onAuthStateChanged(auth, u => cb(!!u && !u.isAnonymous)),

  listProducers: async (filter = {}) => {
    const qs = new URLSearchParams();
    if (filter.category) qs.set('category', filter.category);
    if (filter.mode) qs.set('mode', filter.mode);
    if (filter.city?.trim()) qs.set('city', filter.city.trim());
    if (filter.q?.trim()) qs.set('q', filter.q.trim());
    if (filter.ebt) qs.set('ebt', '1');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return (await call<{ producers: PublicProducer[] }>(`/producers${suffix}`)).producers;
  },

  myProducer: () => call<MyProducerResponse>('/producers/me', 'GET', undefined, true),
  saveProducer: draft => call<MyProducerResponse>('/producers/me', 'PUT', { draft }, true),
  deleteProducer: async () => { await call('/producers/me', 'DELETE', undefined, true); },

  listRequests: async (filter = {}) => {
    const qs = new URLSearchParams();
    if (filter.category) qs.set('category', filter.category);
    if (filter.city?.trim()) qs.set('city', filter.city.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return (await call<{ requests: PublicMarketRequest[] }>(`/requests${suffix}`)).requests;
  },

  postRequest: draft => call<{ id: string }>('/requests', 'POST', { draft }, true),
  closeRequest: async requestId => { await call(`/requests/${encodeURIComponent(requestId)}/close`, 'POST', {}, true); },
  listQuotes: async requestId => (await call<{ quotes: MarketQuote[] }>(`/requests/${encodeURIComponent(requestId)}/quotes`, 'GET', undefined, true)).quotes,
  postQuote: (requestId, draft) => call<{ id: string }>(`/requests/${encodeURIComponent(requestId)}/quotes`, 'POST', { draft }, true),

  reportProducer: (p, reason) => reportContent({
    contentId: `market-producer-${p.uid}`,
    contentType: 'profile',
    reason,
    authorId: p.uid,
    snapshot: `${p.name} (${p.city}): ${p.tagline}`,
  }),
};
