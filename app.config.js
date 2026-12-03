import "dotenv/config";

export default ({ config }) => ({
    ...config,
    name: "fwf",
    slug: "fwf",
    version: "1.0.21",
    orientation: "portrait",
    icon: "./assets/images/icon.png",
    scheme: "fwf",
    userInterfaceStyle: "automatic",
    newArchEnabled: false,
    ios: {
        ...config.ios,
        supportsTablet: true,
        bundleIdentifier: "com.willydennis.fwf",
        buildNumber: "1",
        infoPlist: {
            NSContactsUsageDescription:
                "This app needs access to your contacts to help you connect with friends.",
            NSLocationWhenInUseUsageDescription:
                "This app needs your location to show you the weather.",
            NSLocationAlwaysAndWhenInUseUsageDescription:
                "Allow Always so your garden grows with your weather when you travel, even if the app is closed. We only check for big moves (about 1 km).",
            NSLocationAlwaysUsageDescription:
                "Allow Always so your garden grows with your weather when you travel, even if the app is closed. We only check for big moves (about 1 km).",
            NSCameraUsageDescription: "This app needs your camera to take selfies.",
            ITSAppUsesNonExemptEncryption: false,
            // fetch: widget updates. location: report big moves with "Always" access.
            UIBackgroundModes: ["fetch", "location"],
        },
    },
    android: {
        ...config.android,
        adaptiveIcon: {
            foregroundImage: "./assets/images/adaptive-icon.png",
            backgroundColor: "#ffffff",
        },
        edgeToEdgeEnabled: true,
        package: "com.willydennis.fairweatherfriends",
        permissions: [
            ...(config.android?.permissions || []),
            "ACCESS_FINE_LOCATION",
            "ACCESS_BACKGROUND_LOCATION",
        ],
    },
    web: {
        bundler: "metro",
        output: "static",
        favicon: "./assets/images/favicon.png",
    },
    plugins: [
        "expo-router",
        "expo-notifications",
        [
            "expo-location",
            {
                isIosBackgroundLocationEnabled: true,
                // No persistent notification on Android; updates arrive a few
                // times an hour there, which is plenty for weather.
                isAndroidBackgroundLocationEnabled: true,
                isAndroidForegroundServiceEnabled: false,
            },
        ],
        [
            "expo-splash-screen",
            {
                image: "./assets/images/splash-icon.png",
                imageWidth: 200,
                resizeMode: "contain",
                backgroundColor: "#ffffff",
            },
        ],
        "expo-video",
        [
            "expo-widgets",
            {
                bundleIdentifier: "com.willydennis.fwf.widgets",
                groupIdentifier: "group.com.willydennis.fwf",
                // Include widget assets in the extension bundle
                assets: ["./widgets/assets"],
                widgets: [
                    {
                        name: "WeatherWidget",
                        displayName: "FWF Weather",
                        description: "Your weather and garden status at a glance",
                        supportedFamilies: [
                            "systemSmall",
                            "systemMedium",
                            "systemLarge",
                            "accessoryRectangular",
                            "accessoryCircular",
                            "accessoryInline",
                        ],
                    },
                ],
            },
        ],
    ],
    experiments: {
        typedRoutes: true,
    },
    extra: {
        pocketbaseUrl:
            process.env.EXPO_PUBLIC_POCKETBASE_URL ||
            "http://localhost:8080",
        router: {},
        eas: {
            projectId: "85aaf47f-aa13-4b69-a2e4-42d51a2cef36",
        },
    },
});
