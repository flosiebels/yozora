import { APP_ICONS, APP_ICONS_PICTURE, appIconPlace } from '@model/app-icons';
import { ARCHIVE_AFTER_HOURS, archiveAfterLabel, archivedFor } from '@model/archive';
import { buildAgeDays, buildAgeLabel, buildNote } from '@model/build';
import { type ReactNode, useEffect, useState } from 'react';
import { bridge, send } from '../common/bridge';
import { useBrowser } from '../common/state';
import { useNow } from '../common/useNow';

/** One setting or one way on: what it is, a line about it, and its control. */
export function Row({
  title,
  about,
  children,
}: {
  title: string;
  about: string;
  children: ReactNode;
}) {
  return (
    <div className="own-page-row">
      <div className="own-page-row-text">
        <strong>{title}</strong>
        <span>{about}</span>
      </div>
      {children}
    </div>
  );
}

export function Switch({
  label,
  on,
  onChange,
  disabled = false,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  /** Not to be pressed now: what it switches is not known yet. */
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="own-page-switch"
      aria-label={label}
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}

/** What a page says beside the switch for the block lists while the blocker has not said. */
export const BLOCKER_STARTING = 'The blocker is still starting: this can be switched in a moment.';

/** How often a page asks on while the blocker has not said how it has its setting. */
const ASK_BLOCKER_MS = 5000;

/**
 * Whether the blocker has said how it has its setting for newer block lists,
 * for a page with a switch for it. The setting is the blocker's own, and the
 * shell is not told when it changes (in another window, or in the blocker's
 * own settings), so the page has it asked for: when it opens, when it is
 * come back to, and every little while for as long as the blocker is still
 * starting.
 */
export function useBlockerKnown(): boolean {
  const known = useBrowser((state) => state.settings.shields.known);
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') send('settings.refresh');
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    window.addEventListener('focus', ask);
    const again = known ? null : setInterval(ask, ASK_BLOCKER_MS);
    return () => {
      document.removeEventListener('visibilitychange', ask);
      window.removeEventListener('focus', ask);
      if (again !== null) clearInterval(again);
    };
  }, [known]);
  return known;
}

/** A button that opens one of the browser's own pages in a tab. */
export function Open({ label, address }: { label: string; address: string }) {
  return (
    <button
      type="button"
      className="own-page-button"
      onClick={() => send('tabs.create', { input: address })}
    >
      {label}
    </button>
  );
}

/**
 * Gives a site a space of its own: a site is typed, a space chosen. What is
 * typed is only kept if it is a site; the field says so if it is not.
 */
function AddRoute() {
  const order = useBrowser((state) => state.spaceOrder);
  const spaces = useBrowser((state) => state.spaces);
  const choices = order.map((id) => spaces[id]).filter((space) => space && !space.ephemeral);
  const [site, setSite] = useState('');
  const [spaceId, setSpaceId] = useState('');
  const [refused, setRefused] = useState(false);
  const chosen = spaceId || choices[0]?.id || '';

  const add = async () => {
    if (!site.trim() || !chosen) return;
    const done = await bridge.invoke('routes.set', site, chosen);
    setRefused(!done);
    if (done) setSite('');
  };

  return (
    <form
      className="own-page-row own-page-form"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <div className="own-page-row-text">
        <strong>Give a site a space of its own</strong>
        <span>
          {refused
            ? 'That is not a site. Type one like github.com, or github.com/yozora for a part of it.'
            : 'Links to it from other apps then open in that space, whichever space you are in.'}
        </span>
      </div>
      <input
        className="own-page-input"
        aria-label="Site"
        placeholder="github.com"
        value={site}
        spellCheck={false}
        onChange={(event) => {
          setSite(event.target.value);
          setRefused(false);
        }}
      />
      <select
        className="own-page-select"
        aria-label="Space"
        value={chosen}
        onChange={(event) => setSpaceId(event.target.value)}
      >
        {choices.map((space) =>
          space ? (
            <option key={space.id} value={space.id}>
              {space.icon} {space.name}
            </option>
          ) : null,
        )}
      </select>
      <button type="submit" className="own-page-button">
        Add
      </button>
    </form>
  );
}

/**
 * Yozora's settings: the few that are Yozora's own to show, and the way on
 * to the browser's. Passwords, privacy, how pages look and the rest are
 * Chromium's own settings pages, which have every setting there is; this
 * page has what a Yozora window asks about, in its own words.
 *
 * A switch here is the browser's own setting. Pressing it tells the browser,
 * and the switch moves when the browser says it has changed.
 */
