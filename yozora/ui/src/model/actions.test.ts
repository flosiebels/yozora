import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  type ActionDefinition,
  createReservedMatcher,
  formatAccelerator,
  type KeyPress,
  matchActions,
  parseAccelerator,
} from './actions';

const press = (key: string, modifiers: Partial<KeyPress> = {}): KeyPress => ({
  key,
  meta: false,
  control: false,
  alt: false,
  shift: false,
  ...modifiers,
});

describe('parseAccelerator', () => {
  it('maps CmdOrCtrl per platform', () => {
    expect(parseAccelerator('CmdOrCtrl+T', true)).toMatchObject({ key: 't', meta: true });
    expect(parseAccelerator('CmdOrCtrl+T', false)).toMatchObject({ key: 't', control: true });
  });

  it('reads modifiers and named keys', () => {
    expect(parseAccelerator('CmdOrCtrl+Alt+Down', true)).toEqual({
      key: 'arrowdown',
      meta: true,
      control: false,
      alt: true,
      shift: false,
    });
    expect(parseAccelerator('Control+Shift+Tab', true)).toMatchObject({
      key: 'tab',
      control: true,
      shift: true,
    });
    expect(parseAccelerator('CmdOrCtrl+Plus', true)).toMatchObject({ key: '+', meta: true });
  });
});

describe('reserved shortcuts', () => {
  const match = createReservedMatcher(true);

  it('recognises the basics', () => {
    expect(match(press('t', { meta: true }))).toBe('tab.new');
    expect(match(press('w', { meta: true }))).toBe('tab.close');
    expect(match(press('l', { meta: true }))).toBe('address.edit');
    expect(match(press('s', { meta: true }))).toBe('sidebar.toggle');
  });

  it('distinguishes Shift for letters', () => {
    expect(match(press('T', { meta: true, shift: true }))).toBe('tab.reopen');
    expect(match(press('c', { meta: true }))).toBeNull();
    expect(match(press('C', { meta: true, shift: true }))).toBe('address.copy');
  });

  it('handles Control+Tab and its alternates', () => {
    expect(match(press('Tab', { control: true }))).toBe('tab.next');
    expect(match(press('Tab', { control: true, shift: true }))).toBe('tab.previous');
    expect(match(press('ArrowDown', { meta: true, alt: true }))).toBe('tab.next');
    expect(match(press('ArrowUp', { meta: true, alt: true }))).toBe('tab.previous');
  });

  it('selects tabs by number', () => {
    expect(match(press('1', { meta: true }))).toBe('tab.select1');
    expect(match(press('9', { meta: true }))).toBe('tab.selectLast');
  });

  it('leaves page-first shortcuts and plain keys alone', () => {
    expect(match(press('r', { meta: true }))).toBeNull();
    expect(match(press('f', { meta: true }))).toBeNull();
    expect(match(press('t'))).toBeNull();
    expect(match(press('t', { control: true }))).toBeNull();
  });

  it('uses Ctrl instead of Cmd off macOS', () => {
    const other = createReservedMatcher(false);
    expect(other(press('t', { control: true }))).toBe('tab.new');
    expect(other(press('t', { meta: true }))).toBeNull();
  });
});

describe('the registry', () => {
  // On macOS, the only platform Yozora is built for. Elsewhere ⌘ and ⌃ are the
  // same key, so "go to tab 1" (CmdOrCtrl+1) and "go to space 1" (Control+1)
  // meet; that is a decision for whoever ports the browser.
  it('gives every shortcut to one action only', () => {
    const owners = new Map<string, string>();
    for (const [id, definition] of Object.entries(ACTIONS) as [string, ActionDefinition][]) {
      for (const accelerator of [definition.accelerator, ...(definition.alternates ?? [])]) {
        if (!accelerator) continue;
        const chord = JSON.stringify(parseAccelerator(accelerator, true));
        expect(owners.get(chord), `${accelerator} of ${id} is already taken`).toBeUndefined();
        owners.set(chord, id);
      }
    }
  });
});

describe('shortcuts on symbol keys', () => {
  const match = createReservedMatcher(true);

  it('matches Shift and a symbol however the key is reported', () => {
    // ⌃⇧= arrives as "=" with Shift held, or as the "+" that Shift makes of it.
    expect(match(press('=', { control: true, shift: true }))).toBe('split.new');
    expect(match(press('+', { control: true, shift: true }))).toBe('split.new');
    expect(match(press('-', { control: true, shift: true }))).toBe('split.close');
    expect(match(press('_', { control: true, shift: true }))).toBe('split.close');
  });

  it('does not match the same key without Shift', () => {
    expect(match(press('=', { control: true }))).toBeNull();
    expect(match(press('-', { control: true }))).toBeNull();
  });

  it('still matches a symbol that needs no Shift', () => {
    expect(match(press(',', { meta: true }))).toBe('settings.open');
  });
});

describe('matchActions', () => {
  it('finds actions by the beginning of a word of their title', () => {
    expect(matchActions('find')).toContain('find.open');
    expect(matchActions('sett')).toEqual(['settings.open']);
    expect(matchActions('new w')).toEqual(['window.new', 'window.newLittle', 'window.newPrivate']);
    expect(matchActions('private')).toEqual(['window.newPrivate']);
  });

  it('puts a title that starts with the text before one that only contains it', () => {
    expect(matchActions('page', 1)).toEqual(['page.reload']);
    expect(matchActions('reload')[0]).toBe('page.reload');
  });

  it('wants two letters, and offers nothing for what is not a command', () => {
    expect(matchActions('f')).toEqual([]);
    expect(matchActions('   ')).toEqual([]);
    expect(matchActions('github')).toEqual([]);
  });

  it('leaves out what cannot sensibly be run from the bar', () => {
    expect(matchActions('new tab', 10)).not.toContain('tab.new');
    expect(matchActions('go to', 20).some((id) => id.startsWith('tab.select'))).toBe(false);
    expect(matchActions('open location', 10)).not.toContain('address.edit');
    // Keeping a little window's page is for its own bar and key, in that window.
    expect(matchActions('keep page', 10)).toEqual([]);
  });

  it('offers by name everything else that has one', () => {
    expect(matchActions('whiteboard', 10)).toEqual(
      expect.arrayContaining(['whiteboards.open', 'whiteboards.addPage']),
    );
    expect(matchActions('little', 10)).toEqual(['window.newLittle']);
  });
});

describe('formatAccelerator', () => {
  it('writes shortcuts the way macOS does', () => {
    expect(formatAccelerator('CmdOrCtrl+F', true)).toBe('⌘F');
    expect(formatAccelerator('CmdOrCtrl+Shift+T', true)).toBe('⇧⌘T');
    expect(formatAccelerator('CmdOrCtrl+Alt+Right', true)).toBe('⌥⌘→');
    expect(formatAccelerator('Control+Shift+=', true)).toBe('⌃⇧=');
    expect(formatAccelerator('CmdOrCtrl+Plus', true)).toBe('⌘+');
    expect(formatAccelerator('CmdOrCtrl+,', true)).toBe('⌘,');
  });

  it('and the way everything else does', () => {
    expect(formatAccelerator('CmdOrCtrl+Shift+T', false)).toBe('Ctrl+Shift+T');
  });
});
