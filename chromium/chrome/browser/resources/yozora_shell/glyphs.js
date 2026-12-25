// Lucide icon paths from lucide-react 1.72.0 (ISC and MIT, see LICENSE.lucide).
// PuzzlePiece and Insecure are original Yozora artwork.
const icons = {
  ArrowDown: ["lucide lucide-arrow-down", [["path", {"d": "M12 5v14"}], ["path", {"d": "m19 12-7 7-7-7"}]]],
  ArrowDownToLine: ["lucide lucide-arrow-down-to-line", [["path", {"d": "M12 17V3"}], ["path", {"d": "m6 11 6 6 6-6"}], ["path", {"d": "M19 21H5"}]]],
  ArrowLeft: ["lucide lucide-arrow-left", [["path", {"d": "m12 19-7-7 7-7"}], ["path", {"d": "M19 12H5"}]]],
  ArrowRight: ["lucide lucide-arrow-right", [["path", {"d": "M5 12h14"}], ["path", {"d": "m12 5 7 7-7 7"}]]],
  ArrowUp: ["lucide lucide-arrow-up", [["path", {"d": "M12 19V5"}], ["path", {"d": "m5 12 7-7 7 7"}]]],
  BookOpen: ["lucide lucide-book-open", [["path", {"d": "M12 5v16"}], ["path", {"d": "M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z"}]]],
  Camera: ["lucide lucide-camera", [["path", {"d": "M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"}], ["circle", {"cx": "12", "cy": "13", "r": "3"}]]],
  Check: ["lucide lucide-check", [["path", {"d": "M20 6 9 17l-5-5"}]]],
  ChevronDown: ["lucide lucide-chevron-down", [["path", {"d": "m6 9 6 6 6-6"}]]],
  ChevronRight: ["lucide lucide-chevron-right", [["path", {"d": "m9 18 6-6-6-6"}]]],
  ChevronUp: ["lucide lucide-chevron-up", [["path", {"d": "m18 15-6-6-6 6"}]]],
  Columns2: ["lucide lucide-columns-2 lucide-columns", [["rect", {"width": "18", "height": "18", "x": "3", "y": "3", "rx": "2"}], ["path", {"d": "M12 3v18"}]]],
  Command: ["lucide lucide-command", [["path", {"d": "M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"}]]],
  CornerDownLeft: ["lucide lucide-corner-down-left", [["path", {"d": "M20 4v7a4 4 0 0 1-4 4H4"}], ["path", {"d": "m9 10-5 5 5 5"}]]],
  CornerUpLeft: ["lucide lucide-corner-up-left", [["path", {"d": "M20 20v-7a4 4 0 0 0-4-4H4"}], ["path", {"d": "M9 14 4 9l5-5"}]]],
  Ellipsis: ["lucide lucide-ellipsis lucide-more-horizontal", [["circle", {"cx": "12", "cy": "12", "r": "1"}], ["circle", {"cx": "19", "cy": "12", "r": "1"}], ["circle", {"cx": "5", "cy": "12", "r": "1"}]]],
  File: ["lucide lucide-file", [["path", {"d": "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"}], ["path", {"d": "M14 2v5a1 1 0 0 0 1 1h5"}]]],
  Folder: ["lucide lucide-folder", [["path", {"d": "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"}]]],
  FolderOpen: ["lucide lucide-folder-open", [["path", {"d": "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"}]]],
  Globe: ["lucide lucide-globe", [["circle", {"cx": "12", "cy": "12", "r": "10"}], ["path", {"d": "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"}], ["path", {"d": "M2 12h20"}]]],
  Insecure: ["", [["rect", {"width": "18", "height": "11", "x": "3", "y": "11", "rx": "2", "ry": "2"}], ["path", {"d": "M7 11V7a5 5 0 0 0-10 0v4"}]]],
  Library: ["lucide lucide-library", [["path", {"d": "m16 6 4 14"}], ["path", {"d": "M12 6v14"}], ["path", {"d": "M8 8v12"}], ["path", {"d": "M4 4v16"}]]],
  Lock: ["lucide lucide-lock", [["rect", {"width": "18", "height": "11", "x": "3", "y": "11", "rx": "2", "ry": "2"}], ["path", {"d": "M7 11V7a5 5 0 0 1 10 0v4"}]]],
  Maximize2: ["lucide lucide-maximize-2", [["path", {"d": "M15 3h6v6"}], ["path", {"d": "m21 3-7 7"}], ["path", {"d": "m3 21 7-7"}], ["path", {"d": "M9 21H3v-6"}]]],
  Mic: ["lucide lucide-mic", [["path", {"d": "M12 19v3"}], ["path", {"d": "M19 10v2a7 7 0 0 1-14 0v-2"}], ["rect", {"x": "9", "y": "2", "width": "6", "height": "13", "rx": "3"}]]],
  Minus: ["lucide lucide-minus", [["path", {"d": "M5 12h14"}]]],
  Moon: ["lucide lucide-moon", [["path", {"d": "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"}]]],
  PanelLeft: ["lucide lucide-panel-left lucide-sidebar", [["rect", {"width": "18", "height": "18", "x": "3", "y": "3", "rx": "2"}], ["path", {"d": "M9 3v18"}]]],
  PanelRight: ["lucide lucide-panel-right", [["rect", {"width": "18", "height": "18", "x": "3", "y": "3", "rx": "2"}], ["path", {"d": "M15 3v18"}]]],
  PanelTopClose: ["lucide lucide-panel-top-close", [["rect", {"width": "18", "height": "18", "x": "3", "y": "3", "rx": "2"}], ["path", {"d": "M3 9h18"}], ["path", {"d": "m9 16 3-3 3 3"}]]],
  Pause: ["lucide lucide-pause", [["rect", {"x": "14", "y": "3", "width": "5", "height": "18", "rx": "1"}], ["rect", {"x": "5", "y": "3", "width": "5", "height": "18", "rx": "1"}]]],
  Pin: ["lucide lucide-pin", [["path", {"d": "M12 17v5"}], ["path", {"d": "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"}]]],
  Play: ["lucide lucide-play", [["path", {"d": "M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"}]]],
  Plus: ["lucide lucide-plus", [["path", {"d": "M5 12h14"}], ["path", {"d": "M12 5v14"}]]],
  PuzzlePiece: ["", [["path", {"d": "M5 6h3.5V5a2 2 0 0 1 4 0v1H16a2 2 0 0 1 2 2v3.5h1a2 2 0 0 1 0 4h-1V19a2 2 0 0 1-2 2h-3.5v-1a2 2 0 0 0-4 0v1H5a2 2 0 0 1-2-2v-3.5h1a2 2 0 0 0 0-4H3V8a2 2 0 0 1 2-2z"}]]],
  RotateCw: ["lucide lucide-rotate-cw", [["path", {"d": "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"}], ["path", {"d": "M21 3v5h-5"}]]],
  Search: ["lucide lucide-search", [["path", {"d": "m21 21-4.34-4.34"}], ["circle", {"cx": "11", "cy": "11", "r": "8"}]]],
  Star: ["lucide lucide-star", [["path", {"d": "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"}]]],
  Volume2: ["lucide lucide-volume-2", [["path", {"d": "M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"}], ["path", {"d": "M16 9a5 5 0 0 1 0 6"}], ["path", {"d": "M19.364 18.364a9 9 0 0 0 0-12.728"}]]],
  VolumeX: ["lucide lucide-volume-x", [["path", {"d": "M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z"}], ["path", {"d": "m16.5 14.5 5-5"}], ["path", {"d": "m16.5 9.5 5 5"}]]],
  X: ["lucide lucide-x", [["path", {"d": "M18 6 6 18"}], ["path", {"d": "m6 6 12 12"}]]],
};

