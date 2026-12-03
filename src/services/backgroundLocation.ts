/**
 * Background location ("Always" access).
 *
 * Weather follows the location the phone last reported. With only "While
 * Using" access that happens when the app opens, so someone who travels and
 * doesn't open the app keeps their old city's weather. With "Always", iOS
 * wakes the app after a big move (about 1 km or more, using the low-power
 * significant-change service) and we report the new spot to the server, which
 * refreshes the weather.
 *
 * "Always" is optional. If the user declines, nothing here runs and the app
 * keeps reporting location whenever it opens.
 *
 * This module must be imported at startup (the root layout) so the task is
 * defined when iOS relaunches the app in the background.
 */

import * as Location from "expo-location";

let TaskManager: typeof import("expo-task-manager") | null = null;
try {
    TaskManager = require("expo-task-manager");
} catch {
    // Not available in Expo Go or some test environments.
}

export const BACKGROUND_LOCATION_TASK = "fwf-background-location";

// Below this the server won't even save the move, so don't send it.
const MIN_MOVE_METERS = 1000;

type Coords = { latitude: number; longitude: number };
let lastSent: Coords | null = null;

/** Rough distance in meters between two points (fine for ~km scales). */
export function metersBetween(a: Coords, b: Coords): number {
    const R = 6371000;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b.latitude - a.latitude);
    const dLon = toRad(b.longitude - a.longitude);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

/** Handles one batch of background locations. Exported for tests. */
export async function handleBackgroundLocations(locations: Location.LocationObject[] | undefined): Promise<void> {
    const latest = locations && locations.length > 0 ? locations[locations.length - 1] : null;
    if (!latest) return;
    const here = { latitude: latest.coords.latitude, longitude: latest.coords.longitude };
    if (lastSent && metersBetween(lastSent, here) < MIN_MOVE_METERS) return;

    // Loaded lazily so a background launch only pulls in what it needs.
    const { pb, initAuth } = require("../utils/pocketbase");
    const { WeatherService } = require("./weatherService");

    // A background launch may not have restored the session yet.
    await initAuth();
    if (!pb.authStore.isValid || !pb.authStore.model?.id) return;

    await WeatherService.updateLocation(here.latitude, here.longitude);
    lastSent = here;
}

/** For tests. */
export function resetBackgroundLocationState() {
    lastSent = null;
}

if (TaskManager && !TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
    TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }: any) => {
        if (error) {
            console.warn("[BackgroundLocation] Task error:", error.message);
            return;
        }
        try {
            await handleBackgroundLocations(data?.locations);
        } catch (err) {
            console.warn("[BackgroundLocation] Could not report location:", err);
        }
    });
}

async function isRunning(): Promise<boolean> {
    try {
        return await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    } catch {
        return false;
    }
}

async function start(): Promise<void> {
    if (!TaskManager || (await isRunning())) return;
    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
        // Weather is city-level; low accuracy keeps GPS off and battery use low.
        accuracy: Location.Accuracy.Low,
        distanceInterval: MIN_MOVE_METERS,
        deferredUpdatesDistance: MIN_MOVE_METERS,
        deferredUpdatesInterval: 15 * 60 * 1000,
        pausesUpdatesAutomatically: true,
        activityType: Location.ActivityType.Other,
        showsBackgroundLocationIndicator: false,
    });
}

/** Stops background updates (on sign-out, or if "Always" was revoked). */
export async function stopBackgroundLocation(): Promise<void> {
    lastSent = null;
    if (await isRunning()) {
        await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => {});
    }
}

/**
 * Asks for "Always" (after "While Using" was granted) and starts background
 * updates if allowed. Returns whether it's on. Never throws: declining is fine.
 */
export async function requestBackgroundLocation(): Promise<boolean> {
    try {
        const { status } = await Location.requestBackgroundPermissionsAsync();
        if (status !== "granted") return false;
        await start();
        return true;
    } catch (err) {
        console.warn("[BackgroundLocation] Could not enable:", err);
        return false;
    }
}

/**
 * Call when the app opens with a signed-in user: starts updates if "Always" is
 * granted (including people who allowed it before this existed), and stops
 * them if it was turned off in Settings. Doesn't prompt.
 */
export async function syncBackgroundLocation(): Promise<void> {
    try {
        const { status } = await Location.getBackgroundPermissionsAsync();
        if (status === "granted") {
            await start();
        } else {
            await stopBackgroundLocation();
        }
    } catch (err) {
        console.warn("[BackgroundLocation] Could not sync:", err);
    }
}
