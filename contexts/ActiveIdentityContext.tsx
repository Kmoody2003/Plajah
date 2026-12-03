// ActiveIdentityContext — "operate as" (Part 2, slice 4).
//
// A user can act as themselves OR as one of the organizations they run (like
// Facebook Pages). This holds the currently-selected identity; surfaces that post
// (the feed composer) attribute content to the active org. The post is always
// OWNED by the user's uid (rules/permissions) but presented as the org.

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Organization, OrgMembership, BusinessPage } from '../types';
import { auth } from '../services/firebase';
import { fetchUserOrganizations, fetchUserMemberships } from '../services/organizationService';
import { fetchStaffBusinessPages, openBusinessWorkspace } from '../services/businessStaffService';
import StaffJoinGateway from '../components/business/StaffJoinGateway';

interface ActiveIdentityContextType {
  /** The orgs the signed-in user runs OR is an active employee of. */
  myOrgs: Organization[];
  /** The signed-in user's ACTIVE memberships, keyed for role/employee lookups. */
  myMemberships: OrgMembership[];
  /** null = acting as yourself; otherwise the active org. */
  activeOrg: Organization | null;
  setActiveOrg: (org: Organization | null) => void;
  /** Epoch ms when "posting as" an org drops back to yourself (null when acting as yourself). */
  revertsAt: number | null;
  /** Keep the current org identity alive for another window (e.g. while a draft is being typed). */
  keepAlive: () => void;
  /** Call after a post goes out as the org — posting-as is one-shot, so this switches back to you. */
  consumeOneShot: () => void;
  refreshOrgs: () => void;
  /** Businesses the user works at with their own account (staff seats on business pages they don't own). */
  myWorkplaces: BusinessPage[];
}

const ActiveIdentityContext = createContext<ActiveIdentityContextType | undefined>(undefined);
const LS_KEY = 'plajah:activeOrgId';
/** "Post as" is temporary: it lasts one post, or this long without activity, then reverts to you. */
export const POST_AS_WINDOW_MS = 60_000;

export const ActiveIdentityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [myOrgs, setMyOrgs] = useState<Organization[]>([]);
  const [myMemberships, setMyMemberships] = useState<OrgMembership[]>([]);
  const [activeOrg, setActiveOrgState] = useState<Organization | null>(null);
  const [myWorkplaces, setMyWorkplaces] = useState<BusinessPage[]>([]);
  const uid = auth.currentUser?.uid;

  const refreshOrgs = useCallback(() => {
    const u = auth.currentUser?.uid;
    if (!u) { setMyOrgs([]); setMyMemberships([]); setMyWorkplaces([]); return; }
    fetchStaffBusinessPages(u).then(setMyWorkplaces).catch(() => setMyWorkplaces([]));
    // Orgs the user runs OR is an active employee of, plus the membership rows (for role/badge).
    Promise.all([
      fetchUserOrganizations(u).catch(() => [] as Organization[]),
      fetchUserMemberships(u).catch(() => [] as OrgMembership[]),
    ]).then(([orgs, memberships]) => {
      setMyOrgs(orgs);
      setMyMemberships(memberships.filter(m => m.status === 'ACTIVE'));
      // "Post as" is deliberately NOT restored across visits — you always start as yourself.
      try { localStorage.removeItem(LS_KEY); } catch { /* */ }
    }).catch(() => { /* */ });
  }, []);

  useEffect(() => { refreshOrgs(); }, [refreshOrgs, uid]);

  const [revertsAt, setRevertsAt] = useState<number | null>(null);
  const setActiveOrg = useCallback((org: Organization | null) => {
    setActiveOrgState(org);
    setRevertsAt(org ? Date.now() + POST_AS_WINDOW_MS : null);
  }, []);
  const keepAlive = useCallback(() => {
    setRevertsAt(r => (r === null ? r : Math.max(r, Date.now() + POST_AS_WINDOW_MS)));
  }, []);
  const consumeOneShot = useCallback(() => { setActiveOrgState(null); setRevertsAt(null); }, []);

  // The safety net: forget to switch back and it happens on its own.
  useEffect(() => {
    if (revertsAt === null) return;
    const t = window.setTimeout(() => { setActiveOrgState(null); setRevertsAt(null); }, Math.max(0, revertsAt - Date.now()));
    return () => window.clearTimeout(t);
  }, [revertsAt]);

  return (
    <ActiveIdentityContext.Provider value={{ myOrgs, myMemberships, activeOrg, setActiveOrg, revertsAt, keepAlive, consumeOneShot, refreshOrgs, myWorkplaces }}>
      {children}
      {/* ?bizJoin=CODE — a team member accepting a staff seat with their own account. */}
      <StaffJoinGateway onJoined={refreshOrgs} />
    </ActiveIdentityContext.Provider>
  );
};

