import { backgroundMediaTab } from '@model/media';
import { tabTitle } from '@model/selectors';
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { bridge, send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser } from '../common/state';
import './MediaBar.css';

/**
 * A small player for a tab that is playing somewhere you are not looking:
 * what it is, pause or resume, mute, and a way back to it. It is there only
 * while there is such a tab, above the sidebar's footer.
 */
export function MediaBar() {
  const tab = useBrowser((state) => backgroundMediaTab(state, bridge.windowId));
  if (!tab) return null;

  const playing = tab.media === 'playing';
  const title = tabTitle(tab);

  return (
    <section className="media-bar squircle no-drag" aria-label="Playing in another tab">
      <button
        type="button"
        className="media-bar-tab"
        title={`Go to ${title}`}
        aria-label={`Go to ${title}`}
        onClick={() => send('tabs.activate', tab.id)}
      >
        <Favicon icon={tab.favicon} profileId={tab.profileId} pageUrl={tab.url} />
        <span className="media-bar-title">{title}</span>
      </button>
      <button
        type="button"
        className="media-bar-button"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => send('tabs.toggleMedia', tab.id)}
      >
        {playing ? <Pause /> : <Play />}
      </button>
      <button
        type="button"
        className="media-bar-button"
        aria-label={tab.muted ? 'Unmute' : 'Mute'}
        onClick={() => send('tabs.setMuted', tab.id, !tab.muted)}
      >
        {tab.muted ? <VolumeX /> : <Volume2 />}
      </button>
      <button
        type="button"
        className="media-bar-button media-bar-dismiss"
        aria-label="Hide player"
        onClick={() => send('tabs.dismissMedia', tab.id)}
      >
        <X />
      </button>
    </section>
  );
}
