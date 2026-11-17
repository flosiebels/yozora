import type { Suggestion } from '@model/omnibox';
import { activeSpace } from '@model/selectors';
import type { CommandBarState } from '@model/types';
import { DEFAULT_PROFILE_ID } from '@model/types';
import { ArrowRight, Command, Globe, Search, Star } from 'lucide-react';
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { bridge, request, send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser } from '../common/state';
import './CommandBar.css';

const LABELS = {
  'new-tab': 'New tab',
  'edit-url': 'Edit address',
  split: 'Add split view',
} as const;

/** Delay before asking the search engine, so fast typing sends one request, not ten. */
const SUGGEST_DELAY_MS = 110;

/** Keys that move the caret, and with it turn a completion into ordinary text. */
const CARET_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

/**
 * What the field should read when a row completes the typed text, or `null`
 * if the row has nothing to add to it. The typed part is kept exactly as
 * typed, capitals included.
 */
function completed(text: string, row: Suggestion | undefined): string | null {
  const completion = row?.completion;
  if (!text || !completion || completion.length <= text.length) return null;
  if (!completion.toLowerCase().startsWith(text.toLowerCase())) return null;
  return text + completion.slice(text.length);
}

/**
 * The command bar: one field for opening a page, searching, or jumping to a
 * tab that is already open. Opened by ⌘T (new tab) and ⌘L (edit address).
 *
 * While the user types the beginning of a site they have been to, the field
 * fills in the rest and selects it: typing on replaces the selection, and
 * Backspace removes it.
 */