export function useActiveIdentity(): ActiveIdentityContextType {
  const ctx = useContext(ActiveIdentityContext);
  if (!ctx) throw new Error('useActiveIdentity must be used inside <ActiveIdentityProvider>');
  return ctx;
}

/** "Work" rows for the businesses you staff: one tap opens that business's dashboard in Staff view. */
export const WorkplacesMenuSection: React.FC<{ onPicked?: () => void; className?: string }> = ({ onPicked, className = '' }) => {
  const ctx = useContext(ActiveIdentityContext);
  const places = ctx?.myWorkplaces ?? [];
  const uid = auth.currentUser?.uid;
  if (!places.length) return null;
  return (
    <div className={className}>
      <div className="px-2.5 pt-2 pb-1 text-[11px] font-semibold text-white/40">Work</div>
      {places.map(p => {
        const seat = uid ? p.staffSeats?.[uid] : undefined;
        return (
          <button key={p.id} onClick={() => { onPicked?.(); openBusinessWorkspace(p.id); }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-white/5">
            <span className="w-6 h-7 rounded-md overflow-hidden bg-white/10 grid place-items-center text-[11px] font-bold shrink-0"
              style={{ boxShadow: '0 0 0 1.5px #FF8C00, 0 0 0 3px rgba(212,0,85,0.35)' }}>
              {p.logoUrl ? <img src={p.logoUrl} alt="" className="w-full h-full object-cover" /> : (p.businessName || 'B')[0]}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-white truncate">{p.businessName}</span>
              <span className="block text-[11px] text-white/50 truncate">{seat?.roleLabel || (seat?.role === 'MANAGER' ? 'Manager' : 'Team member')}</span>
            </span>
            <span className="ml-auto text-[11px] font-semibold text-[#FF8C00] shrink-0">Work</span>
          </button>
        );
      })}
    </div>
  );
};

/** Compact "Posting as …" control. Renders nothing if the user runs no orgs. */
/** `compact`: for a composer header — no "Posting as" prefix, shorter countdown, room for Post beside it. */
export const IdentitySwitcher: React.FC<{ selfName?: string; selfPhoto?: string; compact?: boolean }> = ({ selfName, selfPhoto, compact = false }) => {
  const { myOrgs, myMemberships, activeOrg, setActiveOrg, myWorkplaces, revertsAt } = useActiveIdentity();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (revertsAt === null) return;
    const i = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(i);
  }, [revertsAt]);
  const secsLeft = revertsAt ? Math.max(0, Math.ceil((revertsAt - now) / 1000)) : 0;
  const uid = auth.currentUser?.uid;
  if (myOrgs.length === 0 && myWorkplaces.length === 0) return null;

  const membershipFor = (orgId: string) => myMemberships.find(m => m.orgId === orgId);
  // An "employee identity" = an org you belong to but don't own (you act under a role/badge).
  const isEmployeeIdentity = (o: Organization) => {
    const m = membershipFor(o.id);
    return !!m && (m.isEmployee || (m.role !== 'OWNER' && o.creatorId !== uid));
  };
  const roleLabel = (o: Organization) => {
    const m = membershipFor(o.id);
    if (!m) return o.orgType;
    const def = (o.roleDefs || []).find(r => r.key === m.roleKey);
    return def?.label || m.title || m.role;
  };

  const activeIsEmployee = activeOrg ? isEmployeeIdentity(activeOrg) : false;
  const label = activeOrg ? (activeIsEmployee ? `${activeOrg.name} · ${roleLabel(activeOrg)}` : activeOrg.name) : (selfName || 'You');
  const photo = activeOrg ? activeOrg.logoUrl : selfPhoto;

  return (
    <div style={{ position: 'relative', display: compact ? 'flex' : 'inline-block', alignItems: 'center', minWidth: 0, maxWidth: '100%' }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-label={`Posting as ${label}. Change who you post as`}
        className={`flex items-center gap-2 ${compact ? 'min-w-0 h-9 pl-1 pr-2.5' : 'px-3 py-1.5'} rounded-full border transition-all ${activeOrg ? 'pj-posting-as-pill' : 'bg-white/5 border-white/10 hover:bg-white/10'}`}>
        <span className={`${compact ? "w-7 h-7" : "w-5 h-5"} rounded-full overflow-hidden bg-white/10 shrink-0 grid place-items-center text-[8px] font-black`}>
          {photo ? <img src={photo} alt="" className="w-full h-full object-cover" /> : (label[0] || '?')}
        </span>
        {compact
          ? <span className={`text-[12px] font-bold truncate min-w-0 ${activeOrg ? 'text-[#7FF6FF]' : 'text-white'}`}>{activeOrg ? label : (selfName || 'You')}</span>
          : <span className={`text-[10px] font-black uppercase tracking-widest truncate max-w-[52vw] ${activeOrg ? 'text-[#7FF6FF]' : 'text-white/80'}`}>Posting as {label}</span>}
        {activeOrg && (
          <span className="text-[9px] font-mono tabular-nums text-[#7FF6FF]/80 shrink-0" title="Switches back to you after one post, or when this runs out">
            {compact ? '' : '1 post · '}{Math.floor(secsLeft / 60)}:{String(secsLeft % 60).padStart(2, '0')}
          </span>
        )}
        <span className="text-white/50 text-[8px]">▾</span>
      </button>
      {activeOrg && (
        <button type="button" onClick={() => setActiveOrg(null)}
          className={`ml-1.5 align-middle shrink-0 text-white/70 hover:text-white underline underline-offset-2 ${compact ? 'text-[11px] font-bold' : 'text-[9px] font-black uppercase tracking-widest'}`}>
          {compact ? <span aria-label="Back to me">Me</span> : 'Back to me'}
        </button>
      )}
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute z-50 mt-2 left-0 w-56 bg-[#0c0c0f] border border-white/10 rounded-2xl shadow-2xl p-1.5">
            <button onClick={() => { setActiveOrg(null); setOpen(false); }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left ${!activeOrg ? 'bg-white/10' : 'hover:bg-white/5'}`}>
              <span className="w-6 h-6 rounded-full overflow-hidden bg-white/10 grid place-items-center text-[9px] font-black">{selfPhoto ? <img src={selfPhoto} alt="" className="w-full h-full object-cover" /> : (selfName?.[0] || 'Y')}</span>
              <span className="text-[11px] font-bold text-white">{selfName || 'You'}</span>
            </button>
            {myOrgs.map(o => {
              const employee = isEmployeeIdentity(o);
              return (
                <button key={o.id} onClick={() => { setActiveOrg(o); setOpen(false); }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left ${activeOrg?.id === o.id ? 'bg-white/10' : 'hover:bg-white/5'}`}>
                  {/* Employees show a rectangular work-badge avatar with a blue/yellow ring. */}
                  <span
                    className={`${employee ? 'w-6 h-7 rounded-md' : 'w-6 h-6 rounded-full'} overflow-hidden bg-white/10 grid place-items-center text-[9px] font-black shrink-0`}
                    style={employee ? { boxShadow: '0 0 0 1.5px #0070FF, 0 0 0 3px #FFD40055' } : undefined}
                  >
                    {o.logoUrl ? <img src={o.logoUrl} alt="" className="w-full h-full object-cover" /> : o.name[0]}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold text-white truncate">{o.name}</span>
                    {employee && <span className="block text-[8px] font-black uppercase tracking-widest text-[#FFD400]/80 truncate">{roleLabel(o)} · Badge</span>}
                  </span>
                  <span className="ml-auto text-[7px] font-black uppercase tracking-widest text-small-orange/70 shrink-0">{employee ? 'WORK' : o.orgType}</span>
                </button>
              );
            })}
            <WorkplacesMenuSection onPicked={() => setOpen(false)} className="mt-1 pt-1 border-t border-white/10" />
          </div>
        </>
      )}
    </div>
  );
};
