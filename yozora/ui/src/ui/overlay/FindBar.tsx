import type { Rect } from '@model/layout';
import type { FindState } from '@model/types';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { send } from '../common/bridge';
import './FindBar.css';

/** Find in page: a small bar at the top-right corner of the page. */
export function FindBar({ rect, find }: { rect: Rect; find: FindState }) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(find.query);
  /** The field's text was just replaced from outside, and is to be selected. */
  const taken = useRef(false);

  // Focus on opening, and again each time the user presses ⌘F while it is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: focusRequest is the trigger, not an input
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [find.focusRequest]);

  // What is looked for was replaced from outside (text picked out with Use
  // Selection for Find): the field shows it. Not on every change of the
  // query: word of what the user typed comes back late, and would put
  // letters back that they have since changed.
  // And it is selected, as on opening, so that what is typed next is a new
  // search and not more letters on its end. The field is written here
  // first: React then leaves it as it is, where writing the new text itself
  // would put the cursor at its end. Selected without taking the keyboard,
  // which may be in the page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: replaced is the trigger, not an input
  useEffect(() => {
    setText(find.query);
    // Only when the field is to be drawn anew with other text. On opening
    // it already shows this text: nothing is drawn, the note would stay,
    // and the first letter typed would be selected and typed over.
    taken.current = find.query !== text;
    const field = input.current;
    if (field) {
      field.value = find.query;
      field.setSelectionRange(0, field.value.length);
    }
  }, [find.replaced]);
  // Once more when the field has been drawn with the text that was taken:
  // something else may have redrawn the bar in between (the count of
  // places found, say), with the old text and then the new, unselected.
  // biome-ignore lint/correctness/useExhaustiveDependencies: text is the trigger, not an input
  useLayoutEffect(() => {
    if (!taken.current) return;
    taken.current = false;
    input.current?.setSelectionRange(0, input.current.value.length);
  }, [text]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      send('find.step', !event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      send('find.close');
    }
  };

  const searched = find.query !== '';
  const nothing = searched && find.matches === 0;

  return (
    <search
      className="find-bar"
      data-nothing={nothing || undefined}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
    >
      <Search className="find-bar-icon" />
      <input
        ref={input}
        value={text}
        placeholder="Find in page"
        aria-label="Find in page"
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          // What is typed is the user's, whatever was taken before.
          taken.current = false;
          setText(event.target.value);
          send('find.search', event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      {searched && (
        <span className="find-bar-count" aria-live="polite">
          {find.matches === 0 ? 'No results' : `${find.current} of ${find.matches}`}
        </span>
      )}
      <button
        type="button"
        aria-label="Previous match"
        disabled={find.matches === 0}
        onClick={() => send('find.step', false)}
      >
        <ChevronUp />
      </button>
      <button
        type="button"
        aria-label="Next match"
        disabled={find.matches === 0}
        onClick={() => send('find.step', true)}
      >
        <ChevronDown />
      </button>
      <button type="button" aria-label="Close find bar" onClick={() => send('find.close')}>
        <X />
      </button>
    </search>
  );
}
