import React from 'react';
import { FlaskConical, Music2, PanelLeft, Image as ImageIcon } from 'lucide-react';
import { useChoraNext } from '../../hooks/useChoraNext';
import { useShellNext } from '../../hooks/useShellNext';
import { nativeShellAvailable } from '../../services/nativeShell';
import { getPlatformInfo } from '../../hooks/usePlatform';
import NativeShellSwitch from '../NativeShellSwitch';
import EarlyAccessNotice from '../EarlyAccessNotice';

// Settings → Appearance → Early access & previews.
// Home for everything that used to float over the real UI: the Early Access notice, the
// "new look / classic" switches for Chora and the navigation, the Android native-app hand-off,
// and the new-user profile tip. Each switch is per-device, same as before.

const Row: React.FC<{
  icon: React.ReactNode; title: string; desc: string; on: boolean; onChange: (v: boolean) => void;
}> = ({ icon, title, desc, on, onChange }) => (
  <label className="w-full flex items-center gap-3 pl-3.5 pr-4 py-3 min-h-[60px] cursor-pointer active:bg-white/[0.04]">
    <span className="w-9 h-9 rounded-xl bg-white/[0.06] flex items-center justify-center shrink-0 text-white/80">{icon}</span>
    <span className="flex-1 min-w-0">
      <span className="block text-[15px] font-medium text-white">{title}</span>
      <span className="block text-xs text-white/45 leading-snug">{desc}</span>
    </span>
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={title}
      onClick={() => onChange(!on)}
      className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${on ? 'bg-gradient-to-r from-[#8B5CF6] to-[#D946EF]' : 'bg-white/15'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  </label>
);

const EarlyAccessPanel: React.FC = () => {
  const chora = useChoraNext();
  const shell = useShellNext();
  const isTV = getPlatformInfo().isTV;

  return (
    <div className="space-y-6 max-w-2xl">
      <EarlyAccessNotice variant="card" />

      {!isTV && (
        <section>
          <div className="px-2 mb-2 text-[11px] font-black uppercase tracking-[0.2em] text-white/30">Preview looks</div>
          <div className="rounded-3xl bg-white/[0.03] border border-white/8 overflow-hidden divide-y divide-white/[0.06]">
            <Row
              icon={<Music2 size={17} />}
              title="New Chora look"
              desc="The Listening Room music skin with the Gatefold album viewer. Off = classic Chora."
              on={chora.enabled}
              onChange={chora.setEnabled}
            />
            <Row
              icon={<PanelLeft size={17} />}
              title="New navigation"
              desc="Command Split sidebar on desktop and tablet. Off = classic sidebar."
              on={shell.enabled}
              onChange={shell.setEnabled}
            />
            {nativeShellAvailable() && <NativeShellSwitch variant="row" />}
          </div>
          <p className="px-2 mt-2 text-[11px] text-white/35">These are saved on this device only.</p>
        </section>
      )}

      <section className="rounded-3xl bg-white/[0.03] border border-white/8 p-4 flex items-start gap-3">
        <span className="w-9 h-9 rounded-xl bg-white/[0.06] flex items-center justify-center shrink-0 text-white/80"><ImageIcon size={17} /></span>
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-white">New here? Make your page yours</p>
          <p className="text-xs text-white/50 leading-snug mt-0.5">
            Add a background image or video to your profile in Appearance → Theme &amp; background.
          </p>
        </div>
      </section>

      <p className="flex items-center gap-2 px-2 text-[11px] text-white/35">
        <FlaskConical size={13} /> Found something broken? Use Feedback in the menu. It goes straight to the team.
      </p>
    </div>
  );
};

export default EarlyAccessPanel;
