import { faviconSrc, isInternalUrl } from '@model/url';
import { Globe, Moon } from 'lucide-react';
import { useState } from 'react';
import './Favicon.css';

interface FaviconProps {
  /** The icon URL the page reported, or `null`. */
  icon: string | null;
  profileId: string;
  /** The page's address; Yozora's own pages get the app's mark instead of a globe. */
  pageUrl?: string;
  /** Dimmed, for tabs that are not loaded. */
  dimmed?: boolean;
}

/** A page's icon, with a neutral fallback. */
export function Favicon({ icon, pageUrl, dimmed }: FaviconProps) {
  const src = faviconSrc(icon);
  // Remember which source failed rather than "failed": a new icon gets a fresh try.
  const [broken, setBroken] = useState<string | null>(null);

  return (
    <span className="favicon" data-dimmed={dimmed || undefined}>
      {src && broken !== src ? (
        <img src={src} alt="" draggable={false} onError={() => setBroken(src)} />
      ) : pageUrl && isInternalUrl(pageUrl) ? (
        <Moon className="favicon-fallback" />
      ) : (
        <Globe className="favicon-fallback" />
      )}
    </span>
  );
}
