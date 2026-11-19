/**
 * The puzzle piece that Chrome, Edge and Brave show for extensions: a square
 * with a knob on top and on the right, and a hollow on the left and at the
 * bottom. It is drawn as a line like the icons around it, so it has
 * their weight and rounded corners.
 */
export function PuzzlePiece({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 6h3.5V5a2 2 0 0 1 4 0v1H16a2 2 0 0 1 2 2v3.5h1a2 2 0 0 1 0 4h-1V19a2 2 0 0 1-2 2h-3.5v-1a2 2 0 0 0-4 0v1H5a2 2 0 0 1-2-2v-3.5h1a2 2 0 0 0 0-4H3V8a2 2 0 0 1 2-2z" />
    </svg>
  );
}
