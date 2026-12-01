import React, { useEffect, useState } from 'react';
import { MonitorSmartphone, Music2, Video, Film, MonitorPlay, Clapperboard, FileText, BookOpen } from 'lucide-react';
import {
  THEME_APPS, getOverallChoice, setOverallChoice, getAppPrefs, setAppPref, effectiveAppPref,
  subscribeThemePrefs, type AppId, type AppPref, type OverallChoice,
} from '../../services/theme/themePrefs';
import { updateUserProfile } from '../../services/backendService';

// Settings → Appearance: "Match my device" for the overall look, and a look per app
// (Chora, Reello, Cinema, Stage, Fabula, Tela, Lorea) that can differ from the overall theme.
// Saved on this device and to the account so it follows the person everywhere.

const ICONS: Record<AppId, React.ComponentType<{ size?: number }>> = {
  chora: Music2, reello: Video, cinema: Film, stage: MonitorPlay, fabula: Clapperboard, tela: FileText, lorea: BookOpen,
};
const OPTIONS: { id: AppPref; label: string }[] = [
  { id: 'follow', label: 'Overall' }, { id: 'auto', label: 'Auto' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' },
];

export function useThemePrefs() {
  const [, tick] = useState(0);
  useEffect(() => subscribeThemePrefs(() => tick(t => t + 1)), []);
  return { overall: getOverallChoice(), prefs: getAppPrefs() };
}

const AppThemeSettings: React.FC<{
  uid?: string;
  uiSettings?: Record<string, any>;
  /** Called when the person turns "Match my device" off — re-applies their manual theme pick. */
  onManualTheme?: (t: Exclude<OverallChoice, 'AUTO'>) => void;
}> = ({ uid, uiSettings, onManualTheme }) => {
  const { overall, prefs } = useThemePrefs();
  const isAuto = overall === 'AUTO';

  const persist = (patch: Record<string, any>) => {
    if (!uid) return;
    updateUserProfile(uid, { uiSettings: { ...(uiSettings || {}), ...patch } } as any).catch(() => {});
  };

  const toggleAuto = () => {
    if (isAuto) {
      const back = (uiSettings?.lastTheme && uiSettings.lastTheme !== 'BIG_SCREEN') ? uiSettings.lastTheme : 'PLAJAH';
      if (onManualTheme) onManualTheme(back); else setOverallChoice(back);
      persist({ themeMode: 'manual', lastTheme: back });
    } else {
      setOverallChoice('AUTO');
      persist({ themeMode: 'auto' });
    }
  };

  const pick = (id: AppId, pref: AppPref) => {
    setAppPref(id, pref);
    persist({ appThemes: { ...getAppPrefs() } });
  };

  return (
    <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5 space-y-6">
      <div className="flex items-center gap-4">
        <span className="w-10 h-10 rounded-2xl bg-white/[0.06] flex items-center justify-center shrink-0 text-white/80"><MonitorSmartphone size={18} /></span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-white">Match my device</p>
          <p className="text-xs text-white/50 leading-snug">Light when your phone or computer is in light mode, dark when it's dark. Off = use the theme you pick above.</p>
        </div>
        <button
          type="button" role="switch" aria-checked={isAuto} aria-label="Match my device" onClick={toggleAuto}
          className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${isAuto ? 'bg-gradient-to-r from-[#8B5CF6] to-[#D946EF]' : 'bg-white/15'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${isAuto ? 'translate-x-5' : ''}`} />
        </button>
      </div>

      <div>
        <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-1">Theme per app</h3>
        <p className="text-xs text-white/50 mb-4">
          Give any app its own look. "Overall" follows your main theme.
          {isAuto ? ' While Match my device is on, media apps start in Dark so art and video stand out.' : ''}
        </p>
        <div className="rounded-3xl border border-white/8 overflow-hidden divide-y divide-white/[0.06]">
          {THEME_APPS.map(app => {
            const Icon = ICONS[app.id];
            const current = effectiveAppPref(app.id, overall, prefs);
            return (
              <div key={app.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="w-8 h-8 rounded-xl bg-white/[0.06] flex items-center justify-center shrink-0 text-white/80"><Icon size={15} /></span>
                <span className="flex-1 min-w-[5rem] text-[15px] font-medium text-white">{app.label}</span>
                <div role="radiogroup" aria-label={`${app.label} theme`} className="flex shrink-0 rounded-full bg-white/[0.06] p-0.5">
                  {OPTIONS.map(o => (
                    <button
                      key={o.id} type="button" role="radio" aria-checked={current === o.id}
                      onClick={() => pick(app.id, o.id)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors ${current === o.id ? 'bg-white text-black' : 'text-white/55 hover:text-white'}`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default AppThemeSettings;
