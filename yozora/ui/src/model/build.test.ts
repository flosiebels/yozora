import { describe, expect, it } from 'vitest';
import { buildAgeDays, buildAgeLabel, buildNote } from './build';

const DAY = 86_400_000;

describe('how old a build is', () => {
  it('is counted in whole days from when it was built', () => {
    expect(buildAgeDays(1000 * DAY, 1000 * DAY)).toBe(0);
    expect(buildAgeDays(1000 * DAY, 1001.9 * DAY)).toBe(1);
    expect(buildAgeDays(1000 * DAY, 1030 * DAY)).toBe(30);
  });

  it('is nothing for a time that is not known, or yet to come', () => {
    expect(buildAgeDays(null, 5 * DAY)).toBe(0);
    expect(buildAgeDays(0, 5 * DAY)).toBe(0);
    expect(buildAgeDays(Number.NaN, 5 * DAY)).toBe(0);
    expect(buildAgeDays(9 * DAY, 5 * DAY)).toBe(0);
  });

  it('is said in days, weeks and months', () => {
    expect(buildAgeLabel(1)).toBe('1 day');
    expect(buildAgeLabel(9)).toBe('9 days');
    expect(buildAgeLabel(30)).toBe('4 weeks');
    expect(buildAgeLabel(83)).toBe('11 weeks');
    expect(buildAgeLabel(200)).toBe('6 months');
  });
});

describe('what a build says of its age', () => {
  it('says nothing for four weeks', () => {
    expect(buildNote(0)).toBeNull();
    expect(buildNote(27)).toBeNull();
  });

  it('says from four weeks on that a newer build is likely out', () => {
    expect(buildNote(28)).toMatchObject({ level: 'aging', short: 'This build is 4 weeks old' });
    expect(buildNote(55)?.level).toBe('aging');
  });

  it('says from eight weeks on that it should be replaced', () => {
    const note = buildNote(56);
    expect(note).toMatchObject({ level: 'old', short: 'This build is 8 weeks old' });
    expect(note?.long).toMatch(/should not be used on the open web/);
  });
});
