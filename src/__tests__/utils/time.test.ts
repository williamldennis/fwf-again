import { DateTime } from 'luxon';
import { parsePocketBaseDate, timeAgo } from '../../utils/time';

describe('PocketBase timestamps', () => {
  it('parses the space-separated form PocketBase returns', () => {
    expect(parsePocketBaseDate('2026-12-03 10:00:00.123Z')).toBe(Date.parse('2026-12-03T10:00:00.123Z'));
    expect(parsePocketBaseDate('2026-12-03T10:00:00Z')).toBe(Date.parse('2026-12-03T10:00:00Z'));
    expect(parsePocketBaseDate('')).toBeNull();
    expect(parsePocketBaseDate('not a date')).toBeNull();
  });

  it('is why the red dot never lit: the old Luxon parse rejected this format', () => {
    const real = jest.requireActual('luxon').DateTime as typeof DateTime;
    expect(real.fromISO('2026-12-03 10:00:00.123Z').isValid).toBe(false);
  });

  it('rounds down, so an item 59.6 minutes old is not "60m ago"', () => {
    const now = Date.parse('2026-12-03T12:00:00Z');
    expect(timeAgo('2026-12-03 11:59:30.000Z', now)).toBe('just now');
    expect(timeAgo('2026-12-03 11:00:24.000Z', now)).toBe('59m ago');
    expect(timeAgo('2026-12-02 12:30:00.000Z', now)).toBe('23h ago');
    expect(timeAgo('2026-11-30 12:00:00.000Z', now)).toBe('3d ago');
    expect(timeAgo(undefined, now)).toBe('');
  });
});
