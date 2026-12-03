import { pb } from "../utils/pocketbase";

/**
 * PocketBase realtime runs over Server-Sent Events, which React Native doesn't
 * ship. react-native-sse provides an EventSource the PocketBase SDK can use
 * (this is the polyfill PocketBase recommends for React Native).
 * Call once at app start.
 */
let installed = false;
export function installRealtime() {
    if (installed) return;
    installed = true;
    const g = globalThis as any;
    if (typeof g.EventSource === "undefined") {
        try {
            g.EventSource = require("react-native-sse").default;
        } catch (err) {
            console.warn("[Realtime] EventSource polyfill unavailable; using refresh-on-foreground only", err);
        }
    }
}

export function isRealtimeAvailable(): boolean {
    return typeof (globalThis as any).EventSource !== "undefined";
}

/** True while the realtime connection is up (so periodic polling can be skipped). */
export function isRealtimeConnected(): boolean {
    try {
        return isRealtimeAvailable() && pb.realtime.isConnected;
    } catch {
        return false;
    }
}

export type RealtimeAction = "create" | "update" | "delete";

/**
 * Subscribe to changes on records matching `filter` (evaluated on the server,
 * so only relevant events are sent). Returns a function that removes just this
 * subscription; other screens' subscriptions to the same collection stay up.
 */
export function subscribeToRecords<T = any>(
    collection: string,
    filter: string,
    onChange: (action: RealtimeAction, record: T) => void,
    options: { expand?: string; fields?: string } = {}
): () => void {
    if (!isRealtimeAvailable()) return () => {};

    let unsubscribe: (() => Promise<void>) | null = null;
    let cancelled = false;

    pb.collection(collection)
        .subscribe<T>("*", (e) => onChange(e.action as RealtimeAction, e.record), { filter, ...options })
        .then((unsub) => {
            if (cancelled) {
                unsub().catch(() => {});
            } else {
                unsubscribe = unsub;
            }
        })
        .catch((err) => {
            console.warn(`[Realtime] Could not subscribe to ${collection}:`, err?.message || err);
        });

    return () => {
        cancelled = true;
        if (unsubscribe) {
            unsubscribe().catch(() => {});
            unsubscribe = null;
        }
    };
}
