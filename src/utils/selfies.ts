import { getWeatherSelfieKey } from "./weatherUtils";

export const SELFIE_KEYS = ["sunny", "cloudy", "rainy", "snowy", "thunderstorm"] as const;
export type SelfieKey = (typeof SELFIE_KEYS)[number];

export function isSelfieKey(value: unknown): value is SelfieKey {
    return typeof value === "string" && (SELFIE_KEYS as readonly string[]).includes(value);
}

/** Selfie slot for a weather condition ("Rain" -> "rainy"); sunny when unknown. */
export function selfieKeyForWeather(condition: string | null | undefined): SelfieKey {
    const key = condition ? getWeatherSelfieKey(condition) : "sunny";
    return isSelfieKey(key) ? key : "sunny";
}

/**
 * Signup needs one selfie (today's weather); the rest are added when that
 * weather happens. A user record counts as done with any selfie.
 */
export function hasAnySelfie(record: Record<string, any> | null | undefined): boolean {
    if (!record) return false;
    return SELFIE_KEYS.some((key) => {
        const value = record[`selfie_${key}`];
        return typeof value === "string" && value.length > 0;
    });
}

/**
 * The selfie to show for a weather condition: the matching one, else any
 * selfie the person has, so cards never show an empty face.
 */
export function pickSelfieUrl(
    urls: Record<string, string> | null | undefined,
    condition: string | null | undefined
): string | undefined {
    if (!urls) return undefined;
    const exact = urls[selfieKeyForWeather(condition)];
    if (exact) return exact;
    for (const key of SELFIE_KEYS) {
        if (urls[key]) return urls[key];
    }
    return undefined;
}

/** The selfie slot for today's weather if it's still empty, else null. */
export function missingSelfieForWeather(
    urls: Record<string, string> | null | undefined,
    condition: string | null | undefined
): SelfieKey | null {
    if (!condition) return null;
    const key = selfieKeyForWeather(condition);
    return urls && urls[key] ? null : key;
}
