import { LAYOUT, type Rect } from '@model/layout';
import type { CommandBarState } from '@model/types';
import { Search } from 'lucide-react';
import { type KeyboardEvent, useLayoutEffect, useRef } from 'react';
import { send } from '../common/bridge';
import '../common/LittleField.css';
import './LittleField.css';

interface LittleFieldProps extends CommandBarState {
  /** Where the field is in the window: over the one the bar shows at rest. */
  rect: Rect;
}

/**
 * What a little window has in place of the command bar: a plain field in the
 * window's bar. What is typed is gone to, as an address or as a search, and
 * nothing is offered while typing. Opened by a press on the field in the bar,
 * and by the keys that open the command bar in other windows (⌘L, ⌘T).
 */
export function LittleField({ rect, mode, initialText }: LittleFieldProps) {
  const input = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Return that settles an input method's composition is not for the field.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const value = event.currentTarget.value;
      if (value.trim()) {
        send('omnibox.accept', { input: value }, { newTab: event.metaKey || event.ctrlKey });
      } else {
        send('window.closeCommandBar');
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      send('window.closeCommandBar');
    }
  };

  return (
    <div className="little-field-backdrop" onPointerDown={() => send('window.closeCommandBar')}>
      {/* The overlay lies over the whole window while the field is typed into,
          the window's bar included, and the bar under it moves nothing then.
          So the bar is marked here as well: a drag on it moves the window and
          leaves the field as it is, and a press that drags nowhere reaches
          the backdrop and puts the field away. */}
      <div className="little-field-bar drag" style={{ height: LAYOUT.littleBarHeight }} />
      <div
        className="little-field little-field-editing no-drag"
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <span className="little-field-icon">
          <Search />
        </span>
        <input
          ref={input}
          defaultValue={initialText}
          placeholder={mode === 'split' ? 'Open beside this page…' : 'Search or enter address…'}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-label="Search or enter address"
          onKeyDown={onKeyDown}
        />
      </div>
    </div>
  );
}
