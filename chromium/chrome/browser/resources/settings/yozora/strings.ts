// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {loadTimeData} from '../i18n_setup.js';

// Use the Settings document's locale, including when it differs from the OS.
// Chromium supplies the standard labels and all of its own translations.
const language = document.documentElement.lang.split('-')[0];
const german = language === 'de';
const text = (en: string, de: string) => german ? de : en;

// A shorter wording of one of Chromium's own labels. Languages that Yozora has
// no texts for keep Chromium's translation instead of falling back to English.
const reword = (key: string, en: string, de: string) =>
    language === 'en' || german || !loadTimeData.valueExists(key) ? text(en, de) :
                                                                    loadTimeData.getString(key);

// A hint Chromium has no counterpart for. Other languages go without it.
const extra = (en: string, de: string) => language === 'en' || german ? text(en, de) : '';

export const labels = {
  appearance: reword('appearancePageTitle', 'Appearance and tabs', 'Darstellung und Tabs'),
  results: text('Search results', 'Suchergebnisse'),
  noResults: (query: string) => text(`No results for “${query}”`, `Keine Ergebnisse für „${query}“`),
  theme: text('Theme', 'Design'),
  modes: {
    'light': text('Light', 'Hell'),
    'dark': text('Dark', 'Dunkel'),
    'system': text('System', 'System'),
  },
  themes: {
    'neutral': text('Neutral', 'Neutral'),
    'blue': text('Blue', 'Blau'),
    'teal': text('Teal', 'Türkis'),
    'green': text('Green', 'Grün'),
    'orange': text('Orange', 'Orange'),
    'pink': text('Pink', 'Rosa'),
    'purple': text('Purple', 'Lila'),
    'winter': text('Winter', 'Winter'),
  },
  mode: text('Mode', 'Modus'),
  themeHint: text('Websites follow the mode you pick. Private windows are always dark.',
                  'Websites richten sich nach dem Modus. Private Fenster sind immer dunkel.'),
  icon: text('App icon', 'App-Symbol'),
  iconHint: text('Shown in the Dock while Yozora is open.',
                 'Im Dock sichtbar, solange Yozora geöffnet ist.'),
  tabs: text('Sidebar and tabs', 'Sidebar und Tabs'),
  sidebar: text('Sidebar position', 'Sidebar-Position'),
  sides: {
    'left': text('Left', 'Links'),
    'right': text('Right', 'Rechts'),
  },
  archive: text('Archive inactive tabs', 'Inaktive Tabs archivieren'),
  archiveHint: text('Pinned tabs, favorites and tabs playing media stay open.',
                    'Angeheftete Tabs, Favoriten und Tabs mit Medienwiedergabe bleiben offen.'),
  archived: text('Archived tabs', 'Archivierte Tabs'),
  intervals: [
    [12, text('After 12 hours', 'Nach 12 Stunden')],
    [24, text('After 1 day', 'Nach 1 Tag')],
    [168, text('After 7 days', 'Nach 7 Tagen')],
    [720, text('After 30 days', 'Nach 30 Tagen')],
    [0, text('Never', 'Nie')],
  ] as const,
  links: text('Links from other apps', 'Links aus anderen Apps'),
  little: text('Open links in a Little Window', 'Links in einem kleinen Fenster öffnen'),
  assign: text('Choose a space for certain websites', 'Space für bestimmte Websites wählen'),
  site: text('Website', 'Website'),
  missingSpace: text('Space unavailable', 'Space nicht verfügbar'),
  invalidSite: text('Enter a website, like example.org or example.org/docs.',
                    'Gib eine Website ein, etwa example.org oder example.org/docs.'),
  full: text('You can assign up to 200 websites.', 'Du kannst bis zu 200 Websites zuweisen.'),
  workspace: text('Open a regular Yozora window to change these settings.',
                  'Öffne ein normales Yozora-Fenster, um diese Einstellungen zu ändern.'),
  suggest: text('Suggest searches while typing', 'Suchvorschläge während der Eingabe'),
  suggestHint: text('Sends what you type in the command bar to your search engine.',
                    'Sendet deine Eingaben in der Befehlsleiste an deine Suchmaschine.'),
  lists: text('Keep block lists up to date', 'Filterlisten aktuell halten'),
  listsHint: text('uBlock Origin checks for new ones about once a day.',
                  'uBlock Origin sucht etwa einmal am Tag nach neuen.'),
  starting: text('Waiting for uBlock Origin…', 'Warte auf uBlock Origin…'),
  experimental: text('Experimental', 'Experimentell'),
  experimentalTitle: text('These features are still being tested',
                          'Diese Funktionen werden noch getestet'),
  experimentalHint: text('They may not work as expected and can cause problems elsewhere in Yozora.',
                         'Sie funktionieren vielleicht nicht wie erwartet und können in Yozora ' +
                             'andere Probleme verursachen.'),
  spatialAudio: text('3D sound on headphones', '3D-Klang auf Kopfhörern'),
  spatialAudioHint: text('Works with many AirPods and Beats. Requires macOS 27 or later.',
                         'Funktioniert mit vielen AirPods und Beats. Benötigt macOS 27 oder neuer.'),
  restartHint: text('Restart Yozora to apply this change', 'Starte Yozora neu, um die Änderung zu übernehmen'),
  restart: reword('restart', 'Restart', 'Neu starten'),
  updates: text('Update Yozora automatically', 'Yozora automatisch aktualisieren'),
  updatesHint: text('Checks GitHub every hour. Updates install when you quit.',
                    'Sucht stündlich auf GitHub. Updates werden beim Beenden installiert.'),
  manual: text('Updates for this build must be installed manually.',
               'Updates für diese Version müssen manuell installiert werden.'),
  changelog: text('What’s New', 'Neu in Yozora'),
  welcome: text('Welcome to Yozora', 'Willkommen bei Yozora'),
  store: text('Get extensions', 'Erweiterungen finden'),
  storeHint: text('Opens the Chrome Web Store.', 'Öffnet den Chrome Web Store.'),
  license: text('Yozora is free software under the GNU GPL v3 and includes uBlock Origin.',
                'Yozora ist freie Software unter der GNU GPL v3 und enthält uBlock Origin.'),

  // Text and keyboard.
  typing: text('Text and keyboard', 'Text und Tastatur'),
  tabKey: reword('tabsToLinks', 'Jump to links with the Tab key', 'Mit der Tabulatortaste zu Links springen'),
  quit: reword('warnBeforeQuitting', 'Ask before quitting with ⌘Q', 'Vor dem Beenden mit ⌘Q nachfragen'),

  isDefault: reword('defaultBrowserDefault', 'Yozora is your default browser', 'Yozora ist dein Standardbrowser'),

  windows: text('Side panel and split view', 'Seitenleiste und geteilte Ansicht'),

  // Privacy and security.
  data: text('Browsing data', 'Browserdaten'),
  dataHint: reword('clearBrowsingDataDescription', 'History, cookies, cache and more',
                   'Verlauf, Cookies, Cache und mehr'),
  websites: text('Websites', 'Websites'),
  securityHint: reword('secureConnectionsSectionTitle', 'Secure connections, DNS and certificates',
                       'Sichere Verbindungen, DNS und Zertifikate'),
  sitesHint: reword('siteSettingsSublabel', 'Location, camera, pop-ups and more',
                    'Standort, Kamera, Pop-ups und mehr'),
  blocking: text('Ads and trackers', 'Werbung und Tracker'),

  // Autofill, performance, search and startup.
  signIn: text('Sign-in', 'Anmeldung'),
  memoryHint: reword('memorySaverModeDescription',
                     'Unloads tabs you haven’t used for a while. They reload when you go back to them.',
                     'Entlädt Tabs, die du länger nicht genutzt hast. Beim Zurückkehren laden sie neu.'),
  memoryLow: extra('Waits longer before unloading a tab.', 'Wartet länger, bevor ein Tab entladen wird.'),
  memoryMedium: extra('Suits most people.', 'Passt für die meisten.'),
  memoryHigh: extra('Unloads tabs sooner.', 'Entlädt Tabs früher.'),
  keepLoaded: reword('tabDiscardingExceptionsHeader', 'Never unload certain websites',
                     'Bestimmte Websites nie entladen'),
  alerts: reword('performanceInterventionEnabledLabel', 'Show an alert when tabs slow things down',
                 'Hinweis zeigen, wenn Tabs bremsen'),
  energyHint: reword('batterySaverModeDescription', 'Limits background activity and visual effects to save power.',
                     'Begrenzt Hintergrundaktivität und Effekte, um Strom zu sparen.'),
  engineHint: text('Used when you search from the command bar.', 'Für die Suche in der Befehlsleiste.'),
  engines: reword('searchEnginesManageSiteSearch', 'Manage search engines', 'Suchmaschinen verwalten'),
  emptyWindow: text('Start with an empty window', 'Mit einem leeren Fenster starten'),
  specificPages: reword('onStartupOpenSpecific', 'Open specific pages', 'Bestimmte Seiten öffnen'),

  // Languages.
  language: text('Language', 'Sprache'),
  languageHint: text('For menus and websites', 'Für Menüs und Websites'),
  switchTo: (name: string) => text(`Restart Yozora to switch to ${name}`, `Starte Yozora neu, um zu ${name} zu wechseln`),
  spelling: reword('offerToEnableSpellCheck', 'Check spelling as you type', 'Rechtschreibung bei der Eingabe prüfen'),
  never: text('Never translate', 'Nie übersetzen'),
  neverHint: text('Pages in these languages stay as they are.', 'Seiten in diesen Sprachen bleiben, wie sie sind.'),
  addLanguage: text('Add a language that is never translated', 'Sprache hinzufügen, die nie übersetzt wird'),
  removeLanguage: (name: string) => text(`Remove ${name}`, `${name} entfernen`),
  own: text('Your language', 'Deine Sprache'),

  // Downloads, accessibility, system and reset.
  saveTo: reword('downloadLocation', 'Save files to', 'Speicherort'),
  askWhere: reword('promptForDownload', 'Ask where to save each file', 'Bei jeder Datei nach dem Speicherort fragen'),
  showDone: reword('showDownloadsWhenFinished', 'Show downloads when they’re done', 'Fertige Downloads anzeigen'),
  captions: reword('captionsPreferencesTitle', 'Caption style', 'Aussehen von Untertiteln'),
  captionsHint: extra('Opens your Mac’s caption settings.', 'Öffnet die Untertitel-Einstellungen deines Mac.'),
  focusItem: reword('focusHighlightLabel', 'Briefly highlight the focused item', 'Ausgewähltes Element kurz hervorheben'),
  caret: reword('caretBrowsingTitle', 'Move through pages with a text cursor', 'Seiten mit einem Textcursor bedienen'),
  caretHint: reword('caretBrowsingSubtitle', 'Press F7 to turn this on or off.', 'Mit F7 ein- und ausschalten.'),
  swipeHint: reword('overscrollHistoryNavigationSubtitle', 'Opens your Mac’s trackpad settings.',
                    'Öffnet die Trackpad-Einstellungen deines Mac.'),
  copied: reword('toastAlertLevelTitle', 'Show a message when you copy a link, image or video',
                 'Meldung zeigen, wenn du Links, Bilder oder Videos kopierst'),
  graphics: reword('hardwareAccelerationLabel', 'Use graphics acceleration', 'Grafikbeschleunigung verwenden'),
  proxy: reword('proxySettingsLabel', 'Proxy settings', 'Proxy-Einstellungen'),
  proxyHint: extra('Opens your Mac’s network settings.', 'Öffnet die Netzwerkeinstellungen deines Mac.'),
  reset: reword('resetTrigger', 'Restore the default settings', 'Standardeinstellungen wiederherstellen'),
  resetHint: extra('Keeps your bookmarks, history and passwords.',
                   'Lesezeichen, Verlauf und Passwörter bleiben erhalten.'),

  saveError: text('Couldn’t save this change. Try again.', 'Änderung fehlgeschlagen. Versuche es erneut.'),
  loadError: text('Couldn’t load your settings. Reload this tab.',
                  'Einstellungen konnten nicht geladen werden. Lade den Tab neu.'),
};

export function buildWarning(days: number, note: {level: string, long: string}): string {
  if (!german) return note.long;
  const age = days < 84 ? Math.floor(days / 7) + ' Wochen' : Math.floor(days / 30) + ' Monate';
  return 'Diese Version ist ' + age + ' alt. ' + (note.level === 'old' ?
      'Verwende sie nicht mehr im Internet. Installiere eine neue Version von Yozora.' :
      'Installiere eine neue Version von Yozora, um aktuelle Sicherheitsupdates zu erhalten.');
}
