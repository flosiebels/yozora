import { send } from '../common/bridge';
import { useWindow } from '../common/state';
import './ExtensionBar.css';

/**
 * The buttons of installed extensions, in a row under the address field:
 * what a toolbar has beside its address bar. The browser draws each button's
 * picture for the tab in front, with whatever the extension writes over it,
 * and does the pressing: an extension's own panel opens over the upper
 * corner of the page. Absent when no extension has a button.
 */
export function ExtensionBar() {
  const buttons = useWindow((window) => window.extensionButtons);
  if (buttons.length === 0) return null;

  return (
    <div
      className="extension-bar no-drag"
      role="toolbar"
      aria-label="Extensions"
      // A panel takes the keyboard; the sidebar is not to hand it to the page.
      onPointerUp={(event) => event.stopPropagation()}
    >
      {buttons.map((button) => (
        <button
          key={button.id}
          type="button"
          className="extension-button"
          aria-label={button.title || 'Extension'}
          title={button.title || 'Extension'}
          data-extension={button.id}
          data-idle={!button.enabled || undefined}
          onClick={(event) => {
            // Where the button is, for the panel to hang from.
            const { x, y, width, height } = event.currentTarget.getBoundingClientRect();
            send('extensions.press', button.id, { x, y, width, height });
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            send('extensions.showMenu', button.id);
          }}
        >
          {button.icon ? (
            <img src={button.icon} alt="" draggable={false} />
          ) : (
            <span className="extension-button-letter">{(button.title || '?').charAt(0)}</span>
          )}
        </button>
      ))}
    </div>
  );
}
