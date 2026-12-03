import { potsForLevel, nextPotLevel, harvestXP, unlockLevel, isUnlocked } from '../../utils/progression';

describe('progression (XP only)', () => {
  it('gardens get a 4th pot at level 5 and a 5th at 10', () => {
    expect([1, 4, 5, 9, 10, 30].map(potsForLevel)).toEqual([3, 3, 4, 4, 5, 5]);
    expect([1, 5, 10].map(nextPotLevel)).toEqual([5, 10, null]);
    expect(potsForLevel(undefined)).toBe(3);
  });

  it('harvest pays 20 XP plus the plant value', () => {
    expect(harvestXP({ harvest_points: 6 })).toBe(26); // Sunflower
    expect(harvestXP({ harvest_points: 38 })).toBe(58); // Pine Tree
    expect(harvestXP(undefined)).toBe(20);
  });

  it('plants unlock by level; missing levels mean available from the start', () => {
    expect(unlockLevel({})).toBe(1);
    expect(isUnlocked({ unlock_level: 10 }, 9)).toBe(false);
    expect(isUnlocked({ unlock_level: 10 }, 10)).toBe(true);
    expect(isUnlocked({}, undefined)).toBe(true);
  });
});
