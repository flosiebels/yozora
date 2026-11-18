import { activeTab } from '@model/selectors';
import { displayHost, isWebUrl } from '@model/url';
import { BookOpen, Camera, Lock, Mic, PanelTopClose, Star } from 'lucide-react';
import { bridge, send } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import { ExtensionsInField } from './ExtensionBar';
import './AddressField.css';

/**
 * The closed lock's own drawing, with its shackle swung over to the left on
 * its left leg. The body is where the closed lock's is; the shackle reaches
 * out of the picture's square, which is why it is not cut off there.
 */
function LockSwungOpen() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ overflow: 'visible' }}
    >
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 0-10 0v4" />
    </svg>
  );
}

/**
 * The address field in the sidebar. It shows only the site — the full URL
 * appears, editable, in the command bar when the field is clicked. The star
 * says whether the page is bookmarked and bookmarks or unbookmarks it. The
 * lock before the site opens the browser's own bubble about the site: how it is connected
 * to, and what it has been allowed. It is open for a page that was fetched
 * unencrypted; closed says only that the address is an encrypted one. At
 * the end come the extensions: the button of the only one, or a puzzle piece
 * that lists them all. The content blocker is one of them.
 */
export function AddressField() {
  const url = useBrowser((state) => activeTab(state, bridge.windowId)?.url ?? '');
  const editing = useBrowser(
    (state) => state.windows[bridge.windowId]?.commandBar?.mode === 'edit-url',
  );
  const bookmarked = useBrowser((state) => activeTab(state, bridge.windowId)?.bookmarked ?? false);
  const readable = useBrowser((state) => activeTab(state, bridge.windowId)?.readable ?? false);
  const reading = useBrowser((state) => activeTab(state, bridge.windowId)?.reading ?? false);
  // A private window keeps no bookmarks, so it offers no star.
  const keepsBookmarks = useBrowser((state) => {
    const profileId = activeTab(state, bridge.windowId)?.profileId;
    return profileId !== undefined && !state.profiles[profileId]?.ephemeral;
  });
  const host = displayHost(url);
  // What an address bar shows about the page: only what is out of the ordinary.
  const indicators = useWindow((window) => window.indicators);

  return (
    <div className="address-field squircle no-drag" data-editing={editing || undefined}>
      {isWebUrl(url) && (
        <button
          type="button"
          className="address-field-star address-field-lock"
          aria-label="Connection and permissions"
          title={
            url.startsWith('https://')
              ? 'Connection and permissions'
              : 'Not encrypted. Connection and permissions'
          }
          data-insecure={!url.startsWith('https://') || undefined}
          onClick={() => send('site.showInfo')}
        >
          {url.startsWith('https://') ? <Lock /> : <LockSwungOpen />}
        </button>
      )}
      <button
        type="button"
        className="address-field-text"
        onClick={() => send('window.openCommandBar', 'edit-url')}
      >
        {host ? (
          <span className="address-field-host">{host}</span>
        ) : (
          <span className="address-field-placeholder">Search or enter address…</span>
        )}
      </button>
      {/* Not "other than 100 percent": the size pages are usually shown at
          is the user's to set, and the button puts the page back to that. */}
      {indicators.zoomed && (
        <button
          type="button"
          className="address-field-star"
          aria-label={`Shown at ${indicators.zoom} percent. Back to your usual size`}
          title="Back to your usual size (⌘0)"
          onClick={() => send('actions.run', 'page.zoomReset')}
        >
          <span>{indicators.zoom}%</span>
        </button>
      )}
      {(indicators.camera || indicators.microphone) && (
        <button
          type="button"
          className="address-field-star"
          data-live
          aria-label={
            indicators.camera && indicators.microphone
              ? 'This page is using your camera and microphone'
              : indicators.camera
                ? 'This page is using your camera'
                : 'This page is using your microphone'
          }
          title={
            indicators.camera && indicators.microphone
              ? 'This page is using your camera and microphone'
              : indicators.camera
                ? 'This page is using your camera'
                : 'This page is using your microphone'
          }
          onClick={() => send('site.showInfo')}
        >
          {indicators.camera ? <Camera /> : <Mic />}
        </button>
      )}
      {indicators.popupsBlocked && (
        <button
          type="button"
          className="address-field-star"
          aria-label="Pop-ups were blocked on this page. Show them"
          title="Pop-ups were blocked on this page: open one, or allow them for this site"
          onClick={() => send('site.showBlockedPopups')}
        >
          <PanelTopClose />
        </button>
      )}
      {isWebUrl(url) && (readable || reading) && (
        <button
          type="button"
          className="address-field-star"
          aria-label={reading ? 'Leave reader view' : 'Reader view'}
          aria-pressed={reading}
          title={reading ? 'Back to the page (⌥⌘R)' : 'Read this without the page around it (⌥⌘R)'}
          onClick={() => send('actions.run', 'page.reader')}
        >
          <BookOpen />
        </button>
      )}
      {isWebUrl(url) && keepsBookmarks && (
        <button
          type="button"
          className="address-field-star"
          aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
          aria-pressed={bookmarked}
          title={bookmarked ? 'Remove bookmark (⇧⌘D)' : 'Bookmark this page (⇧⌘D)'}
          onClick={() => send('actions.run', 'bookmarks.toggle')}
        >
          <Star />
        </button>
      )}
      <ExtensionsInField />
    </div>
  );
}