export function CommandBar({ mode, initialText }: CommandBarState) {
  const input = useRef<HTMLInputElement>(null);
  /** What the user typed. The field may show more: see `fill`. */
  const [text, setText] = useState(initialText);
  /**
   * Whether a site may complete the text. Only while the user is adding to
   * the end of it: not after deleting, or the completion they just removed
   * would come straight back.
   */
  const [autocomplete, setAutocomplete] = useState(false);
  const [local, setLocal] = useState<Suggestion[]>([]);
  /** The request `local` answers; results lag typing by a round trip to the shell. */
  const [localFor, setLocalFor] = useState({ text: '', autocomplete: false });
  const [remote, setRemote] = useState<Suggestion[]>([]);
  /** Index of the highlighted row; -1 while an empty field only offers ideas. */
  const [selected, setSelected] = useState(initialText ? 0 : -1);
  // Until the user types, the field holds the current address: nothing to suggest.
  const edited = text !== initialText || mode !== 'edit-url';
  const profileId = useBrowser(
    (state) => activeSpace(state, bridge.windowId)?.profileId ?? DEFAULT_PROFILE_ID,
  );

  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  useEffect(() => {
    if (!edited) {
      setLocal([]);
      setRemote([]);
      return;
    }
    let stale = false;
    request('omnibox.query', text, { autocomplete }).then((results) => {
      if (stale) return;
      setLocal(results);
      setLocalFor({ text, autocomplete });
    });
    if (!text.trim()) {
      setRemote([]);
      return () => {
        stale = true;
      };
    }
    const timer = setTimeout(() => {
      request('omnibox.suggest', text).then((results) => {
        if (!stale) setRemote(results);
      });
    }, SUGGEST_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text, edited, autocomplete]);

  const results = useMemo(() => {
    const seen = new Set(local.map((suggestion) => suggestion.url));
    return [...local, ...remote.filter((suggestion) => !seen.has(suggestion.url))];
  }, [local, remote]);

  // The first row's completion, shown while that row is the one Return would
  // take. `local` may still answer the previous keystroke; as long as its
  // completion fits what has been typed since, it stays, so the filled-in part
  // does not flicker away and back on every key.
  const fill = autocomplete && selected === 0 ? completed(text, local[0]) : null;
  const value = fill ?? text;

  useLayoutEffect(() => {
    if (fill) input.current?.setSelectionRange(text.length, fill.length);
  }, [text, fill]);

  const accept = (suggestion: Suggestion | undefined, newTab: boolean) => {
    if (suggestion?.actionId) send('omnibox.accept', { actionId: suggestion.actionId });
    else if (suggestion?.tabId) send('omnibox.accept', { tabId: suggestion.tabId });
    else if (suggestion) send('omnibox.accept', { input: suggestion.url }, { newTab });
    else if (value.trim()) send('omnibox.accept', { input: value }, { newTab });
    else send('window.closeCommandBar');
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setSelected((index) => {
        if (index < 0) return step > 0 ? 0 : results.length - 1;
        return (index + step + results.length) % results.length;
      });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // Return can arrive before the results for the last keystroke. Those on
      // screen then describe older text, so go by what the field says.
      const upToDate = localFor.text === text && localFor.autocomplete === autocomplete;
      accept(upToDate ? results[selected] : undefined, event.metaKey || event.ctrlKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      send('window.closeCommandBar');
    } else if (fill && CARET_KEYS.has(event.key)) {
      // Moving the caret keeps the completion, as if it had been typed. The
      // key itself is left to do what it always does.
      setText(fill);
    }
  };

  return (
    <div className="command-bar-backdrop" onPointerDown={() => send('window.closeCommandBar')}>
      <div
        className="command-bar"
        role="dialog"
        aria-label={LABELS[mode]}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="command-bar-field">
          <Search className="command-bar-field-icon" />
          <input
            ref={input}
            value={value}
            placeholder={mode === 'split' ? 'Open beside this page…' : 'Search or enter address…'}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label="Search or enter address"
            aria-controls="command-bar-results"
            aria-activedescendant={results[selected] ? `result-${results[selected].id}` : undefined}
            onChange={(event) => {
              const { value: next, selectionStart } = event.target;
              const native = event.nativeEvent as InputEvent;
              const deleting = native.inputType?.startsWith('delete') ?? false;
              setText(next);
              // Completing in the middle of the text, or of an input method's
              // composition, would move the caret out from under the user.
              setAutocomplete(!deleting && !native.isComposing && selectionStart === next.length);
              setSelected(next.trim() ? 0 : -1);
            }}
            onKeyDown={onKeyDown}
            // A click places the caret, which settles the completion like an arrow key.
            onPointerDown={() => fill && setText(fill)}
          />
        </div>
        {results.length > 0 && (
          <div className="command-bar-results" id="command-bar-results" role="listbox">
            {results.map((suggestion, index) => (
              <SuggestionRow
                key={suggestion.id}
                suggestion={suggestion}
                profileId={profileId}
                selected={index === selected}
                onAccept={(newTab) => accept(suggestion, newTab)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface SuggestionRowProps {
  suggestion: Suggestion;
  /** The profile whose session fetches the row's icon. */
  profileId: string;
  selected: boolean;
  onAccept: (newTab: boolean) => void;
}

function SuggestionRow({ suggestion, profileId, selected, onAccept }: SuggestionRowProps) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) row.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const isSearch = suggestion.kind === 'search' || suggestion.kind === 'suggestion';

  return (
    <div
      ref={row}
      id={`result-${suggestion.id}`}
      className="command-bar-row"
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      data-kind={suggestion.kind}
      data-selected={selected || undefined}
      onClick={(event) => onAccept(event.metaKey || event.ctrlKey)}
    >
      <span className="command-bar-row-icon">
        {suggestion.kind === 'action' ? (
          <Command />
        ) : isSearch ? (
          <Search />
        ) : suggestion.favicon ? (
          <Favicon icon={suggestion.favicon} profileId={profileId} />
        ) : (
          <Globe />
        )}
      </span>
      <span className="command-bar-row-title">{suggestion.title}</span>
      {suggestion.detail &&
        (suggestion.kind === 'action' ? (
          <kbd className="command-bar-row-key">{suggestion.detail}</kbd>
        ) : (
          <span className="command-bar-row-detail">
            {suggestion.detail}
            {suggestion.kind === 'tab' && <ArrowRight />}
          </span>
        ))}
      {suggestion.kind === 'bookmark' && (
        <span className="command-bar-row-mark" role="img" aria-label="Bookmark">
          <Star className="command-bar-row-star" />
        </span>
      )}
    </div>
  );
}
