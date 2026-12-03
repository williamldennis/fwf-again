/**
 * Background Widget Task
 * Registers a background task to update widgets periodically
 *
 * Note: This module gracefully handles the case when native modules
 * aren't available (e.g., in Expo Go or simulator without dev build)
 */

import { Platform } from "react-native";

// These modules require native code and may not be available in all environments
let BackgroundFetch: typeof import("expo-background-fetch") | null = null;
let TaskManager: typeof import("expo-task-manager") | null = null;

// Track if native modules are available
let nativeModulesAvailable = false;

try {
    BackgroundFetch = require("expo-background-fetch");
    TaskManager = require("expo-task-manager");
    nativeModulesAvailable = true;
} catch (error) {
    console.log("[BackgroundTask] Native modules not available (expected in Expo Go/simulator)");
}

const WIDGET_UPDATE_TASK = "widget-update-task";

// Only define the task if native modules are available
if (nativeModulesAvailable && TaskManager && BackgroundFetch) {
    const { pb, initAuth } = require("../utils/pocketbase");
    const { WidgetService } = require("./widgetService");

    TaskManager.defineTask(WIDGET_UPDATE_TASK, async () => {
        try {
            console.log("[BackgroundTask] Widget update task started");

            // Only run on iOS
            if (Platform.OS !== "ios") {
                return BackgroundFetch!.BackgroundFetchResult.NoData;
            }

            // A background launch may not have restored the session yet.
            await initAuth();

            // Check if user is authenticated
            if (!pb.authStore.isValid || !pb.authStore.model?.id) {
                console.log("[BackgroundTask] User not authenticated, skipping");
                return BackgroundFetch!.BackgroundFetchResult.NoData;
            }

            const userId = pb.authStore.model.id;

            // The user's record carries their current weather (kept fresh by
            // the app and by the server's weather cron) and city, so the widget
            // needs no weather API call. Two small requests, in parallel.
            const [userProfile, plants] = await Promise.all([
                pb.collection("users").getOne(userId, {
                    fields: "id,weather_condition,weather_temp,city_name",
                }),
                pb.collection("planted_plants").getFullList({
                    filter: pb.filter("garden_owner = {:userId} && harvested_at = null", { userId }),
                    expand: "plant",
                }),
            ]);

            const weatherCondition = userProfile?.weather_condition || "Unknown";

            // Update widget with timeline
            await WidgetService.updateWidgetWithGrowthTimeline(
                {
                    temperature: userProfile?.weather_temp || 72,
                    condition: weatherCondition,
                    cityName: userProfile?.city_name || "Your Location",
                },
                plants,
                weatherCondition
            );

            console.log("[BackgroundTask] Widget updated successfully");
            return BackgroundFetch!.BackgroundFetchResult.NewData;
        } catch (error) {
            console.error("[BackgroundTask] Widget update failed:", error);
            return BackgroundFetch!.BackgroundFetchResult.Failed;
        }
    });
}

/**
 * Register the background fetch task
 */
export const registerWidgetBackgroundTask = async (): Promise<void> => {
    if (!nativeModulesAvailable || !BackgroundFetch || !TaskManager) {
        console.log("[BackgroundTask] Native modules not available, skipping registration");
        return;
    }

    if (Platform.OS !== "ios") {
        console.log("[BackgroundTask] Background fetch only supported on iOS");
        return;
    }

    try {
        // Check if task is already registered
        const isRegistered = await TaskManager.isTaskRegisteredAsync(WIDGET_UPDATE_TASK);
        if (isRegistered) {
            console.log("[BackgroundTask] Widget update task already registered");
            return;
        }

        // Register background fetch task
        await BackgroundFetch.registerTaskAsync(WIDGET_UPDATE_TASK, {
            minimumInterval: 30 * 60, // 30 minutes (iOS may adjust this)
            stopOnTerminate: false,
            startOnBoot: true,
        });

        console.log("[BackgroundTask] Widget update task registered");
    } catch (error) {
        console.error("[BackgroundTask] Failed to register task:", error);
    }
};

/**
 * Unregister the background fetch task
 */
export const unregisterWidgetBackgroundTask = async (): Promise<void> => {
    if (!nativeModulesAvailable || !BackgroundFetch || !TaskManager) {
        return;
    }

    try {
        const isRegistered = await TaskManager.isTaskRegisteredAsync(WIDGET_UPDATE_TASK);
        if (isRegistered) {
            await BackgroundFetch.unregisterTaskAsync(WIDGET_UPDATE_TASK);
            console.log("[BackgroundTask] Widget update task unregistered");
        }
    } catch (error) {
        console.error("[BackgroundTask] Failed to unregister task:", error);
    }
};

/**
 * Check background fetch status
 */
export const getBackgroundFetchStatus = async (): Promise<number | null> => {
    if (!nativeModulesAvailable || !BackgroundFetch) {
        return null;
    }
    return await BackgroundFetch.getStatusAsync();
};

export default {
    registerWidgetBackgroundTask,
    unregisterWidgetBackgroundTask,
    getBackgroundFetchStatus,
    WIDGET_UPDATE_TASK,
};
