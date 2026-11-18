import { activeTab } from '@model/selectors';
import { UBLOCK_ORIGIN_ID } from '@model/types';
import { displayHost, isWebUrl } from '@model/url';
import { BookOpen, Camera, Mic, PanelTopClose, ShieldCheck, ShieldOff, Star } from 'lucide-react';
import { bridge, send } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import { ExtensionsInField } from './ExtensionBar';
import './AddressField.css';

/**
 * The address field in the sidebar. It shows only the site — the full URL
 * appears, editable, in the command bar when the field is clicked. The star
 * says whether the page is bookmarked and bookmarks or unbookmarks it; the
 * shield at the end shows whether the content blocker is at work on the
 * site, and opens the menu that switches it and shows the site's permissions.
 * Last come the extensions: the button of the only one, or a puzzle piece
 * that lists them all.
 */
export function AddressField() {
  const url = useBrowser((state) => activeTab(state, bridge.windowId)?.url ?? '');
  const blocked = useBrowser((state) => activeTab(state, bridge.windowId)?.blockedCount ?? 0);
  // Switched off among the extensions, the blocker has no button.
  const blocker = useWindow((window) =>
    window.extensionButtons.some((button) => button.id === UBLOCK_ORIGIN_ID),
  );
  const shielded =
    useBrowser((state) => activeTab(state, bridge.windowId)?.blocking ?? true) && blocker;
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
      {isWebUrl(url) && (
        <button
          type="button"
          className="address-field-site"
          aria-label="Site settings"
          title={
            shielded
              ? blocked > 0
                ? `${blocked} blocked on this page`
                : 'Ads and trackers are blocked on this site'
              : blocker
                ? 'Blocking is off for this site'
                : 'uBlock Origin is switched off'
          }
          data-off={!shielded || undefined}
          onClick={() => send('site.showMenu')}
        >
          {shielded ? <ShieldCheck /> : <ShieldOff />}
          {shielded && blocked > 0 && <span>{blocked > 99 ? '99+' : blocked}</span>}
        </button>
      )}
      <ExtensionsInField />
    </div>
  );
}
