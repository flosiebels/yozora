import { ArrowDownToLine } from 'lucide-react';
import { send } from '../common/bridge';
import { useBrowser } from '../common/state';
import './DownloadsButton.css';

const RADIUS = 13;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * The downloads button in the sidebar's footer. It appears once something has
 * been downloaded, and wears a progress ring while a download is running.
 */
export function DownloadsButton() {
  const count = useBrowser((state) => state.downloadOrder.length);
  // Overall progress of running downloads, 0–1; -1 when none are running.
  const progress = useBrowser((state) => {
    let received = 0;
    let total = 0;
    let running = 0;
    for (const download of Object.values(state.downloads)) {
      if (download.status !== 'progressing') continue;
      running += 1;
      // One whose size the server did not say counts as running, and adds
      // nothing to how far the others have come: what has arrived of it
      // would be weighed against no size at all.
      if (download.totalBytes <= 0) continue;
      received += download.receivedBytes;
      total += download.totalBytes;
    }
    if (running === 0) return -1;
    // Rounded so a trickle of bytes does not re-render the sidebar on every chunk.
    return total > 0 ? Math.min(1, Math.round((received / total) * 50) / 50) : 0;
  });

  if (count === 0) return null;
  const running = progress >= 0;

  return (
    <button
      type="button"
      className="downloads-button no-drag"
      aria-label={running ? `Downloads, ${Math.round(progress * 100)}% complete` : 'Downloads'}
      title="Downloads"
      data-running={running || undefined}
      onClick={() => send('downloads.showMenu')}
    >
      {running && (
        <svg className="downloads-ring" viewBox="0 0 30 30" aria-hidden="true">
          <circle cx="15" cy="15" r={RADIUS} />
          <circle
            cx="15"
            cy="15"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - Math.max(0.03, progress))}
          />
        </svg>
      )}
      <ArrowDownToLine />
    </button>
  );
}
