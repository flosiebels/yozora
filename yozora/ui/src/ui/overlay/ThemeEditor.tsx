import { THEME_OPACITY, THEME_PRESETS } from '@model/theme';
import {
  clampToPad,
  detectHarmony,
  type Harmony,
  harmonyColors,
  harmonyPoints,
  nextHarmony,
  type PadPoint,
  pointOf,
  resizeHarmony,
} from '@model/theme-picker';
import { DEFAULT_THEME, type SpaceId, type SpaceTheme } from '@model/types';
import { Blend, Minus, Plus } from 'lucide-react';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { send } from '../common/bridge';
import { useBrowser } from '../common/state';
import { useLayout } from '../common/useLayout';
import './ThemeEditor.css';

/** Icons offered for a space. Any emoji works; these are a starting set. */
const ICONS = [
  '🌙',
  '⭐️',
  '🪐',
  '☄️',
  '🌌',
  '🔭',
  '🌊',
  '🌿',
  '🔥',
  '🍊',
  '🌸',
  '💼',
  '🏠',
  '🎧',
  '📚',
  '🧪',
];

/** Where the main dot starts when a space has no colour yet. */
const STARTING_POINT: PadPoint = { x: -0.36, y: -0.42 };
/** Fraction of the pad's half-width the disc occupies, leaving room for the dots. */
const DISC = 0.84;

/**
 * The theme editor: a colour pad, harmony controls, intensity and grain, and
 * the space's icon. Every change is applied to the space at once, so the whole
 * window is the preview.
 */
export function ThemeEditor({ spaceId }: { spaceId: SpaceId }) {
  const theme = useBrowser((state) => state.spaces[spaceId]?.theme ?? DEFAULT_THEME);
  const icon = useBrowser((state) => state.spaces[spaceId]?.icon ?? '');
  const layout = useLayout();
  const pad = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  // The dots are derived from the stored colours once, on opening; from then
  // on the editor owns them, so dragging never fights rounding in the colours.
  const [main, setMain] = useState<PadPoint>(() =>
    theme.colors[0] ? pointOf(theme.colors[0]) : STARTING_POINT,
  );
  const [harmony, setHarmony] = useState<Harmony>(() => detectHarmony(theme.colors));
  const colored = theme.colors.length > 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') send('window.editTheme', null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const apply = (changes: Partial<SpaceTheme>) => {
    const next = { ...theme, ...changes };
    // One update per frame is as much as the window can repaint.
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => send('spaces.update', spaceId, { theme: next }));
  };

  const choose = (point: PadPoint, scheme: Harmony) => {
    setMain(point);
    setHarmony(scheme);
    apply({ colors: harmonyColors(point, scheme) });
  };

  const pointFrom = (event: PointerEvent): PadPoint => {
    const rect = pad.current?.getBoundingClientRect();
    if (!rect) return main;
    const radius = (rect.width / 2) * DISC;
    return clampToPad({
      x: (event.clientX - rect.left - rect.width / 2) / radius,
      y: (event.clientY - rect.top - rect.height / 2) / radius,
    });
  };

  const onPadPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    choose(pointFrom(event), harmony);
  };

  const fewer = resizeHarmony(harmony, -1);
  const more = resizeHarmony(harmony, 1);
  const dots = colored ? harmonyPoints(main, harmony) : [];
  // Beside the sidebar when it is docked, otherwise near the window's corner.
  const left = layout.sidebar.width > 0 ? layout.sidebar.width + 10 : 14;

  return (
    <div className="theme-editor-backdrop" onPointerDown={() => send('window.editTheme', null)}>
      <div
        className="theme-editor"
        role="dialog"
        aria-label="Space theme"
        style={{ left }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div
          ref={pad}
          className="theme-pad"
          role="application"
          aria-label="Colour pad"
          onPointerDown={onPadPointer}
          onPointerMove={onPadPointer}
        >
          {dots.map((dot, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: dots are positional
              key={index}
              className="theme-dot"
              data-main={index === 0 || undefined}
              style={{
                left: `${50 + dot.x * DISC * 50}%`,
                top: `${50 + dot.y * DISC * 50}%`,
                background: theme.colors[index],
              }}
            />
          ))}
          {!colored && <span className="theme-pad-hint">Click to pick a colour</span>}
        </div>

        <div className="theme-row">
          <button
            type="button"
            aria-label="Fewer colours"
            disabled={!colored}
            onClick={() => (fewer ? choose(main, fewer) : apply({ colors: [] }))}
          >
            <Minus />
          </button>
          <button
            type="button"
            className="theme-harmony"
            title="Change colour scheme"
            disabled={!colored || harmony.offsets.length === 0}
            onClick={() => choose(main, nextHarmony(harmony))}
          >
            <Blend />
            {colored ? harmony.name : 'No colour'}
          </button>
          <button
            type="button"
            aria-label="More colours"
            disabled={colored && !more}
            onClick={() => choose(main, colored && more ? more : harmony)}
          >
            <Plus />
          </button>
        </div>

        <fieldset className="theme-presets" aria-label="Presets">
          {THEME_PRESETS.map((preset) => (
            <button
              type="button"
              key={preset.name}
              aria-label={preset.name}
              title={preset.name}
              style={{ background: swatch(preset.theme.colors) }}
              onClick={() => {
                const first = preset.theme.colors[0];
                if (first) setMain(pointOf(first));
                setHarmony(detectHarmony(preset.theme.colors));
                apply({ colors: preset.theme.colors });
              }}
            />
          ))}
        </fieldset>

        <label className="theme-slider">
          <span>Intensity</span>
          <input
            type="range"
            min={THEME_OPACITY.min}
            max={THEME_OPACITY.max}
            step={0.005}
            value={theme.opacity}
            disabled={!colored}
            onChange={(event) => apply({ opacity: Number(event.target.value) })}
          />
        </label>
        <label className="theme-slider">
          <span>Grain</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.0625}
            value={theme.grain}
            onChange={(event) => apply({ grain: Number(event.target.value) })}
          />
        </label>

        <fieldset className="theme-icons" aria-label="Icon">
          {ICONS.map((choice) => (
            <button
              type="button"
              key={choice}
              aria-label={`Icon ${choice}`}
              data-selected={choice === icon || undefined}
              onClick={() => send('spaces.update', spaceId, { icon: choice })}
            >
              {choice}
            </button>
          ))}
        </fieldset>
      </div>
    </div>
  );
}

/** A preset's colours as a little gradient, or a neutral disc for "no colour". */
function swatch(colors: readonly string[]): string {
  if (colors.length === 0) return 'linear-gradient(135deg, #f2f2f2, #9a9a9a)';
  if (colors.length === 1) return colors[0] ?? '';
  return `linear-gradient(135deg, ${colors.join(', ')})`;
}
