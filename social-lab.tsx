// Social lab: the real FeedView in a height-bounded shell, reading the live feed.
//   /social-lab.html           signed out
//   /social-lab.html?user=1    with a stand-in viewer, to show the composer and signed-in menus
import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import FeedView from './components/FeedView';
import { FediverseProvider } from './contexts/FediverseContext';
import { GlobalPlayerProvider } from './contexts/GlobalPlayerContext';
import { ActiveIdentityProvider } from './contexts/ActiveIdentityContext';
import BackToSocial from './components/feed/BackToSocial';
import { OPEN_EXPERIENCE_EVENT } from './services/social/launch';
import { experienceView } from './src/lib/launchTarget';

const signedIn = new URLSearchParams(location.search).has('user');
const viewer: any = signedIn ? { uid: 'social-lab-viewer', displayName: 'Lab Viewer', photoURL: '' } : null;

// Stand-in for App's routing: launches from Social land on a placeholder "app" screen,
// so the whole trip (door → app → Back to Social → same scroll spot) can be walked here.
const LAUNCH_EVENTS = [OPEN_EXPERIENCE_EVENT, 'NAVIGATE', 'plajah:open-movie', 'plajah:open-book', 'reello:open-uploader', 'plajah:openTela'];
const Lab: React.FC = () => {
  const [opened, setOpened] = React.useState<string | null>(null);
  React.useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail ?? {};
      const what = e.type === OPEN_EXPERIENCE_EVENT ? `${experienceView(d.slug)} (slug ${d.slug})` : `${e.type} ${JSON.stringify(d)}`;
      (window as any).__labLaunches = [...((window as any).__labLaunches || []), what];
      setOpened(o => (o ? `${o}  +  ${what}` : what));
    };
    LAUNCH_EVENTS.forEach(n => window.addEventListener(n, on));
    return () => LAUNCH_EVENTS.forEach(n => window.removeEventListener(n, on));
  }, []);
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {opened
        ? <div data-lab-app style={{ flex: 1, display: 'grid', placeContent: 'center', gap: 8, color: '#fff', textAlign: 'center', font: '500 15px system-ui' }}><b style={{ fontSize: 22 }}>App screen</b><code>{opened}</code></div>
        : <FeedView onBack={() => {}} currentUser={viewer} onVisitUser={() => {}} />}
      <BackToSocial onSocial={!opened} onBack={() => setOpened(null)} />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <GlobalPlayerProvider>
    <FediverseProvider>
      <ActiveIdentityProvider>
        <Lab />
      </ActiveIdentityProvider>
    </FediverseProvider>
  </GlobalPlayerProvider>,
);
