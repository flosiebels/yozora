import type { KeyboardEvent } from 'react';
import './InlineEdit.css';

interface InlineEditProps {
  value: string;
  /** Accessible name of the field. */
  label: string;
  /** Called once with the new text, or `null` if the edit was cancelled. */
  onDone: (value: string | null) => void;
}

/** A text field that replaces a label while it is being renamed. */
export function InlineEdit({ value, label, onDone }: InlineEditProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') onDone(event.currentTarget.value);
    else if (event.key === 'Escape') onDone(null);
    // Keep typing out of whatever the field sits inside (a clickable row).
    event.stopPropagation();
  };

  return (
    <input
      className="inline-edit"
      defaultValue={value}
      aria-label={label}
      spellCheck={false}
      // biome-ignore lint/a11y/noAutofocus: the field only exists because the user asked to rename
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => onDone(event.currentTarget.value)}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    />
  );
}