export function Settings() {
  const suggestions = useBrowser((state) => state.settings.searchSuggestions);
  const askToQuit = useBrowser((state) => state.settings.confirmToQuit);
  const appIcon = useBrowser((state) => state.settings.appIcon);
  const archiveAfter = useBrowser((state) => state.settings.tabs.archiveAfterHours);
  // Those of the window's own profile, as the archive page shows them.
  const archived = useBrowser(
    (state) => archivedFor(state, state.windows[bridge.windowId]?.profileId ?? '').length,
  );
  const listUpdates = useBrowser((state) => state.settings.shields.updateLists);
  const blockerKnown = useBlockerKnown();
  const little = useBrowser((state) => state.settings.littleWindows);
  const routes = useBrowser((state) => state.settings.linkRoutes);
  const spaces = useBrowser((state) => state.spaces);
  const isDefault = useBrowser((state) => state.system.defaultBrowser);
  const chromium = useBrowser((state) => state.system.chromeVersion);
  // Unknown in a development build, and when the browser could not say.
  const builtAt = useBrowser((state) => state.system.builtAt);
  const age = buildAgeDays(builtAt, useNow());
  const note = buildNote(age);
  // Yozora's own version: only a packaged build has one.
  const version = useBrowser((state) => state.system.appVersion);
  // A build made for one Mac does not update itself, and has no switch for it.
  const updatesItself = useBrowser((state) => state.system.updatesItself === true);
  const automaticUpdates = useBrowser((state) => state.settings.automaticUpdates);
  const isPrivate = useBrowser((state) =>
    Object.values(state.windows).some((window) => window.kind === 'private'),
  );
  // Yozora's own settings are changed from an ordinary window: a private
  // one changes nothing, and a little one is for its one page.
  const isOrdinary = useBrowser((state) =>
    Object.values(state.windows).every((window) => window.kind === 'normal'),
  );

  return (
    <div className="own-page-column">
      <h1>Settings</h1>

      <h2>Search</h2>
      <div className="own-page-card">
        <Row
          title="Suggest searches while typing"
          about={
            suggestions
              ? 'What you type in the command bar is sent to your search engine as you type it, so that it can suggest searches.'
              : 'Nothing you type in the command bar leaves this Mac until you press Return. Switched on, it is sent to your search engine as you type, so that it can suggest searches.'
          }
        >
          {/* A private window changes no setting. */}
          {!isPrivate && (
            <Switch
              label="Suggest searches while typing"
              on={suggestions}
              onChange={(on) => send('settings.set', { searchSuggestions: on })}
            />
          )}
        </Row>
        <Row
          title="Search engine"
          about="Where a search from the command bar goes. DuckDuckGo until you choose another."
        >
          <Open label="Choose…" address="chrome://settings/search" />
        </Row>
      </div>

      <h2>Blocking</h2>
      <div className="own-page-card">
        <Row
          title="Keep the block lists up to date"
          about={`uBlock Origin, which blocks ads and trackers here, fetches newer lists of what to block about once a day, from the servers of those lists. Switched off, the lists stay as they are.${
            isPrivate || blockerKnown ? '' : ` ${BLOCKER_STARTING}`
          }`}
        >
          {!isPrivate && (
            <Switch
              label="Keep the block lists up to date"
              on={listUpdates}
              disabled={!blockerKnown}
              onChange={(on) => send('settings.set', { blockListUpdates: on })}
            />
          )}
        </Row>
      </div>

      <h2>Links from other apps</h2>
      <div className="own-page-card">
        <Row
          title="Open in a little window"
          about="A link you press in another app opens in a small window of its own, to look at and then keep as a tab or close. Switched off, it opens as a tab in the space you are in."
        >
          {isOrdinary && (
            <Switch
              label="Open links from other apps in a little window"
              on={little}
              onChange={(on) => send('settings.set', { littleWindows: on })}
            />
          )}
        </Row>
        {routes.map((route) => (
          <Row
            key={route.pattern}
            title={route.pattern}
            about={`Links to this site open in ${spaces[route.spaceId]?.icon ?? ''} ${spaces[route.spaceId]?.name ?? 'a space that is gone'}.`}
          >
            {isOrdinary && (
              <button
                type="button"
                className="own-page-button"
                aria-label={`Remove ${route.pattern}`}
                onClick={() => send('routes.remove', route.pattern)}
              >
                Remove
              </button>
            )}
          </Row>
        ))}
        {isOrdinary && <AddRoute />}
      </div>

      <h2>Tabs</h2>
      <div className="own-page-card">
        <Row
          title="Close tabs I have not looked at for"
          about="A tab left alone that long is closed and kept in the archive, to be opened again from there. Pinned tabs and favorites are never closed, nor is a tab that is playing."
        >
          {!isOrdinary ? null : (
            <select
              className="own-page-select"
              aria-label="Close tabs I have not looked at for"
              value={archiveAfter}
              onChange={(event) =>
                send('settings.set', { archiveAfterHours: Number(event.target.value) })
              }
            >
              {ARCHIVE_AFTER_HOURS.map((hours) => (
                <option key={hours} value={hours}>
                  {archiveAfterLabel(hours)}
                </option>
              ))}
            </select>
          )}
        </Row>
        <Row
          title="Archived tabs"
          about={
            archived === 0
              ? 'Nothing has been archived.'
              : `${archived} ${archived === 1 ? 'tab' : 'tabs'} closed for you, to open again.`
          }
        >
          <button
            type="button"
            className="own-page-button"
            onClick={() => send('pages.open', 'archive')}
          >
            Show…
          </button>
        </Row>
        <Row
          title="Ask before quitting with ⌘Q"
          about="⌘Q asks whether to quit Yozora or only close the tab in front, which is what ⌘Q pressed by mistake for ⌘W was meant to do."
        >
          <Switch
            label="Ask before quitting with ⌘Q"
            on={askToQuit}
            onChange={(on) => send('settings.set', { confirmToQuit: on })}
          />
        </Row>
      </div>

      <h2>App icon</h2>
      <div className="own-page-card">
        <fieldset className="own-page-icons">
          <legend>App icon</legend>
          {APP_ICONS.map((icon) => (
            <label key={icon.name} className="own-page-icon">
              <input
                type="radio"
                name="app-icon"
                checked={appIcon === icon.name}
                onChange={() => send('settings.set', { appIcon: icon.name })}
              />
              <i
                className="own-page-icon-picture"
                style={{
                  backgroundImage: `url(${APP_ICONS_PICTURE})`,
                  backgroundPositionX: appIconPlace(icon.name),
                }}
              />
              <span>{icon.title}</span>
            </label>
          ))}
        </fieldset>
        <p className="own-page-icons-about">
          Shown in the Dock while Yozora is open. While it is closed, the Dock and the Finder show
          the first one.
        </p>
      </div>

      <h2>Default browser</h2>
      <div className="own-page-card">
        <Row
          title={isDefault ? 'Yozora is your default browser' : 'Open links with Yozora'}
          about={
            isDefault
              ? 'Links you press in other apps open here.'
              : isPrivate
                ? 'Links you press in other apps open in another browser. Open an ordinary window to change this: a private window changes nothing on this Mac.'
                : 'Links you press in other apps open in another browser. macOS will ask you to confirm the change.'
          }
        >
          {!isDefault && !isPrivate && (
            <button
              type="button"
              className="own-page-button"
              onClick={() => send('actions.run', 'browser.setAsDefault')}
            >
              Make Default…
            </button>
          )}
        </Row>
      </div>

      <h2>Extensions</h2>
      <div className="own-page-card">
        <Row
          title="Installed extensions"
          about="Switch extensions off, remove them, or change what they may read."
        >
          <Open label="Manage…" address="chrome://extensions" />
        </Row>
        <Row
          title="Chrome Web Store"
          about="Where extensions are installed from. The store is run by Google."
        >
          <Open
            label="Open Store"
            address="https://chromewebstore.google.com/category/extensions"
          />
        </Row>
      </div>

      <h2>Everything else</h2>
      <div className="own-page-card">
        <Row
          title="Passwords"
          about="The logins the browser has saved for you. They stay on this Mac."
        >
          <Open label="Open…" address="chrome://password-manager/passwords" />
        </Row>
        <Row
          title="Privacy and security"
          about="Cookies, what sites may use (camera, location, notifications), clearing what was browsed."
        >
          <Open label="Open…" address="chrome://settings/privacy" />
        </Row>
        <Row
          title="Welcome page"
          about="What Yozora is, what it fetches by itself, and bringing things over from another browser."
        >
          <button
            type="button"
            className="own-page-button"
            onClick={() => send('pages.open', 'welcome')}
          >
            Show…
          </button>
        </Row>
        <Row
          title="All settings"
          about="Every setting of the browser underneath: how pages look, downloads, languages, memory."
        >
          <Open label="Open…" address="chrome://settings" />
        </Row>
      </div>

      <h2>This build</h2>
      <div className="own-page-card">
        {updatesItself && (
          <Row
            title="Keep Yozora up to date"
            about="Yozora asks GitHub, where its releases are published, whether there is a newer version: when it starts, and every hour while it runs. A newer version is fetched, and put in place when Yozora is quit. GitHub is told the version you have, and sees the address you ask from, as every website does. Switched off, Yozora looks only when you choose Check for Updates… in its menu."
          >
            <Switch
              label="Keep Yozora up to date"
              on={automaticUpdates}
              onChange={(on) => send('settings.set', { automaticUpdates: on })}
            />
          </Row>
        )}
        <Row
          title={`${version ? `Yozora ${version}, built` : 'Built'} on Chromium${chromium ? ` ${chromium}` : ''}${age > 0 ? `, ${buildAgeLabel(age)} ago` : ''}`}
          about={
            note?.long ??
            (updatesItself
              ? 'Chromium fixes security bugs about every two weeks, so a build is good for about four: after that it says here, and in the sidebar, that it is time for a newer one.'
              : builtAt === null
                ? 'Yozora does not update itself, and looks nowhere for a newer build. Chromium fixes security bugs about every two weeks, so a build is good for about four. This build does not know when it was built, so it cannot say when it has become old.'
                : 'Yozora does not update itself, and looks nowhere for a newer build. Chromium fixes security bugs about every two weeks, so a build is good for about four: after that it says here, and in the sidebar, that it is time for a newer one.')
          }
        >
          {null}
        </Row>
      </div>

      <p className="own-page-foot">
        Yozora is built on Chromium{chromium ? ` ${chromium}` : ''}, as ungoogled-chromium has it,
        with uBlock Origin. Yozora's own code is free software under the GNU General Public License,
        version 3.
      </p>
    </div>
  );
}
