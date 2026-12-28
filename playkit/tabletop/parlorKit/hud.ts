// Shared Blue Lantern HUD, setup dialog, How to Play, Challenges, Locker, and post-match summary.

import {
  CLUB_REGULARS,
  equipLockerItem,
  loadProgress,
  totalStars,
  type ChallengeSpec,
  type LockerItem,
  type ParlorProgress,
  type RegularId,
} from './opponents';

export interface ModeChoice {
  id: string;
  label: string;
}

export interface HudConfig {
  gameKey: string;
  title: string;
  subtitle: string;
  modes: ModeChoice[];
  defaultMode: string;
  targetOptions?: Array<{ value: number; label: string }>;
  defaultTarget?: number;
  allowLocalTwoPlayer?: boolean;
  controlsHelp: Array<[string, string]>;
  rulesHelp: string[];
  challenges: ChallengeSpec[];
  lockerItems: LockerItem[];
  cameraLabels: string[];
}

export interface MatchSelection {
  mode: string;
  foe: RegularId | 'friend' | 'solo';
  target: number;
  challengeId?: string;
}

export interface ScoreDisplay {
  leftName: string;
  leftSub?: string;
  leftScore: string | number;
  rightName: string;
  rightSub?: string;
  rightScore: string | number;
  rightPortrait?: string;
  centerLabel?: string;
  activeSide?: 0 | 1 | null;
}

export class ParlorHud {
  readonly topBar = document.createElement('div');
  readonly scoreBar = document.createElement('div');
  readonly noteEl = document.createElement('div');
  readonly veilEl = document.createElement('div');
  readonly cardWrap = document.createElement('div');

  private camBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private menuBtn!: HTMLButtonElement;
  private howBtn!: HTMLButtonElement;
  private noteTimer = 0;
  private pick: MatchSelection;
  private camIndex = 0;
  private act: (key: string) => void = () => {};

