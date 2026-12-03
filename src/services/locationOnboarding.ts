import * as Location from "expo-location";
import { pb } from "../utils/pocketbase";
import { WeatherService } from "./weatherService";
import { requestBackgroundLocation } from "./backgroundLocation";

export type ApproveLocationResult =
    | { ok: true }
    | { ok: false; title: string; message: string };

/**
 * Onboarding's location step. Asks for "While Using" (required), then offers
 * "Always" (optional) so weather follows the user when they travel with the
 * app closed. Declining "Always" is fine: the app reports location whenever it
 * opens. Saving the location through the server also fetches weather right
 * away, so the first selfie and the garden open with today's weather.
 */
export async function approveLocation(): Promise<ApproveLocationResult> {
    try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") {
            return {
                ok: false,
                title: "Permission denied",
                message: "You need to allow location access to continue.",
            };
        }

        const user = pb.authStore.model;
        if (!user) {
            return { ok: false, title: "Could not get user info.", message: "Please sign in again." };
        }

        const location = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
        });
        const { latitude, longitude } = location.coords;

        await pb.collection("users").update(user.id, { location_approved: true });
        try {
            await WeatherService.updateLocation(latitude, longitude);
        } catch {
            // Weather can catch up later; the location itself must be saved.
            await pb.collection("users").update(user.id, { latitude, longitude });
        }
        // Optional; never blocks onboarding.
        await requestBackgroundLocation();
        return { ok: true };
    } catch (error: any) {
        return {
            ok: false,
            title: "Couldn't get your location",
            message: error?.message || "Please try again.",
        };
    }
}
