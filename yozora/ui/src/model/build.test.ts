import { describe, expect, it } from 'vitest';
import { buildAgeDays, buildAgeLabel, buildNote } from './build';

const DAY = 86_400_000;

describe('build age', () => {
  it('is counted in whole days since the build', () => {
    expect(buildAgeDays(1000 * DAY, 1000 * DAY)).toBe(0);
    expect(buildAgeDays(1000 * DAY, 1001.9 * DAY)).toBe(1);
    expect(buildAgeDays(1000 * DAY, 1030 * DAY)).toBe(30);
  });

  it('is empty for an unknown or future time', () => {
    expect(buildAgeDays(null, 5 * DAY)).toBe(0);
    expect(buildAgeDays(0, 5 * DAY)).toBe(0);
    expect(buildAgeDays(Number.NaN, 5 * DAY)).toBe(0);
    expect(buildAgeDays(9 * DAY, 5 * DAY)).toBe(0);
  });

  it('is shown in days, weeks and months', () => {
    expect(buildAgeLabel(1)).toBe('1 day');
    expect(buildAgeLabel(9)).toBe('9 days');
    expect(buildAgeLabel(30)).toBe('4 weeks');
    expect(buildAgeLabel(83)).toBe('11 weeks');
    expect(buildAgeLabel(200)).toBe('6 months');
  });
});

describe('build age notice', () => {
  it('says nothing for the first four weeks', () => {
    expect(buildNote(0)).toBeNull();
    expect(buildNote(27)).toBeNull();
  });

  it('says a newer build is likely out from four weeks on', () => {
    expect(buildNote(28)).toMatchObject({ level: 'aging', short: 'This build is 4 weeks old' });
    expect(buildNote(55)?.level).toBe('aging');
  });

  it('says to update from eight weeks on', () => {
    const note = buildNote(56);
    expect(note).toMatchObject({ level: 'old', short: 'This build is 8 weeks old' });
    expect(note?.long).toMatch(/should not be used on the open web/);
  });
});
