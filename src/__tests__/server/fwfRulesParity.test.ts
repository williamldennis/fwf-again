// The server (pb_hooks/lib/fwf.js) and the app must agree on game rules:
// how weather changes growth speed and what level a given XP total is.
// These tests load the server module with PocketBase's globals stubbed and
// compare it against the app's implementations.

import { XPService } from '../../services/xpService';
import { potsForLevel, harvestXP, unlockLevel } from '../../utils/progression';

// The shared jest setup wraps GrowthService; use the real class here.
const { GrowthService } = jest.requireActual('../../services/growthService');

(globalThis as any).$os = { getenv: () => '' };
(globalThis as any).$http = { send: jest.fn() };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fwf = require('../../../pb_hooks/lib/fwf.js');

/** Minimal stand-in for a PocketBase record. */
function record(fields: Record<string, any>) {
  const data = { ...fields };
  return {
    data,
    getFloat: (k: string) => Number(data[k]) || 0,
    getInt: (k: string) => Math.trunc(Number(data[k]) || 0),
    getBool: (k: string) => !!data[k],
    getString: (k: string) =>
      data[k] === undefined || data[k] === null ? '' : typeof data[k] === 'object' ? JSON.stringify(data[k]) : String(data[k]),
    set: (k: string, v: any) => {
      data[k] = v;
    },
  };
}

const plant = { growth_time_hours: 10, weather_bonus: { sunny: 2, cloudy: 1, rainy: 0.5 } };

describe('server and app rules match', () => {
  it.each(['Clear', 'Clouds', 'Rain', 'Drizzle', 'Mist', 'Fog', 'Haze', 'Snow', 'Thunderstorm', 'Tornado', ''])(
    'weather bonus for %s',
    (condition) => {
      expect(fwf.weatherBonus(plant.weather_bonus, condition)).toBe(
        GrowthService.getWeatherBonus(plant as any, condition)
      );
    }
  );

  it.each([0, 99, 100, 449, 450, 5700, 50800, 104700, 200000])('level for %i XP', (xp) => {
    expect(fwf.levelFromXP(xp)).toBe(XPService.calculateLevelFromXP(xp));
  });

  it.each([1, 2, 10, 49, 50])('XP to next level from %i', (level) => {
    expect(fwf.xpToNextLevel(level)).toBe(XPService.calculateXPToNextLevel(level));
  });
});

describe('progression rules match', () => {
  it.each([1, 4, 5, 9, 10, 50])('pots at level %i', (level) => {
    expect(fwf.potsForLevel(level)).toBe(potsForLevel(level));
  });

  it.each([0, 6, 38, undefined])('harvest XP for a plant worth %p', (points) => {
    const fields = points === undefined ? {} : { harvest_points: points };
    expect(fwf.harvestXP(record(fields))).toBe(harvestXP(fields as any));
  });

  it.each([undefined, 0, 1, 5, 10])('unlock level %p', (lvl) => {
    const fields = lvl === undefined ? {} : { unlock_level: lvl };
    expect(fwf.unlockLevel(record(fields))).toBe(unlockLevel(fields as any));
  });
});

describe('server growth accumulation', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600000).toISOString().replace('T', ' ');

  it('credits time since the last sync at the given weather', () => {
    const pp = record({ planted_at: hoursAgo(5), growth_hours: 1, growth_updated_at: hoursAgo(2) });
    const result = fwf.accumulateGrowth(pp, record(plant), 'Clear', now);
    expect(result.growthHours).toBeCloseTo(5); // 1 + 2h * 2
    expect(pp.data.growth_updated_at).toBe(now.toISOString());
    expect(result.isMature).toBe(false);
  });

  it('marks a plant mature once it has grown enough, and never un-matures it', () => {
    const pp = record({ planted_at: hoursAgo(5), growth_hours: 9, growth_updated_at: hoursAgo(1) });
    expect(fwf.accumulateGrowth(pp, record(plant), 'Clear', now).isMature).toBe(true);
    expect(pp.data.current_stage).toBe(5);

    const later = new Date(now.getTime() + 3600000);
    expect(fwf.accumulateGrowth(pp, record(plant), 'Rain', later).isMature).toBe(true);
  });

  it('starts from planted_at for plants from before growth tracking', () => {
    const pp = record({ planted_at: hoursAgo(4) });
    expect(fwf.accumulateGrowth(pp, record(plant), 'Rain', now).growthHours).toBeCloseTo(2);
  });

  it('matches what the app shows for the same history', () => {
    const synced = { planted_at: hoursAgo(6), growth_hours: 3, growth_updated_at: hoursAgo(2) };
    const server = fwf.accumulateGrowth(record(synced), record(plant), 'Clouds', now).growthHours;
    const app = GrowthService.getGrowthHours(synced as any, plant as any, 'Clouds', now);
    expect(server).toBeCloseTo(app);
  });
});