  constructor(
    readonly host: HTMLElement,
    readonly cfg: HudConfig,
    private handlers: {
      onStart: (sel: MatchSelection) => void;
      onCamera: (index: number) => void;
      onMuteToggle: () => boolean;
      onEquip?: (item: LockerItem) => void;
    },
  ) {
    this.pick = {
      mode: cfg.defaultMode,
      foe: 'junie',
      target: cfg.defaultTarget ?? cfg.targetOptions?.[0]?.value ?? 1,
    };

    this.topBar.className = 'top';
    this.topBar.innerHTML = `
      <div>
        <button class="pill" id="pk-menu">Match</button>
        <button class="pill" id="pk-how">How to play</button>
      </div>
      <div>
        <button class="pill" id="pk-cam">View: ${cfg.cameraLabels[0] ?? 'table'}</button>
        <button class="pill" id="pk-mute" aria-pressed="false">Mute</button>
      </div>
    `;

    this.scoreBar.className = 'score';
    this.scoreBar.hidden = true;
    this.noteEl.className = 'note';
    this.noteEl.setAttribute('role', 'status');
    this.veilEl.className = 'veil';
    this.veilEl.textContent = `Setting up ${cfg.title}…`;
    this.cardWrap.className = 'cardwrap';
    this.cardWrap.hidden = true;

    host.append(this.topBar, this.scoreBar, this.noteEl, this.cardWrap, this.veilEl);

    this.menuBtn = this.topBar.querySelector('#pk-menu')!;
    this.howBtn = this.topBar.querySelector('#pk-how')!;
    this.camBtn = this.topBar.querySelector('#pk-cam')!;
    this.muteBtn = this.topBar.querySelector('#pk-mute')!;

    this.menuBtn.addEventListener('click', () => this.openSetup(true));
    this.howBtn.addEventListener('click', () => this.openHowTo());
    this.camBtn.addEventListener('click', () => {
      this.camIndex = (this.camIndex + 1) % Math.max(1, cfg.cameraLabels.length);
      this.camBtn.textContent = `View: ${cfg.cameraLabels[this.camIndex]}`;
      handlers.onCamera(this.camIndex);
    });
    this.muteBtn.addEventListener('click', () => {
      const muted = handlers.onMuteToggle();
      this.muteBtn.setAttribute('aria-pressed', String(muted));
      this.muteBtn.textContent = muted ? 'Sound off' : 'Mute';
    });

    this.cardWrap.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-k]');
      if (btn?.dataset.k) this.act(btn.dataset.k);
    });
  }

  get modalOpen(): boolean {
    return !this.cardWrap.hidden;
  }

  ready(): void {
    this.veilEl.classList.add('gone');
  }

  setNote(text: string, ms = 3600): void {
    this.noteEl.textContent = text;
    window.clearTimeout(this.noteTimer);
    if (text && ms > 0) {
      this.noteTimer = window.setTimeout(() => {
        this.noteEl.textContent = '';
      }, ms);
    }
  }

  setScore(s: ScoreDisplay | null): void {
    if (!s) {
      this.scoreBar.hidden = true;
      return;
    }
    this.scoreBar.hidden = false;
    this.scoreBar.innerHTML = `
      <div class="side${s.activeSide === 0 ? ' on' : ''}">
        <b>${s.leftName}</b>
        ${s.leftSub ? `<small>${s.leftSub}</small>` : ''}
      </div>
      <div class="pts">
        <b>${s.leftScore}</b>
        <i>${s.centerLabel ?? '–'}</i>
        <b>${s.rightScore}</b>
      </div>
      <div class="side r${s.activeSide === 1 ? ' on' : ''}">
        ${s.rightPortrait ? `<img src="${s.rightPortrait}" alt="" width="32" height="32">` : ''}
        <b>${s.rightName}</b>
        ${s.rightSub ? `<small>${s.rightSub}</small>` : ''}
      </div>
    `;
  }

  closeModal(): void {
    this.cardWrap.hidden = true;
  }

  showModal(html: string, act: (key: string) => void, big = false): void {
    this.cardWrap.innerHTML = `<div class="card${big ? ' big' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    this.act = act;
    this.cardWrap.hidden = false;
  }

  openSetup(canClose = false): void {
    const draw = () => {
      const p = loadProgress(this.cfg.gameKey);
      const stars = totalStars(p);
      const maxStars = this.cfg.challenges.length * 3;
      const owned = this.cfg.lockerItems.filter((i) => i.unlockedBy(p)).length;
      const modeBtns = this.cfg.modes
        .map(
          (m) =>
            `<button class="pill" data-k="mode:${m.id}" aria-pressed="${this.pick.mode === m.id}">${m.label}</button>`,
        )
        .join('');
      const targetHtml = this.cfg.targetOptions?.length
        ? `<h3>Match length</h3><div class="row">${this.cfg.targetOptions
            .map(
              (t) =>
                `<button class="pill" data-k="target:${t.value}" aria-pressed="${this.pick.target === t.value}">${t.label}</button>`,
            )
            .join('')}</div>`
        : '';

      const foeCards = CLUB_REGULARS.map((r) => {
        const w = p.wins[r.id] ?? 0;
        const l = p.losses[r.id] ?? 0;
        const rec = w + l > 0 ? ` · ${w}–${l}` : '';
        return `<button data-k="foe:${r.id}" aria-pressed="${this.pick.foe === r.id}">
          <img src="${r.portraitUrl}" alt="" width="54" height="54">
          <span><b>${r.name}</b><i>${r.level}${rec}</i><small>${r.about}</small></span>
        </button>`;
      }).join('');

      const friendBtn =
        this.cfg.allowLocalTwoPlayer !== false
          ? `<button class="friend" data-k="foe:friend" aria-pressed="${this.pick.foe === 'friend'}">
              <span><b>Two players (same screen)</b><small>Play head-to-head on this device.</small></span>
            </button>`
          : '';

      this.showModal(
        `
        <header>
          <div><h2>${this.cfg.title}</h2><p class="small">${this.cfg.subtitle}</p></div>
          ${canClose ? `<button class="pill" data-k="close">Resume</button>` : ''}
        </header>
        <div class="pair">
          <button class="tile-btn" data-k="challenges">
            <b>Challenges</b>
            <span>${stars} / ${maxStars} ★ earned</span>
          </button>
          <button class="tile-btn" data-k="locker">
            <b>Locker</b>
            <span>${owned} / ${this.cfg.lockerItems.length} unlocked by play</span>
          </button>
        </div>
        <h3>Mode</h3>
        <div class="row">${modeBtns}</div>
        ${targetHtml}
        <h3>Opponent</h3>
        <div class="foes">${foeCards}${friendBtn}</div>
        <footer>
          <button class="pill" data-k="solo">Solo Practice</button>
          <button class="pill main" data-k="start">Start Match</button>
        </footer>
      `,
        (k) => {
          if (k === 'close') {
            this.closeModal();
            return;
          }
          if (k === 'start') {
            this.closeModal();
            this.handlers.onStart({ ...this.pick, challengeId: undefined });
            return;
          }
          if (k === 'solo') {
            this.closeModal();
            this.handlers.onStart({ ...this.pick, foe: 'solo', challengeId: undefined });
            return;
          }
          if (k === 'challenges') {
            this.openChallenges(() => draw());
            return;
          }
          if (k === 'locker') {
            this.openLocker(() => draw());
            return;
          }
          const [what, val] = k.split(':');
          if (what === 'mode') this.pick.mode = val;
          else if (what === 'foe') this.pick.foe = val as MatchSelection['foe'];
          else if (what === 'target') this.pick.target = Number(val);
          draw();
        },
        true,
      );
    };
    draw();
  }

  openHowTo(): void {
    const controlsRows = this.cfg.controlsHelp
      .map(([k, d]) => `<p><b style="color:#f2c94c">${k}:</b> ${d}</p>`)
      .join('');
    const rulesItems = this.cfg.rulesHelp.map((r) => `<li>${r}</li>`).join('');
    this.showModal(
      `
      <header>
        <h2>How to play ${this.cfg.title}</h2>
        <button class="pill main" data-k="close">Got it</button>
      </header>
      <h3>Controls</h3>
      ${controlsRows}
      <h3>Rules & Scoring</h3>
      <ul style="padding-left:20px;margin:6px 0;line-height:1.5">${rulesItems}</ul>
    `,
      () => this.closeModal(),
    );
  }

  openChallenges(back: () => void): void {
    const p = loadProgress(this.cfg.gameKey);
    const starsHtml = (n: number) =>
      `<span class="stars">${'★'.repeat(n)}<i>${'★'.repeat(3 - n)}</i></span>`;
    const cards = this.cfg.challenges
      .map(
        (c) => `<button class="tile-btn" data-k="go:${c.id}" style="width:100%;flex-direction:row;justify-content:space-between;align-items:center">
        <div><b>${c.title}</b><span>${c.goal}</span></div>
        ${starsHtml(p.stars[c.id] ?? 0)}
      </button>`,
      )
      .join('');
    this.showModal(
      `
      <header>
        <h2>${this.cfg.title} Challenges</h2>
        <button class="pill" data-k="back">Back</button>
      </header>
      <p class="small">Earn three stars on each skill drill to unlock club gear in your Locker.</p>
      <div style="display:grid;gap:8px;margin-top:14px">${cards}</div>
    `,
      (k) => {
        if (k === 'back') back();
        else if (k.startsWith('go:')) {
          this.closeModal();
          this.handlers.onStart({
            ...this.pick,
            foe: 'solo',
            challengeId: k.slice(3),
          });
        }
      },
      true,
    );
  }

  openLocker(back: () => void): void {
    const draw = () => {
      const p: ParlorProgress = loadProgress(this.cfg.gameKey);
      const cards = this.cfg.lockerItems
        .map((item) => {
          const unlocked = item.unlockedBy(p);
          const wornId = p.worn[item.kind] ?? this.cfg.lockerItems.find((x) => x.kind === item.kind)?.id;
          const equipped = wornId === item.id;
          const bg = item.swatchAccent
            ? `linear-gradient(125deg, ${item.swatchColor} 50%, ${item.swatchAccent} 50%)`
            : item.swatchColor;
          return `<button data-k="wear:${item.id}" aria-pressed="${equipped}" class="${unlocked ? '' : 'locked'}">
            <div class="swatch" style="background:${bg}"></div>
            <b>${item.name}</b>
            <small style="color:#cfc7b4;font-size:12px">${unlocked ? item.about : item.needText ?? 'Earn by playing'}</small>
          </button>`;
        })
        .join('');
      this.showModal(
        `
        <header>
          <h2>Club Locker</h2>
          <button class="pill" data-k="back">Back</button>
        </header>
        <p class="small">Earned purely through matches and challenges — cosmetic finishes only.</p>
        <div class="shelf">${cards}</div>
      `,
        (k) => {
          if (k === 'back') {
            back();
            return;
          }
          if (k.startsWith('wear:')) {
            const id = k.slice(5);
            const item = this.cfg.lockerItems.find((x) => x.id === id);
            if (!item || !item.unlockedBy(p)) return;
            equipLockerItem(this.cfg.gameKey, item.kind, item.id);
            this.handlers.onEquip?.(item);
            draw();
          }
        },
        true,
      );
    };
    draw();
  }

  showMatchOver(opts: {
    title: string;
    subtitle: string;
    leftName: string;
    leftScore: number | string;
    rightName: string;
    rightScore: number | string;
    starsEarned?: 0 | 1 | 2 | 3;
    stats?: Array<[string, string | number]>;
    onAgain: () => void;
    onMenu: () => void;
  }): void {
    const starsBlock =
      opts.starsEarned !== undefined
        ? `<div style="text-align:center;font-size:34px;margin:8px 0" class="stars">${'★'.repeat(opts.starsEarned)}<i>${'★'.repeat(3 - opts.starsEarned)}</i></div>`
        : '';
    const statsBlock = opts.stats?.length
      ? `<div style="display:grid;grid-template-columns:1fr auto;gap:6px 14px;margin-top:12px;padding:10px 14px;border-radius:14px;background:rgba(255,255,255,.04)">${opts.stats
          .map(([a, b]) => `<span style="color:#cfc7b4">${a}</span><b>${b}</b>`)
          .join('')}</div>`
      : '';
    this.showModal(
      `
      <h2>${opts.title}</h2>
      <p>${opts.subtitle}</p>
      ${starsBlock}
      <div class="big2">
        <span>${opts.leftName}</span>
        <b>${opts.leftScore}</b>
        <i>–</i>
        <b>${opts.rightScore}</b>
        <span>${opts.rightName}</span>
      </div>
      ${statsBlock}
      <footer>
        <button class="pill" data-k="menu">Change Match</button>
        <button class="pill main" data-k="again">Play Again</button>
      </footer>
    `,
      (k) => {
        this.closeModal();
        if (k === 'again') opts.onAgain();
        else opts.onMenu();
      },
    );
  }
}
