import { buildAgeDays, buildNote } from '@model/build';
import { send } from '../common/bridge';
import { useBrowser } from '../common/state';
import { useNow } from '../common/useNow';
import './BuildNote.css';

/**
 * A line above the foot of the sidebar when the build has become old: the
 * browser does not update itself, so it says when it is time to get a newer
 * one. Pressing it opens the settings, which say more. The age is worked
 * out again as time passes: a browser is left running for weeks.
 */
export function BuildNote() {
  const builtAt = useBrowser((state) => state.system.builtAt);
  const note = buildNote(buildAgeDays(builtAt, useNow()));
  if (!note) return null;
  return (
    <button
      type="button"
      className="build-note no-drag"
      data-level={note.level}
      title={note.long}
      onClick={() => send('pages.open', 'settings')}
    >
      {note.short}
    </button>
  );
}
