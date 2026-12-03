import { useEffect, useRef } from "react";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { registerForPushNotificationsAsync } from "../services/notificationService";

type ResponseSubscription = ReturnType<
    typeof Notifications.addNotificationResponseReceivedListener
>;

/**
 * Registers the current device for push notifications once the user is
 * authenticated, and routes notification taps into the app.
 */
export function usePushNotifications(userId: string | null) {
    const responseListener = useRef<ResponseSubscription | null>(null);

    // Register (and persist) the Expo push token for this user.
    useEffect(() => {
        if (!userId) return;
        registerForPushNotificationsAsync(userId);
    }, [userId]);

    // Handle taps on notifications (foreground, background, or cold start).
    useEffect(() => {
        responseListener.current =
            Notifications.addNotificationResponseReceivedListener((response) => {
                const type = response?.notification?.request?.content?.data?.type;
                // "Bob planted in your garden" opens the activity log. navigate()
                // (not replace) so an open home screen isn't torn down and
                // reloaded from scratch.
                if (type === "garden_activity") {
                    router.navigate("/home?open=activity");
                } else {
                    router.navigate("/home");
                }
            });

        return () => {
            responseListener.current?.remove();
        };
    }, []);
}

export default usePushNotifications;
