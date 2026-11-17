import type { ResolvedTheme } from '@model/theme';
import { useState } from 'react';
import { gradientImage, grainImage } from './theme';
import './Background.css';

/**
 * The window's colour: the space's theme painted over the native blur, with an
 * optional grain. When the theme changes the old one fades out over the new.
 */
export function Background({ theme }: { theme: ResolvedTheme }) {
  const fill = theme.gradient
    ? `url("${gradientImage(theme.gradient)}") center / 100% 100% no-repeat`
    : theme.background;

  const [shown, setShown] = useState(fill);
  const [leaving, setLeaving] = useState<string | null>(null);
  if (shown !== fill) {
    setLeaving(shown);
    setShown(fill);
  }

  return (
    <div className="background">
      <div className="background-layer" style={{ background: fill }} />
      {leaving !== null && (
        <div
          key={leaving}
          className="background-layer background-leaving"
          style={{ background: leaving }}
          onAnimationEnd={() => setLeaving(null)}
        />
      )}
      {theme.grain > 0 && (
        <div
          className="background-grain"
          style={{ opacity: theme.grain, backgroundImage: `url("${grainImage()}")` }}
        />
      )}
    </div>
  );
}
