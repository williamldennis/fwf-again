// One number to follow: XP. Levels unlock plants and pots; planting is free.
// Keep in step with pb_hooks/lib/fwf.js (potsForLevel, harvestXP, unlockLevel);
// src/__tests__/server/fwfRulesParity.test.ts checks they agree.

export const BASE_HARVEST_XP = 20;

/** Pots in a garden for its owner's level: 3, a 4th at level 5, a 5th at 10. */
export function potsForLevel(level: number | null | undefined): number {
    const l = Number(level) || 1;
    return 3 + (l >= 5 ? 1 : 0) + (l >= 10 ? 1 : 0);
}

/** The next level that adds a pot, or null when all pots are open. */
export function nextPotLevel(level: number | null | undefined): number | null {
    const l = Number(level) || 1;
    if (l < 5) return 5;
    if (l < 10) return 10;
    return null;
}

/** XP for harvesting a plant: a base plus the plant's value. */
export function harvestXP(plant: { harvest_points?: number } | null | undefined): number {
    return BASE_HARVEST_XP + (Math.trunc(plant?.harvest_points || 0) || 0);
}

/** Level needed to plant it (1 = from the start). */
export function unlockLevel(plant: { unlock_level?: number } | null | undefined): number {
    return Math.max(1, Math.trunc(plant?.unlock_level || 1) || 1);
}

export function isUnlocked(plant: { unlock_level?: number } | null | undefined, level: number | null | undefined): boolean {
    return (Number(level) || 1) >= unlockLevel(plant);
}
