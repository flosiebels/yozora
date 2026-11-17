import { useState } from 'react';
import { bridge, send } from '../common/bridge';
import { useBrowser } from '../common/state';
import { BLOCKER_STARTING, Open, Row, Switch, useBlockerKnown } from './Settings';
import './Welcome.css';

/** What `bookmarks.bar` answers. */
interface BarSummary {
  pages: number;
  folders: { name: string; pages: number }[];
}
/** The most tabs pinned from the bar in one go: `MAX_PINNED_FROM_BAR` in the shell. */
const MAX_PINNED = 60;

/**
 * The page a first start opens: what Yozora is, in a few lines; what it
 * fetches by itself, with a switch where there is something to switch; and
 * bringing things over from another browser. It can be opened again from
 * the settings and from the command bar.
 *
 * What it says the browser fetches is all it fetches by itself. A line is
 * added here when something is added there.
 */
export function Welcome() {
  const suggestions = useBrowser((state) => state.settings.searchSuggestions);
  const listUpdates = useBrowser((state) => state.settings.shields.updateLists);
  // A build made for one Mac does not update itself, and has no switch for it.
  const updatesItself = useBrowser((state) => state.system.updatesItself === true);
  const automaticUpdates = useBrowser((state) => state.settings.automaticUpdates);
  const blockerKnown = useBlockerKnown();
  const isDefault = useBrowser((state) => state.system.defaultBrowser);
  const isPrivate = useBrowser((state) =>
    Object.values(state.windows).some((window) => window.kind === 'private'),
  );
  /** How many tabs pinning the bookmarks bar made; `null` before it was asked for. */
  const [pinned, setPinned] = useState<number | null>(null);
  /** What is on the bar, once asked, for choosing among its folders; and those chosen. */
  const [bar, setBar] = useState<BarSummary | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  /** Whether the pages on the bar itself are wanted. */
  const [loose, setLoose] = useState(true);

  // The browser's import puts everything it brings onto the bar: most of it
  // in a folder of its own, and all of it loose when the file names no bar.
  // So what is on the bar is shown, with how much it is, before any of it
  // is pinned, and it is chosen from.
  const ask = async () => {
    const found = await bridge.invoke('bookmarks.bar');
    if (found.pages === 0 && found.folders.every((folder) => folder.pages === 0)) {
      // Nothing there to choose from: say so.
      setBar(null);
      setPinned(0);
      return;
    }
    setPinned(null);
    setChosen(new Set());
    setLoose(true);
    setBar(found);
  };
  const pinChosen = async () => {
    setPinned(await bridge.invoke('bookmarks.pinBar', [...chosen], loose));
    setBar(null);
  };
  const toPin = bar
    ? Math.min(
        MAX_PINNED,
        (loose ? bar.pages : 0) +
          bar.folders.reduce(
            (sum, folder, place) => sum + (chosen.has(place) ? folder.pages : 0),
            0,
          ),
      )
    : 0;

  return (
    <div className="own-page-column">
      <h1>Welcome to Yozora</h1>
      <p className="welcome-lead">
        A quiet browser: your tabs down the side, in spaces you name, and one bar for addresses,
        searches and commands. It is built on Chromium, with content blocking built in, and it tells
        nobody what you do in it.
      </p>

      <div className="own-page-card welcome-keys">
        <Key keys="⌘T" does="A new tab: type an address, a search, or what you want done" />
        <Key keys="⌘L" does="The address of the page in front" />
        <Key keys="⌘S" does="Hide the sidebar, and bring it back" />
        <Key keys="⌘D" does="Pin the tab: it stays in its space, and comes back to its page" />
        <Key keys="⌥ click" does="Peek at a link without leaving the page" />
      </div>

      <h2>What Yozora fetches by itself</h2>
      <div className="own-page-card">
        <Row
          title="Newer block lists"
          about={`uBlock Origin, which blocks ads and trackers here, fetches newer lists of what to block about once a day, from the servers of those lists. Those servers see the address your Mac has on the internet, as any site you visit does, and nothing else of you.${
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
        <Row
          title="Search suggestions"
          about={
            suggestions
              ? 'What you type in the command bar is sent to your search engine as you type it, so that it can suggest searches.'
              : 'Off: nothing you type leaves this Mac until you press Return. Switched on, it is sent to your search engine as you type, so that it can suggest searches.'
          }
        >
          {!isPrivate && (
            <Switch
              label="Suggest searches while typing"
              on={suggestions}
              onChange={(on) => send('settings.set', { searchSuggestions: on })}
            />
          )}
        </Row>
        <Row
          title="Newer versions of extensions you add"
          about="Only if you add extensions from the Chrome Web Store: the browser then asks Google, every few hours, whether there are newer versions of those. With no such extension, nothing is asked."
        >
          {null}
        </Row>
        {updatesItself ? (
          <Row
            title="A newer Yozora"
            about="Yozora asks GitHub, where its releases are published, whether there is a newer version: when it starts, and every hour while it runs. A newer version is fetched, and put in place when Yozora is quit. GitHub is told the version you have, and sees the address your Mac has on the internet."
          >
            <Switch
              label="Keep Yozora up to date"
              on={automaticUpdates}
              onChange={(on) => send('settings.set', { automaticUpdates: on })}
            />
          </Row>
        ) : (
          <Row
            title="A newer Yozora"
            about="Never. This build of Yozora does not update itself and looks nowhere for a newer one. It knows how old it is, and says so when it is time for a newer one."
          >
            {null}
          </Row>
        )}
      </div>
      <p className="welcome-note">
        That is all of it. No usage statistics, no crash reports, no account, and no sync.
      </p>

      <h2>Bring things over</h2>
      <div className="own-page-card">
        <Row
          title="Bookmarks from another browser"
          about="The browser's own import. It takes a file of bookmarks that the other browser has exported; where it can read another browser on this Mac directly, it offers that browser's history and passwords too."
        >
          <Open label="Import…" address="chrome://settings/importData" />
        </Row>
        <Row
          title="Pin what is on the bookmarks bar"
          about={
            pinned === null
              ? 'What you pick from the bookmarks bar becomes pinned tabs in this space, a folder of the bar a folder here. Import first, if your bookmarks are in another browser.'
              : pinned === 0
                ? 'There is nothing on the bookmarks bar that is not pinned here already. Import first, if your bookmarks are in another browser.'
                : `${pinned} ${pinned === 1 ? 'page is' : 'pages are'} pinned in this space now. Each gets its page when you go to it.`
          }
        >
          {!isPrivate && !bar && (
            <button type="button" className="own-page-button" onClick={() => void ask()}>
              Pin them…
            </button>
          )}
        </Row>
        {bar && (
          <div className="welcome-bar">
            <p>
              This is on the bookmarks bar. Tick what is to be pinned. An import puts everything it
              brought onto the bar, most of it into a folder of its own, which can be large.
            </p>
            <ul>
              {bar.pages > 0 && (
                <li>
                  <label>
                    <input
                      type="checkbox"
                      checked={loose}
                      onChange={(event) => setLoose(event.target.checked)}
                    />
                    The pages on the bar itself
                    <span className="welcome-bar-count">
                      {bar.pages} {bar.pages === 1 ? 'page' : 'pages'}
                    </span>
                  </label>
                </li>
              )}
              {bar.folders.map((folder, place) =>
                folder.pages === 0 ? null : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a folder is known by its place on the bar
                  <li key={place}>
                    <label>
                      <input
                        type="checkbox"
                        checked={chosen.has(place)}
                        onChange={(event) => {
                          const next = new Set(chosen);
                          if (event.target.checked) next.add(place);
                          else next.delete(place);
                          setChosen(next);
                        }}
                      />
                      {folder.name}
                      <span className="welcome-bar-count">
                        {folder.pages} {folder.pages === 1 ? 'page' : 'pages'}
                      </span>
                    </label>
                  </li>
                ),
              )}
            </ul>
            <div className="welcome-bar-buttons">
              <button
                type="button"
                className="own-page-button"
                disabled={toPin === 0}
                onClick={() => void pinChosen()}
              >
                {toPin === 0 ? 'Nothing to pin' : `Pin ${toPin} ${toPin === 1 ? 'page' : 'pages'}`}
              </button>
              <button type="button" className="own-page-button" onClick={() => setBar(null)}>
                Not now
              </button>
              {toPin === MAX_PINNED && (
                <span className="welcome-bar-note">{MAX_PINNED} at most in one go.</span>
              )}
            </div>
          </div>
        )}
      </div>

      <h2>Make it yours</h2>
      <div className="own-page-card">
        <Row
          title="Open links with Yozora"
          about={
            isDefault
              ? 'Yozora is your default browser: links from other apps open here.'
              : 'Links you press in other apps open in your default browser. macOS asks before it changes that.'
          }
        >
          {isDefault ? null : (
            <button
              type="button"
              className="own-page-button"
              onClick={() => send('actions.run', 'browser.setAsDefault')}
            >
              Make Default…
            </button>
          )}
        </Row>
        <Row
          title="Settings"
          about="Where links from other apps open, how long a tab may be left alone, and the way on to every setting of the browser. ⌘, opens them any time."
        >
          <button
            type="button"
            className="own-page-button"
            onClick={() => send('pages.open', 'settings')}
          >
            Open…
          </button>
        </Row>
      </div>
    </div>
  );
}

function Key({ keys, does }: { keys: string; does: string }) {
  return (
    <div className="welcome-key">
      <kbd>{keys}</kbd>
      <span>{does}</span>
    </div>
  );
}
