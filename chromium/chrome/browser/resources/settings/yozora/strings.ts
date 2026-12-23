// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {loadTimeData} from '../i18n_setup.js';

// Use the Settings document's locale, including when it differs from the OS.
// Chromium supplies the standard labels and all of its own translations.
const language = document.documentElement.lang.split('-')[0];
const german = language === 'de';
const text = (en: string, de: string) => german ? de : en;

export const labels = {
  appearance: language === 'en' || german ?
      text('Appearance & tabs', 'Darstellung und Tabs') :
      loadTimeData.getString('appearancePageTitle'),
  theme: text('Theme', 'Design'),
  themes: {
    'system': text('System', 'System'),
    'light': text('Light', 'Hell'),
    'dark': text('Dark', 'Dunkel'),
    'light-blue': text('Light Blue', 'Hellblau'),
    'light-teal': text('Light Teal', 'Helltürkis'),
    'light-green': text('Light Green', 'Hellgrün'),
    'light-orange': text('Light Orange', 'Hellorange'),
    'light-pink': text('Light Pink', 'Hellrosa'),
    'light-purple': text('Light Purple', 'Helllila'),
    'dark-blue': text('Dark Blue', 'Dunkelblau'),
    'dark-teal': text('Dark Teal', 'Dunkeltürkis'),
    'dark-green': text('Dark Green', 'Dunkelgrün'),
    'dark-orange': text('Dark Orange', 'Dunkelorange'),
    'dark-pink': text('Dark Pink', 'Dunkelrosa'),
    'dark-purple': text('Dark Purple', 'Dunkellila'),
  } as Record<string, string>,
  themeHint: text('Applies to every space. Websites turn light or dark with it. Private windows stay dark.',
                  'Gilt für alle Spaces. Websites werden damit hell oder dunkel. Private Fenster bleiben dunkel.'),
  icon: text('App icon', 'App-Symbol'),
  iconHint: text('Shown in the Dock while Yozora is open.',
                 'Im Dock sichtbar, solange Yozora geöffnet ist.'),
  tabs: 'Tabs',
  archive: text('Archive inactive tabs after', 'Inaktive Tabs archivieren nach'),
  archiveHint: text('Pinned tabs, favorites and tabs playing media stay open.',
                    'Angeheftete Tabs, Favoriten und Tabs mit Medienwiedergabe bleiben offen.'),
  archived: text('Archived tabs', 'Archivierte Tabs'),
  intervals: [
    [0, text('Never', 'Nie')],
    [12, text('12 hours', '12 Stunden')],
    [24, text('1 day', '1 Tag')],
    [168, text('7 days', '7 Tagen')],
    [720, text('30 days', '30 Tagen')],
  ] as const,
  links: text('Links from other apps', 'Links aus anderen Apps'),
  little: text('Open links in a Little Window', 'Links in einem kleinen Fenster öffnen'),
  assign: text('Open websites in specific spaces', 'Websites in bestimmten Spaces öffnen'),
  site: text('Website', 'Website'),
  missingSpace: text('Space unavailable', 'Space nicht verfügbar'),
  invalidSite: text('Check the website and space. Use a domain or path, like example.org/docs.',
                    'Website und Space prüfen. Eine Domain oder einen Pfad wie example.org/docs eingeben.'),
  full: text('You can assign up to 200 websites.', 'Du kannst bis zu 200 Websites zuweisen.'),
  workspace: text('Open a regular Yozora window to change these settings.',
                  'Öffne ein normales Yozora-Fenster, um diese Einstellungen zu ändern.'),
  suggest: text('Suggest searches while typing', 'Suchvorschläge während der Eingabe'),
  suggestHint: text('Sends what you type in the command bar to your search engine.',
                    'Sendet deine Eingaben in der Befehlsleiste an deine Suchmaschine.'),
  lists: text('Update block lists automatically', 'Filterlisten automatisch aktualisieren'),
  listsHint: text('uBlock Origin checks for new lists about once a day.',
                  'uBlock Origin sucht etwa einmal am Tag nach neuen Filterlisten.'),
  starting: text('Waiting for uBlock Origin…', 'Warte auf uBlock Origin…'),
  experimental: text('Experimental', 'Experimentell'),
  experimentalHint: text('These features are still being tested. They may not work as expected and can cause ' +
                             'problems elsewhere in Yozora. You can turn them off here at any time.',
                         'Diese Funktionen werden noch getestet. Sie funktionieren vielleicht nicht wie ' +
                             'erwartet und können an anderer Stelle in Yozora Probleme verursachen. ' +
                             'Du kannst sie hier jederzeit wieder ausschalten.'),
  spatialAudio: text('Spatial Audio for AirPods', '3D-Audio für AirPods'),
  spatialAudioHint: text('Lets macOS play sound from websites in Spatial Audio on supported AirPods.',
                         'Lässt macOS den Ton von Websites in 3D-Audio abspielen, wenn deine AirPods das unterstützen.'),
  updates: text('Update Yozora automatically', 'Yozora automatisch aktualisieren'),
  updatesHint: text('Checks GitHub at startup and hourly. Updates install when you quit.',
                    'Sucht beim Start und stündlich auf GitHub nach Updates. Installation beim Beenden.'),
  manual: text('Updates for this build must be installed manually.',
               'Updates für diese Version müssen manuell installiert werden.'),
  changelog: text('What’s New', 'Neu in Yozora'),
  welcome: text('Welcome to Yozora', 'Willkommen bei Yozora'),
  license: text('Yozora is free software under the GNU GPL v3 and includes uBlock Origin.',
                'Yozora ist freie Software unter der GNU GPL v3 und enthält uBlock Origin.'),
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
