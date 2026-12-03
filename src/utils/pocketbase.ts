import PocketBase from 'pocketbase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

const pocketbaseUrl = Constants.expoConfig?.extra?.pocketbaseUrl;

// Create PocketBase instance
export const pb = new PocketBase(pocketbaseUrl);

// Disable auto-cancellation to prevent request abortion errors
// The app makes many concurrent requests which causes cancellation spam
pb.autoCancellation(false);

// Flag to prevent clearing auth during initialization
let isInitializing = false;

// Set up auth persistence - only after user actions, not during init
pb.authStore.onChange(async (token, model) => {
    // Don't persist during initialization to avoid race conditions
    if (isInitializing) {
        console.log('[PocketBase] Skipping auth persist during init');
        return;
    }

    try {
        if (token && model) {
            // Save auth data when it changes
            const data = JSON.stringify({ token, model });
            await AsyncStorage.setItem('pb_auth', data);
            console.log('[PocketBase] Auth saved for user:', model.id);
        } else if (!token) {
            // Only clear if explicitly logged out (no token)
            await AsyncStorage.removeItem('pb_auth');
            console.log('[PocketBase] Auth cleared');
        }
    } catch (error) {
        console.error('[PocketBase] Error persisting auth:', error);
    }
});

/**
 * True when the server rejected the session itself (expired/revoked token or
 * deleted user), as opposed to a network failure. Only then do we log out.
 */
function isAuthRejection(err: any): boolean {
    const status = err?.status;
    return status === 401 || status === 403 || status === 404;
}

let lastRefreshAt = 0;
let refreshInFlight: Promise<void> | null = null;

/**
 * Refresh the auth token and user record in the background. Throttled, and a
 * network failure never logs the user out (they keep using the cached session).
 */
export function refreshAuthInBackground(minIntervalMs = 10 * 60 * 1000): Promise<void> {
    if (!pb.authStore.isValid) return Promise.resolve();
    if (refreshInFlight) return refreshInFlight;
    if (Date.now() - lastRefreshAt < minIntervalMs) return Promise.resolve();

    refreshInFlight = pb
        .collection('users')
        .authRefresh()
        .then(() => {
            lastRefreshAt = Date.now();
        })
        .catch(async (err) => {
            if (isAuthRejection(err)) {
                console.log('[PocketBase] Session rejected by server, signing out');
                await clearAuth();
            } else {
                console.log('[PocketBase] Auth refresh skipped (offline?):', err?.message);
            }
        })
        .finally(() => {
            refreshInFlight = null;
        });
    return refreshInFlight;
}

let initPromise: Promise<boolean> | null = null;

/**
 * Restore the saved session on app startup.
 *
 * Resolves as soon as the session is read from the device (no network wait),
 * so the first screen can route immediately; the token/user refresh happens in
 * the background. Safe to call from several places: it only runs once.
 */
export function initAuth(): Promise<boolean> {
    if (!initPromise) {
        initPromise = (async () => {
            isInitializing = true;
            try {
                const saved = await AsyncStorage.getItem('pb_auth');
                if (saved) {
                    const { token, model } = JSON.parse(saved);
                    pb.authStore.save(token, model);
                }
            } catch (error) {
                console.error('[PocketBase] Error restoring auth:', error);
            } finally {
                isInitializing = false;
            }

            if (!pb.authStore.isValid) {
                if (pb.authStore.token) await clearAuth();
                return false;
            }

            refreshAuthInBackground(0);
            return true;
        })();
    }
    return initPromise;
}

/**
 * Call one of the app's server routes (pb_hooks/fwf_garden.pb.js).
 */
export function fwfApi<T = any>(path: string, body?: Record<string, any>): Promise<T> {
    return pb.send<T>(`/api/fwf/${path}`, {
        method: body ? 'POST' : 'GET',
        ...(body ? { body } : {}),
    });
}

/**
 * Clear auth state (for logout)
 */
export async function clearAuth(): Promise<void> {
    pb.authStore.clear();
    await AsyncStorage.removeItem('pb_auth');
}

/**
 * Get the current authenticated user ID
 */
export function getCurrentUserId(): string | null {
    return pb.authStore.model?.id || null;
}

/**
 * Check if user is authenticated
 */
export function isAuthenticated(): boolean {
    return pb.authStore.isValid;
}

// Re-export types that will be commonly used
export type { RecordModel, RecordSubscription } from 'pocketbase';

/**
 * Get selfie URLs from a PocketBase user record
 * Converts file fields (selfie_sunny, selfie_cloudy, etc.) to URL format
 */
export function getSelfieUrls(record: any): Record<string, string> {
    if (!record) return {};

    const weatherTypes = ['sunny', 'cloudy', 'rainy', 'snowy', 'thunderstorm'];
    const selfieUrls: Record<string, string> = {};

    for (const weatherType of weatherTypes) {
        const fieldName = `selfie_${weatherType}`;
        const fileName = record[fieldName];

        if (fileName) {
            // PocketBase file URL format: /api/files/COLLECTION_ID/RECORD_ID/FILENAME
            selfieUrls[weatherType] = pb.files.getURL(record, fileName);
        }
    }

    return selfieUrls;
}
