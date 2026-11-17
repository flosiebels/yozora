import { Plus } from 'lucide-react';
import { send } from '../common/bridge';
import { useWindow } from '../common/state';
import './NewTabRow.css';

/** The "New Tab" row at the top of the tab list; opens the command bar. */
export function NewTabRow() {
  const open = useWindow((window) => window.commandBar?.mode === 'new-tab');

  return (
    <button
      type="button"
      className="new-tab-row squircle no-drag"
      data-open={open || undefined}
      onClick={() => send('window.openCommandBar', 'new-tab')}
    >
      <Plus />
      <span>New Tab</span>
    </button>
  );
}
