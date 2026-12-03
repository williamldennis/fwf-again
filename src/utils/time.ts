/**
 * Milliseconds for a PocketBase timestamp ("2026-12-03 10:00:00.123Z", with a
 * space) or an ISO string. Luxon's fromISO rejects the space form, which
 * silently made every "is this newer?" comparison false.
 */
export function parsePocketBaseDate(value: string | null | undefined): number | null {
    if (!value) return null;
    const ms = Date.parse(String(value).trim().replace(" ", "T"));
    return Number.isNaN(ms) ? null : ms;
}

/** "just now", "5m ago", "3h ago", "2d ago" (rounded down, so never "60m ago"). */
export function timeAgo(value: string | null | undefined, now: number = Date.now()): string {
    const ms = parsePocketBaseDate(value);
    if (ms === null) return "";
    const minutes = Math.max(0, (now - ms) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${Math.floor(minutes)}m ago`;
    const hours = minutes / 60;
    if (hours < 24) return `${Math.floor(hours)}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
}
