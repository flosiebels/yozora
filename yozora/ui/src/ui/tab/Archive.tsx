import type { ArchivedTab } from '@model/archive';
import { archiveAfterLabel } from '@model/archive';
import { displayHost, iconOf } from '@model/url';
import { X } from 'lucide-react';
import { useMemo } from 'react';
import { send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser, useWindow } from '../common/state';
import './Archive.css';

/** The day an entry was closed on, as a heading: "Today", "Yesterday", or the date. */
function dayOf(at: number, now: number): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(at).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

/**
 * The tabs that were closed for the user because they had been left alone,
 * newest first. Pressing one opens its page again, in the space it was in,
 * and takes it off the list.
 *
 * Only those of the window's own profile: the list is kept once for all the
 * profiles, and what was open in one is not another's to see.
 */
export function Archive() {
  const all = useBrowser((state) => state.archived);
  const profileId = useWindow((window) => window.profileId);
  const archived = useMemo(
    () => all.filter((entry) => entry.profileId === profileId),
    [all, profileId],
  );
  const after = useBrowser((state) => state.settings.tabs.archiveAfterHours);
  const spaces = useBrowser((state) => state.spaces);
  const now = Date.now();

  const days: { day: string; entries: ArchivedTab[] }[] = [];
  for (const entry of archived) {
    const day = dayOf(entry.archivedAt, now);
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }

  return (
    <div className="own-page-column">
      <h1>Archived Tabs</h1>
      <p className="archive-about">
        {after > 0
          ? `A tab you have not looked at for ${archiveAfterLabel(after)} is closed and kept here. Pinned tabs and favorites are never closed.`
          : 'Tabs are not closed for you. This can be changed in the settings.'}{' '}
        <button
          type="button"
          className="archive-link"
          onClick={() => send('pages.open', 'settings')}
        >
          Settings
        </button>
      </p>

      {archived.length === 0 ? (
        <p className="archive-empty">Nothing has been archived.</p>
      ) : (
        <>
          {days.map(({ day, entries }) => (
            <section key={day}>
              <h2>{day}</h2>
              <div className="own-page-card">
                {entries.map((entry) => (
                  <div key={entry.id} className="archive-row">
                    <button
                      type="button"
                      className="archive-open"
                      title={entry.url}
                      onClick={() => send('archive.restore', entry.id)}
                    >
                      <Favicon icon={iconOf(entry.url)} profileId={entry.profileId} />
                      <span className="archive-title">{entry.title || displayHost(entry.url)}</span>
                      <span className="archive-site">
                        {displayHost(entry.url)}
                        {entry.spaceId && spaces[entry.spaceId]
                          ? ` · ${spaces[entry.spaceId]?.name}`
                          : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="archive-remove"
                      aria-label={`Remove ${entry.title || entry.url} from the archive`}
                      title="Remove from the archive"
                      onClick={() => send('archive.remove', entry.id)}
                    >
                      <X />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
          <p className="own-page-foot">
            <button type="button" className="archive-link" onClick={() => send('archive.clear')}>
              Empty the Archive
            </button>
          </p>
        </>
      )}
    </div>
  );
}
