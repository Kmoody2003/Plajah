// Stands in for components/plan/planClient.ts: Plan's own rules (services/plan/sync.ts) over this tab's memory.
import { applyPlanOps, applyWorkSignal, type PlanOrgLookup, type PlanStorage } from '../../services/plan/sync';
const rows = new Map<string, any>(); (window as any).__plan = rows;
export const memory = { get: async (p: string) => rows.get(p) ?? null, set: async (p: string, d: any) => { rows.set(p, d); return true; }, query: async (c: string, f: string, v: any) => [...rows].filter(([k, d]) => k.startsWith(`${c}/`) && (Array.isArray(d[f]) ? d[f].includes(v) : d[f] === v)).map(([, d]) => d) } as unknown as PlanStorage;
const orgs = { org: async () => null, membership: async () => null, orgsOf: async () => [] } as unknown as PlanOrgLookup, all = (c: string) => [...rows].filter(([k]) => k.startsWith(`${c}/`)).map(([, d]) => d);
const api = { state: async () => ({ tasks: all('planTasks'), projects: all('planProjects'), spaces: [] }), sync: async (ops: any) => applyPlanOps('you', ops, memory, orgs, Date.now()) } as any;
export const planApi = () => api;
export const reportStage = async (sig: any) => { await applyWorkSignal('you', sig, memory, orgs, Date.now()); };
export const addTaskToPlan = async (i: any) => i; export const openPlan = () => {}; export const workStatusApi = () => null;