export function glyph(name, classes = '') {
  const ns = 'http://www.w3.org/2000/svg';
  function shape(tag, attrs, parent) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, value);
    }
    parent?.append(node);
    return node;
  }
  if (name === 'Progress') {
    const svg = shape('svg', {viewBox: '0 0 30 30', class: classes, 'aria-hidden': true});
    shape('circle', {cx: 15, cy: 15, r: 13}, svg);
    shape('circle', {cx: 15, cy: 15, r: 13, 'stroke-dasharray': Math.PI * 26}, svg);
    return svg;
  }
  // The arrow under the Library notice. The card covers its top edge.
  if (name === 'Pointer') {
    const svg = shape('svg', {viewBox: '0 -7 24 14', class: classes, 'aria-hidden': true});
    shape('path', {d: 'M4 -5.35 11.63 4.96A1.7 1.7 0 0 0 14.37 4.96L17.14 1.21A3 3 0 0 1 19.55 0V-5.35z',
      fill: 'currentColor'}, svg);
    return svg;
  }
  if (name === 'Arrived') {
    const svg = shape('svg', {viewBox: '0 0 16 16', class: classes, 'aria-hidden': true});
    shape('path', {d: 'M8 4v7.6M4.7 8.5 8 11.8l3.3-3.3',
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'}, svg);
    return svg;
  }
  if (name === 'Return') {
    const svg = shape('svg', {viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true});
    shape('path', {d: 'M12.5 3.5v4a2 2 0 0 1-2 2H3.5M6.5 6.5l-3 3 3 3',
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'}, svg);
    return svg;
  }
  const [base, shapes] = icons[name] || icons.Globe;
  const svg = shape('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': true, class: [base, classes].filter(Boolean).join(' '),
  });
  if (base) {
    svg.setAttribute('width', 24);
    svg.setAttribute('height', 24);
  }
  if (name === 'Insecure') svg.style.overflow = 'visible';
  for (const [tag, attrs] of shapes) shape(tag, attrs, svg);
  return svg;
}
