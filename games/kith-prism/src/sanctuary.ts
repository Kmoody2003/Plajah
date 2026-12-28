// games/kith-prism/src/sanctuary.ts
//
// Persistent Kith Sanctuary collection, Companion Perk loadout, and modal gallery UI
// powered by canonical Kith catalog portraits & bios from components/kithParty/catalog.ts.

import { CHARACTERS, characterById, portrait } from '../../../components/kithParty/catalog';
import { ALL_KITH_IDS, KITH_PERKS, type KithId } from '../../../playkit/physics/kithPrism';

const STORAGE_KEY = 'plajah.kithPrism.sanctuary.v1';

export interface SanctuaryProfile {
  rescuedKith: KithId[];
  equippedKith: KithId | null;
  unlockedStage: number;
  bestScoreCampaign: number;
  bestScoreEndless: number;
  bestWaveEndless: number;
  totalRescues: number;
  muted: boolean;
  musicEnabled: boolean;
}

const DEFAULT_PROFILE: SanctuaryProfile = {
  rescuedKith: [],
  equippedKith: null,
  unlockedStage: 0,
  bestScoreCampaign: 0,
  bestScoreEndless: 0,
  bestWaveEndless: 1,
  totalRescues: 0,
  muted: false,
  musicEnabled: true,
};

export function loadSanctuary(): SanctuaryProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE, rescuedKith: [] };
    const parsed = JSON.parse(raw) as Partial<SanctuaryProfile>;
    const validRescued = Array.isArray(parsed.rescuedKith)
      ? parsed.rescuedKith.filter((id): id is KithId => ALL_KITH_IDS.includes(id as KithId))
      : [];
    const eq =
      parsed.equippedKith && validRescued.includes(parsed.equippedKith)
        ? parsed.equippedKith
        : validRescued[0] ?? null;
    return {
      rescuedKith: Array.from(new Set(validRescued)),
      equippedKith: eq,
      unlockedStage: Math.max(0, Math.min(7, Number(parsed.unlockedStage) || 0)),
      bestScoreCampaign: Math.max(0, Number(parsed.bestScoreCampaign) || 0),
      bestScoreEndless: Math.max(0, Number(parsed.bestScoreEndless) || 0),
      bestWaveEndless: Math.max(1, Number(parsed.bestWaveEndless) || 1),
      totalRescues: Math.max(0, Number(parsed.totalRescues) || 0),
      muted: Boolean(parsed.muted),
      musicEnabled: parsed.musicEnabled !== false,
    };
  } catch {
    return { ...DEFAULT_PROFILE, rescuedKith: [] };
  }
}

export function saveSanctuary(profile: SanctuaryProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Private browsing or quota full
  }
}

export function recordKithRescue(profile: SanctuaryProfile, kithId: KithId): boolean {
  const isNew = !profile.rescuedKith.includes(kithId);
  if (isNew) {
    profile.rescuedKith.push(kithId);
    if (!profile.equippedKith) {
      profile.equippedKith = kithId;
    }
  }
  profile.totalRescues += 1;
  saveSanctuary(profile);
  return isNew;
}

export function renderSanctuaryModal(
  container: HTMLElement,
  profile: SanctuaryProfile,
  onEquip: (kithId: KithId | null) => void,
  onClose: () => void,
): void {
  const count = profile.rescuedKith.length;
  const cards = CHARACTERS.map((c) => {
    const id = c.id as KithId;
    const rescued = profile.rescuedKith.includes(id);
    const equipped = profile.equippedKith === id;
    const perk = KITH_PERKS[id];
    const imgSrc = portrait(c);

    return `
      <div class="sanc-card ${rescued ? 'is-rescued' : 'is-locked'} ${equipped ? 'is-equipped' : ''}" data-kith="${id}" style="--k-color:${c.color};--k-accent:${c.accent}">
        <div class="sanc-art">
          <img src="${imgSrc}" alt="${c.name}" loading="lazy" />
          <span class="sanc-mark">${c.mark}</span>
          ${equipped ? '<span class="sanc-badge">ACTIVE</span>' : rescued ? '<span class="sanc-badge rescued">RESCUED</span>' : '<span class="sanc-badge locked">CAGED</span>'}
        </div>
        <div class="sanc-info">
          <div class="sanc-name">${c.name} <small>${c.title}</small></div>
          <div class="sanc-perk-title">✦ ${perk.perkTitle}</div>
          <p class="sanc-perk-desc">${perk.description}</p>
        </div>
        <div class="sanc-actions">
          ${
            rescued
              ? `<button class="prism-btn ${equipped ? 'btn-active' : 'btn-primary'} sanc-equip" data-equip="${id}">${equipped ? 'Equipped Companion' : 'Equip Companion'}</button>`
              : `<div class="sanc-hint">Rescue in Campaign or Endless</div>`
          }
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="modal-card sanctuary-card">
      <div class="modal-head">
        <div>
          <h2>✦ Kith Sanctuary</h2>
          <p class="modal-sub">${count} / ${CHARACTERS.length} Canonical Kith Rescued · Equip any freed Kith for their passive Prism Perk!</p>
        </div>
        <button class="prism-btn icon-close" id="closeSanctuary" aria-label="Close Sanctuary">✕</button>
      </div>
      <div class="sanc-stats">
        <span>Total Escapes: <b>${profile.totalRescues}</b></span>
        <span>Best Campaign: <b>${profile.bestScoreCampaign.toLocaleString()}</b></span>
        <span>Best Endless: <b>${profile.bestScoreEndless.toLocaleString()}</b> (Wave ${profile.bestWaveEndless})</span>
      </div>
      <div class="sanc-grid">${cards}</div>
    </div>
  `;

  container.querySelector('#closeSanctuary')?.addEventListener('click', onClose);
  container.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.equip as KithId;
      profile.equippedKith = profile.equippedKith === id ? null : id;
      saveSanctuary(profile);
      onEquip(profile.equippedKith);
      renderSanctuaryModal(container, profile, onEquip, onClose);
    });
  });
}

export function getEquippedBadgeHtml(profile: SanctuaryProfile): string {
  if (!profile.equippedKith) {
    return `<span class="eq-pill empty">✦ Sanctuary <b>${profile.rescuedKith.length}/10</b></span>`;
  }
  const c = characterById(profile.equippedKith);
  const perk = KITH_PERKS[profile.equippedKith];
  return `
    <span class="eq-pill" style="--k-accent:${c.accent}">
      <img src="${portrait(c)}" alt="${c.name}" />
      <span><b>${c.name}</b> · ${perk.perkTitle} (${profile.rescuedKith.length}/10)</span>
    </span>
  `;
}
