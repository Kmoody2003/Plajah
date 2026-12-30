import { report, type Ask, type Choice, type Roles, type Table } from './guide';
self.onmessage = (e: MessageEvent<{ ask: Ask; table: Table; roles: Roles; choice: Choice }>) => { const { ask, table, roles, choice } = e.data; try { self.postMessage({ ok: report(ask, table, roles, choice) }); } catch (x: any) { self.postMessage({ err: String(x?.message || x) }); } };
