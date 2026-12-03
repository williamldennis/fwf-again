import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import {
    View,
    Text,
    Alert,
    TouchableOpacity,
    FlatList,
    Dimensions,
    Share,
    Image,
    AppState,
} from "react-native";
// @ts-ignore
import tzlookup from "tz-lookup";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { pb, clearAuth } from "../utils/pocketbase";
import { useHeaderHeight } from "@react-navigation/elements";

// Import our custom hooks
import { useAuth } from "../hooks/useAuth";
import { usePushNotifications } from "../hooks/usePushNotifications";
import { unregisterPushNotificationsAsync } from "../services/notificationService";
import { useUserProfile } from "../hooks/useUserProfile";
import { useFriends } from "../hooks/useFriends";
import { useGardenData } from "../hooks/useGardenData";
import { useAvailablePlants } from "../hooks/useAvailablePlants";
import { useXP } from "../hooks/useXP";
import { useGardenRewards } from "../hooks/useGardenRewards";
import { useStableCallback } from "../hooks/useStableCallback";
import { isUnlocked, potsForLevel, unlockLevel } from "../utils/progression";
import { useWeatherData, getBackgroundColor } from "../hooks/useWeatherData";
import { XPService } from "../services/xpService";
import XPToast from "../components/XPToast";
import AchievementToast from "../components/AchievementToast";

import GardenArea from "../components/GardenArea";
import PlantPicker from "../components/PlantPicker";
import PlantDetailsModal, { HarvestInfo } from "../components/PlantDetailsModal";
import UserCard from "../components/UserCard";
import FriendCard from "../components/FriendCard";
import AddFriendsCard from "../components/AddFriendsCard";
import CardStack from "../components/CardStack";
import SelfiePrompt from "../components/SelfiePrompt";
import DropdownMenu from "../components/DropdownMenu";
import HeaderBar from "../components/HeaderBar";
// SkeletonCard removed - using simple loading indicator instead to prevent UI jumping
import AchievementDrawer from "../components/AchievementDrawer";
import WeatherModal from "../components/WeatherModal";
import ActivityLogModal from "../components/ActivityLogModal";
import GardenProfileModal from "../components/GardenProfileModal";
import SparkleParticles from "../components/SparkleParticles";
import { Plant } from "../types/garden";
import { GrowthService } from "../services/growthService";
import { TimeCalculationService } from "../services/timeCalculationService";
import { HourlyForGraph, WeatherService } from "../services/weatherService";
import { toDisplayWeather } from "../utils/weatherDisplay";
import { isRealtimeConnected } from "../services/realtime";
import { ContactsService, Friend } from "../services/contactsService";
import FiveDayForecast from "../components/FiveDayForecast";
import { analytics } from "../services/analyticsService";
import { GardenService } from "../services/gardenService";
import { AchievementService } from "../services/achievementService";
import { ActivityService, GardenActivity, isFromSomeoneElse, mergeActivities } from "../services/activityService";
import { WidgetService } from "../services/widgetService";
import { registerWidgetBackgroundTask } from "../services/backgroundWidgetTask";
import { stopBackgroundLocation, syncBackgroundLocation } from "../services/backgroundLocation";
import * as Haptics from "expo-haptics";

const getWeatherGradient = (weatherCondition: string) => {
    switch (weatherCondition?.toLowerCase()) {
        case "clear":
            return ["#FFD700", "#FFA500"]; // Yellow to orange
        case "clouds":
            return ["#E8E8E8", "#B0B0B0"]; // Light gray to darker gray
        case "rain":
            return ["#4A90E2", "#7B68EE"]; // Blue to purple
        case "snow":
            return ["#F0F8FF", "#E6E6FA"]; // Light blue to lavender
        case "thunderstorm":
            return ["#2C3E50", "#34495E"]; // Dark blue-gray
        case "drizzle":
            return ["#87CEEB", "#4682B4"]; // Sky blue to steel blue
        case "mist":
        case "fog":
            return ["#D3D3D3", "#A9A9A9"]; // Light gray to dark gray
        case "haze":
            return ["#F5F5DC", "#DEB887"]; // Beige to burlywood
        default:
            return ["#E8E8E8", "#B0B0B0"]; // Default gray
    }
};

const getInitials = (name: string) => {
    if (!name || name === "Unknown") return "?";
    return name
        .split(" ")
        .map((word) => word.charAt(0))
        .join("")
        .toUpperCase()
        .slice(0, 2);
};

const Avatar = ({ name, size = 40 }: { name: string; size?: number }) => {
    const initials = getInitials(name);
    const backgroundColor = name === "Unknown" ? "#999" : "#007AFF";

    return (
        <View
            className="justify-center items-center mr-3"
            style={{
                width: size,
                height: size,
                borderRadius: size / 2,
                backgroundColor,
            }}
        >
            <Text
                className="font-bold text-white"
                style={{
                    fontSize: size * 0.4,
                }}
            >
                {initials}
            </Text>
        </View>
    );
};

const WEATHER_CARD_HEIGHT = 540; // adjust as needed for your weather card height

// Utility to aggregate 3-hourly forecast to 5 daily objects
function aggregateToFiveDay(forecastList: any[]): any[] {
    return WeatherService.aggregateToFiveDay(forecastList);
}

export default function Home() {
    // Use our custom hooks
    const { user, currentUserId } = useAuth();
    // Register this device for garden-activity push notifications once authed.
    usePushNotifications(currentUserId);
    const {
        profile: userProfile,
        weatherLoading: profileWeatherLoading,
        profileLoading,
        refreshProfile,
    } = useUserProfile(currentUserId);
    // check if need to display friendsLoading in ui, when cached data is served while new data is being fetched 
    const { friends, refreshFriends, loading: friendsLoading } = useFriends(currentUserId);
    const {
        plantedPlants,
        updateSingleGarden,
        upsertPlant,
        removePlant,
        updateAllGardens,
        updateGrowth,
    } = useGardenData(currentUserId, friends);
    const {
        availablePlants,
        fetchPlants,
        refreshPlants,
        loading: availablePlantsLoading,
    } = useAvailablePlants();
    const {
        weather,
        forecast,
        hourly,
        daily,
        hourlyForGraph,
        cityName,
        timezone: weatherTimezone,
        backgroundColor,
        loading: weatherLoading,
        error: weatherError,
        lastUpdated,
        fetchWeatherData,
        refreshWeather,
        clearError: clearWeatherError,
    } = useWeatherData(
        userProfile?.latitude,
        userProfile?.longitude,
        currentUserId
    );


    // Debug logging for location updates
    useEffect(() => {
        console.log("[Home] 📍 Location debug:", {
            userProfileLat: userProfile?.latitude,
            userProfileLon: userProfile?.longitude,
            currentUserId: !!currentUserId,
            weatherLoading,
            weather: !!weather,
        });
    }, [
        userProfile?.latitude,
        userProfile?.longitude,
        currentUserId,
        weatherLoading,
        weather,
    ]);

    // Register background task for widget updates (runs once on mount)
    useEffect(() => {
        registerWidgetBackgroundTask();
    }, []);

    // Update iOS widget when weather or plant data changes
    // Uses timeline updates so widget shows plant growth even when app is closed
    useEffect(() => {
        const updateWidgetData = async () => {
            if (!weather || !currentUserId) return;

            // Get user's plants
            const userPlants = plantedPlants[currentUserId] || [];

            // Get weather condition string
            const weatherCondition = weather.weather?.[0]?.main || "Unknown";

            // Update widget with timeline for growth progression
            await WidgetService.updateWidgetWithGrowthTimeline(
                {
                    temperature: weather.temp || 72,
                    condition: weatherCondition,
                    cityName: cityName || "Your Location",
                },
                userPlants,
                weatherCondition
            );
        };

        updateWidgetData();
    }, [weather, plantedPlants, currentUserId, cityName]);

    // XP data hook
    const {
        xpData,
        loading: xpLoading,
        error: xpError,
        refreshXP,
    } = useXP(currentUserId);

    // XP, achievements and their toasts for planting, harvesting and daily use
    const {
        awardDailyXP,
        awardPlantingXP,
        awardHarvestingXP,
        showXPToast,
        setShowXPToast,
        xpToastMessage,
        setXpToastMessage,
        xpToastSubtitle,
        setXpToastSubtitle,
        xpToastAmount,
        setXpToastAmount,
        showAchievementToast,
        setShowAchievementToast,
        achievementToastData,
        setAchievementToastData,
        achievementRefreshTrigger,
        setAchievementRefreshTrigger,
    } = useGardenRewards({ currentUserId, availablePlants, refreshXP });

    // Local state for UI interactions
    const [showMenu, setShowMenu] = useState(false);
    const [refreshingContacts, setRefreshingContacts] = useState(false);
    const headerHeight = useHeaderHeight();
    const screenHeight = Dimensions.get("window").height;
    const screenWidth = Dimensions.get("window").width;
    const cardWidth = screenWidth; // Full width for TikTok-style scroll
    const [forecastSummary, setForecastSummary] = useState<string>("");
    const [showPlantPicker, setShowPlantPicker] = useState(false);
    const [showPlantDetails, setShowPlantDetails] = useState(false);
    const [selectedFriendId, setSelectedFriendId] = useState<string | null>(
        null
    );
    const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
    const [selectedPlant, setSelectedPlant] = useState<any>(null);
    const [selectedPlanterName, setSelectedPlanterName] =
        useState<string>("Unknown");

    // Harvest sparkle animation state
    const [showHarvestSparkle, setShowHarvestSparkle] = useState(false);
    const [harvestSparklePosition, setHarvestSparklePosition] = useState({ x: 0, y: 0 });
    const [harvestedPlantName, setHarvestedPlantName] = useState("");
    const [harvestedPlantXP, setHarvestedPlantXP] = useState(0);
    // Store pot position when plant is tapped for sparkle animation origin
    const [lastTappedPotPosition, setLastTappedPotPosition] = useState<{ x: number; y: number } | null>(null);

    const [activities, setActivities] = useState<GardenActivity[]>([]);
    const [hasNewActivity, setHasNewActivity] = useState(false);

    // Activity log modal state
    const [showActivityLogModal, setShowActivityLogModal] = useState(false);
    const activityLogOpenRef = useRef(false);
    activityLogOpenRef.current = showActivityLogModal;

    // One live subscription feeds the log (open or not) and the red dot.
    const handleNewActivity = useCallback((newActivity: GardenActivity) => {
        setActivities((prev) => mergeActivities([newActivity], prev));
        if (
            currentUserId &&
            !activityLogOpenRef.current &&
            isFromSomeoneElse(newActivity, currentUserId)
        ) {
            setHasNewActivity(true);
        }
    }, [currentUserId]);

    // User's 5-day forecast data
    const userFiveDayData = useMemo(() => {
        try {
            return aggregateToFiveDay(forecast);
        } catch (error) {
            console.warn("[Forecast] Error aggregating forecast data:", error);
            return [];
        }
    }, [forecast]);

    // Friend forecast cache - updated to store complete weather data
    const [friendForecasts, setFriendForecasts] = useState<
        Record<
            string,
            {
                forecast: any[];
                hourly: any[];
                daily: any[];
                hourlyForGraph: any[];
                timezone?: string;
            }
        >
    >({});

    // Track which friends we've already started fetching weather for
    // This prevents duplicate fetches when the component re-renders
    const fetchedFriendIdsRef = useRef<Set<string>>(new Set());

    // Achievement drawer state
    const [showAchievementDrawer, setShowAchievementDrawer] = useState(false);

    // Garden profile modal state
    const [showGardenProfileModal, setShowGardenProfileModal] = useState(false);

    // Weather modal state
    const [showWeatherModal, setShowWeatherModal] = useState(false);

    // A friend's forecast, fetched once per session when their card needs it.
    // The server already stores it (refreshed every 30 min); no OpenWeather call.
    const fetchFriendForecast = useCallback(async (friend: any) => {
        if (!friend?.id) return;
        if (fetchedFriendIdsRef.current.has(friend.id)) return;
        fetchedFriendIdsRef.current.add(friend.id);

        try {
            const byUser = await WeatherService.getWeatherForUsers([friend.id]);
            const stored = byUser[friend.id];
            if (!stored) {
                fetchedFriendIdsRef.current.delete(friend.id);
                return;
            }
            const display = toDisplayWeather(stored, friend.latitude, friend.longitude);
            setFriendForecasts((prev) => ({
                ...prev,
                [friend.id]: {
                    forecast: display.forecast,
                    hourly: display.hourly || [],
                    daily: display.daily || [],
                    hourlyForGraph: display.hourlyForGraph,
                    timezone: display.timezone,
                },
            }));
        } catch (e) {
            // Allow a retry next time the card asks
            fetchedFriendIdsRef.current.delete(friend.id);
            console.warn(`[Friends] Could not load forecast for ${friend.contact_name}:`, e);
        }
    }, []);

    // Logout handler
    const handleLogout = async () => {
        try {
            // Stop delivering pushes to this device for the signed-out account.
            if (currentUserId) {
                await unregisterPushNotificationsAsync(currentUserId);
            }
            await stopBackgroundLocation();
            await clearAuth();
            router.replace("/login");
        } catch (error: any) {
            Alert.alert("Logout failed", error?.message || "Unknown error");
        }
    };

    // Refresh contacts handler
    const handleRefreshContacts = async () => {
        setRefreshingContacts(true);
        try {
            const result = await ContactsService.refreshContacts();

            if (!result.success) {
                Alert.alert(
                    "Error",
                    result.error || "Failed to refresh contacts"
                );
                return;
            }

            Alert.alert("Success", `Refreshed ${result.contactCount} contacts`);

            // Refresh the friends list
            await refreshFriends();
        } catch (error) {
            Alert.alert(
                "Error",
                "Failed to refresh contacts. Please try again."
            );
            console.error("Refresh contacts error:", error);
        } finally {
            setRefreshingContacts(false);
            setShowMenu(false);
        }
    };

    // Initialize app on mount and set up periodic growth updates
    const hasInitialized = useRef(false);
    const growthIntervalRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        if (!hasInitialized.current) {
            console.log("[App] 🚀 Starting app initialization...");
            hasInitialized.current = true;

            // Gardens load on their own (useGardenData); growth itself is
            // credited on the server.

            // Award daily XP on app launch
            console.log(
                "[App] 🎯 Attempting daily XP award, currentUserId:",
                currentUserId
            );
            if (currentUserId) {
                console.log("[App] 🎯 Calling awardDailyXP...");
                awardDailyXP();
            } else {
                console.log("[App] ⏳ No currentUserId yet, skipping daily XP");
            }

            // Every 5 minutes while the app is open: one request to pick up
            // friends' planting/harvesting and redraw growth against the
            // current weather.
            growthIntervalRef.current = setInterval(
                () => {
                    // With live updates connected, changes already arrive as
                    // they happen; this is only the fallback.
                    if (AppState.currentState === "active" && !isRealtimeConnected()) {
                        updateGrowthRef.current();
                    }
                },
                5 * 60 * 1000
            ); // 5 minutes
        }

        // Cleanup interval on unmount only
        return () => {
            if (growthIntervalRef.current) {
                console.log("[App] 🧹 Cleaning up growth interval...");
                clearInterval(growthIntervalRef.current);
                growthIntervalRef.current = null;
            }
        };
    }, []); // Empty deps - only run once on mount

    // Track screen view for analytics
    useEffect(() => {
        if (currentUserId && Array.isArray(plantedPlants) && Array.isArray(friends)) {
            analytics.screen("Home", {
                has_plants: plantedPlants.length > 0,
                friends_count: friends.length,
                user_level: xpData?.current_level || 1,
            });
        }
    }, [currentUserId, plantedPlants, friends, xpData?.current_level]);

    // Handle app state changes (foreground/background)
    // Use refs to avoid re-creating the listener on every render
    const updateGrowthRef = useRef(updateGrowth);
    const refreshProfileRef = useRef(refreshProfile);
    const awardDailyXPRef = useRef(awardDailyXP);
    const currentUserIdRef = useRef(currentUserId);

    useEffect(() => {
        updateGrowthRef.current = updateGrowth;
        refreshProfileRef.current = refreshProfile;
        awardDailyXPRef.current = awardDailyXP;
        currentUserIdRef.current = currentUserId;
    });

    useEffect(() => {
        const handleAppStateChange = (nextAppState: string) => {
            console.log(`[App] 🔄 App state changed to: ${nextAppState}`);
            if (nextAppState === "active" && currentUserIdRef.current) {
                console.log("[App] 📱 App came to foreground");
                // Gardens refresh themselves on foreground (useGardenData).
                awardDailyXPRef.current();
            }
        };

        const subscription = AppState.addEventListener(
            "change",
            handleAppStateChange
        );

        return () => {
            subscription?.remove();
        };
    }, []); // Empty deps - only set up once

    // Keep background location in step with the "Always" setting, which the
    // user can change in Settings at any time.
    useEffect(() => {
        if (!currentUserId) return;
        syncBackgroundLocation();
        const sub = AppState.addEventListener("change", (state) => {
            if (state === "active") syncBackgroundLocation();
        });
        return () => sub.remove();
    }, [currentUserId]);

    // Award daily XP when currentUserId becomes available (if not already done)
    useEffect(() => {
        if (currentUserId && hasInitialized.current) {
            console.log(
                "[App] 🎯 currentUserId became available, checking daily XP..."
            );
            awardDailyXP();
        }
    }, [currentUserId]);

    // Set forecast summary when weather data is available
    useEffect(() => {
        if (forecast.length > 0) {
            setForecastSummary(
                forecast[0]?.weather?.[0]?.description
                    ? forecast[0].weather[0].description
                        .charAt(0)
                        .toUpperCase() +
                    forecast[0].weather[0].description.slice(1)
                    : ""
            );
        }
    }, [forecast]);

    // Activity bell badge related logic - simplified without retries
    // Red dot: anything a friend did in your garden since you last opened the
    // log. Checked when the profile loads and whenever the app comes back.
    const lastCheckedActivityAtRef = useRef<string | null>(null);
    lastCheckedActivityAtRef.current = userProfile?.lastCheckedActivityAt ?? null;
    const profileLoaded = !!userProfile;
    const activityCheckRef = useRef(false);
    const checkNewActivity = useCallback(async () => {
        if (!currentUserId || activityCheckRef.current || activityLogOpenRef.current) return;
        activityCheckRef.current = true;
        try {
            const unseen = await ActivityService.hasUnseenActivity(
                currentUserId,
                lastCheckedActivityAtRef.current
            );
            if (!activityLogOpenRef.current) setHasNewActivity(unseen);
        } catch (error) {
            console.warn("[App] ⚠️ Activity check failed:", error);
        } finally {
            activityCheckRef.current = false;
        }
    }, [currentUserId]);

    useEffect(() => {
        if (currentUserId && profileLoaded) checkNewActivity();
    }, [currentUserId, profileLoaded, checkNewActivity]);

    useEffect(() => {
        const sub = AppState.addEventListener("change", (state) => {
            if (state === "active") checkNewActivity();
        });
        return () => sub.remove();
    }, [checkNewActivity]);

    useEffect(() => {
        if (!currentUserId) return;
        const subscription = ActivityService.subscribeToActivities(currentUserId, handleNewActivity);
        return () => subscription.unsubscribe();
    }, [currentUserId, handleNewActivity]);

    // A tapped "garden activity" notification opens the log.
    const { open: openParam } = useLocalSearchParams<{ open?: string }>();
    useEffect(() => {
        if (openParam === "activity") {
            setShowActivityLogModal(true);
            setHasNewActivity(false);
            router.setParams({ open: undefined });
        }
    }, [openParam]);

    // Combined loading state - only show loading for initial app setup
    // Removed isLoading variable - no longer needed

    // Combined error state
    const error = weatherError;

    // Helper to format hour label
    function getHourLabel(dtTxt: string, idx: number) {
        if (idx === 0) return "Now";
        const date = new Date(dtTxt);
        let hour = date.getHours();
        const ampm = hour >= 12 ? "PM" : "AM";
        hour = hour % 12;
        if (hour === 0) hour = 12;
        return `${hour}${ampm}`;
    }

    // Forecast Section as a component
    function ForecastSection() {
        if (!forecast || forecast.length === 0) return null;
        return (
            <View
                style={{ marginTop: 10, marginHorizontal: 5, marginBottom: 10 }}
            >
                <View
                    style={{
                        backgroundColor: "#4A90E2",
                        borderRadius: 16,
                        padding: 20,
                        paddingRight: 0,
                        opacity: 1,
                    }}
                >
                    <FlatList
                        data={[
                            {
                                now: true,
                                ...weather,
                                dt_txt: new Date().toISOString(),
                                main: weather?.main,
                                weather: weather?.weather,
                            },
                        ].concat(forecast)}
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyExtractor={(item, idx) =>
                            item.dt_txt || idx.toString()
                        }
                        renderItem={({ item, index }) => {
                            const temp = item.main?.temp
                                ? Math.round(item.main.temp)
                                : "--";
                            const icon = item.weather?.[0]?.icon;
                            const iconUrl = icon
                                ? `https://openweathermap.org/img/wn/${icon}@2x.png`
                                : undefined;
                            return (
                                <View
                                    style={{
                                        alignItems: "center",
                                        marginRight: 16,
                                        minWidth: 60,
                                    }}
                                >
                                    <Text
                                        style={{
                                            color: "#fff",
                                            fontWeight: "bold",
                                            marginBottom: 4,
                                        }}
                                    >
                                        {getHourLabel(item.dt_txt, index)}
                                    </Text>
                                    {iconUrl && (
                                        <Image
                                            source={{ uri: iconUrl }}
                                            style={{
                                                width: 40,
                                                height: 40,
                                                marginBottom: 2,
                                            }}
                                        />
                                    )}
                                    <Text
                                        style={{
                                            color: "#fff",
                                            fontSize: 18,
                                            fontWeight: "bold",
                                        }}
                                    >
                                        {temp}°
                                    </Text>
                                </View>
                            );
                        }}
                    />
                </View>
            </View>
        );
    }

    // Handler for planting
    const handlePlantPress = (friendId: string, slotIdx: number) => {
        setSelectedFriendId(friendId);
        setSelectedSlot(slotIdx);
        setShowPlantPicker(true);
    };

    const handleSelectPlant = async (plantId: string) => {
        if (!selectedFriendId || selectedSlot === null) {
            console.error("[Plant] No friend or slot selected for planting");
            setShowPlantPicker(false);
            return;
        }

        // Close modal immediately for better UX
        setShowPlantPicker(false);
        const friendId = selectedFriendId;
        const slotIdx = selectedSlot;
        setSelectedFriendId(null);
        setSelectedSlot(null);

        const user = pb.authStore.model;
        if (!user) return;

        const selectedPlant = availablePlants.find((p) => p.id === plantId);
        if (!selectedPlant) {
            Alert.alert("Error", "Selected plant not found");
            return;
        }

        // Quick local check for a friendly message; the server enforces it.
        const userLevel = xpData?.current_level || 1;
        if (!isUnlocked(selectedPlant, userLevel)) {
            Alert.alert(
                "Not unlocked yet",
                `${selectedPlant.name} unlocks at level ${unlockLevel(selectedPlant)}. You're level ${userLevel}.`
            );
            return;
        }

        try {
            // One request: checks level and pot, plants (free), logs the activity.
            const { plantedPlant } = await GardenService.plantSeed({
                friendId,
                slotIdx,
                plantId,
                availablePlants,
            });

            // Show the new plant right away, no refetch needed.
            upsertPlant(friendId, plantedPlant);

            // The garden owner's weather drives how fast it grows.
            const friendWeatherCondition =
                friendId === currentUserId
                    ? weather?.weather?.[0]?.main || "clear"
                    : friends.find((f) => f.id === friendId)?.weather_condition || "clear";

            analytics.track("plant_planted", {
                plant_type: selectedPlant.name,
                plant_id: plantId,
                unlock_level: unlockLevel(selectedPlant),
                garden_owner: friendId === user.id ? "self" : "friend",
                weather_condition: friendWeatherCondition,
            });

            // Award XP for planting (non-blocking)
            awardPlantingXP(
                plantId,
                selectedPlant.name,
                friendWeatherCondition,
                friendId
            ).catch((error) => {
                console.error("[XP] Error in planting XP (non-blocking):", error);
            });
        } catch (error: any) {
            const message = error?.message || "Failed to plant seed";
            if (message.toLowerCase().includes("occupied")) {
                Alert.alert("Slot Occupied", "This pot is already occupied");
                updateSingleGarden(friendId);
            } else {
                Alert.alert("Couldn't plant", message);
            }
        }
    };

    const handlePlantDetailsPress = async (
        plant: any,
        friendWeather: string,
        potPosition?: { x: number; y: number }
    ) => {
        // Store pot position for sparkle animation
        if (potPosition) {
            setLastTappedPotPosition(potPosition);
        }

        // Resolve the planter's name from people already on screen; only ask
        // the server for someone we don't know (e.g. a friend-of-a-friend).
        let planterName = "Unknown";
        const planterId = plant.planter_id || plant.planter;
        if (planterId) {
            const known =
                planterId === currentUserId
                    ? (pb.authStore.model as any)?.full_name
                    : friends.find((f: any) => f.id === planterId)?.full_name ||
                      friends.find((f: any) => f.id === planterId)?.contact_name;
            if (known) {
                planterName = known;
            } else {
                try {
                    const profile = await pb
                        .collection("users")
                        .getOne(planterId, { fields: "id,full_name" });
                    planterName = profile?.full_name || planterName;
                } catch (error) {
                    console.error("Error fetching planter name:", error);
                }
            }
        }
        setSelectedPlanterName(planterName);
        setSelectedPlant({ ...plant, friendWeather });
        setShowPlantDetails(true);
    };

    const handleClosePlantDetails = () => {
        setShowPlantDetails(false);
        setSelectedPlant(null);
    };

    const handlePlantHarvested = async (harvestInfo: HarvestInfo) => {
        console.log(
            "handlePlantHarvested called - updating XP and gardens...",
            harvestInfo
        );

        // Use stored pot position or fallback to screen center
        const sparklePosition = lastTappedPotPosition || {
            x: screenWidth / 2,
            y: screenHeight / 2,
        };
        console.log("[Home] ✨ Triggering sparkle at position:", sparklePosition);

        setHarvestSparklePosition(sparklePosition);
        setHarvestedPlantName(harvestInfo.plantName);
        setHarvestedPlantXP(harvestInfo.harvestXP);
        setShowHarvestSparkle(true);

        // Show harvest success toast immediately
        setXpToastMessage(`Harvested ${harvestInfo.plantName}!`);
        setXpToastSubtitle(undefined);
        setXpToastAmount(harvestInfo.harvestXP);
        setShowXPToast(true);

        // Haptic feedback for successful harvest
        try {
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (error) {
            console.log("[Haptics] Could not trigger notification feedback");
        }

        // Clear stored pot position
        setLastTappedPotPosition(null);

        // The server added the XP with the harvest; take the plant off screen locally.
        if (harvestInfo.gardenOwnerId && harvestInfo.plantedPlantId) {
            removePlant(harvestInfo.gardenOwnerId, harvestInfo.plantedPlantId);
        } else {
            updateAllGardens().catch(() => {});
        }
    };

    const handleRefreshGrowth = async () => {
        console.log("Manual growth refresh triggered");
        await Promise.all([refreshPlants(), updateAllGardens()]);

        Alert.alert("Growth Updated", "Plant growth has been refreshed!");
    };

    const handleRefreshLocation = async () => {
        console.log("[Home] 🔄 Manual location refresh triggered");
        try {
            await refreshProfile();
            Alert.alert(
                "Location Refreshed",
                "Location and weather have been refreshed!"
            );
        } catch (error) {
            console.error("[Home] ❌ Manual location refresh failed:", error);
            Alert.alert(
                "Refresh Failed",
                "Could not refresh location. Please try again."
            );
        }
    };

    const handleClosePlantPicker = () => {
        setShowPlantPicker(false);
    };

    // Achievement drawer handlers
    const openAchievementDrawer = () => {
        setShowAchievementDrawer(true);
        // Trigger refresh when opening drawer to ensure latest data
        setAchievementRefreshTrigger((prev) => prev + 1);

        // Also ensure daily XP is awarded if not already done
        if (currentUserId) {
            setTimeout(() => {
                awardDailyXP();
            }, 100);
        }
    };

    const closeAchievementDrawer = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
            // Ignore haptic errors
        });
        setShowAchievementDrawer(false);
    };


    // Garden profile modal handlers
    const openGardenProfileModal = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {
            // Ignore haptic errors
        });
        setShowGardenProfileModal(true);
        // Trigger refresh when opening to ensure latest data
        setAchievementRefreshTrigger((prev) => prev + 1);
        // Also ensure daily XP is awarded if not already done
        if (currentUserId) {
            setTimeout(() => {
                awardDailyXP();
            }, 100);
        }
    };

    const closeGardenProfileModal = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
            // Ignore haptic errors
        });
        setShowGardenProfileModal(false);
    };

    // Weather modal handlers
    const openWeatherModal = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {
            // Ignore haptic errors
        });
        setShowWeatherModal(true);
    };

    const closeWeatherModal = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
            // Ignore haptic errors
        });
        setShowWeatherModal(false);
    };

    // Activity log modal handlers
    const openActivityLogModal = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {
            // Ignore haptic errors
        });
        setShowActivityLogModal(true);
        setHasNewActivity(false);
    };

    const closeActivityLogModal = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
            // Ignore haptic errors
        });
        setShowActivityLogModal(false);
    };

    // Harvest sparkle animation completion handler
    const handleHarvestSparkleComplete = () => {
        setShowHarvestSparkle(false);
        // Toast is shown immediately in handlePlantHarvested, so no need to show it here
    };

    // Level-ups are what unlock plants and pots, so say what just opened up.
    const lastLevelRef = useRef<number | null>(null);
    useEffect(() => {
        const level = xpData?.current_level;
        if (!level) return;
        const previous = lastLevelRef.current;
        lastLevelRef.current = level;
        if (previous === null || level <= previous) return;

        const unlocked: string[] = availablePlants
            .filter((p: any) => unlockLevel(p) > previous && unlockLevel(p) <= level)
            .map((p: any) => p.name);
        if (potsForLevel(level) > potsForLevel(previous)) unlocked.push("a new pot");

        setXpToastMessage(`Level ${level}!`);
        setXpToastSubtitle(unlocked.length > 0 ? `Unlocked ${unlocked.join(", ")}` : undefined);
        setXpToastAmount(undefined);
        setShowXPToast(true);
    }, [xpData?.current_level, availablePlants, setXpToastMessage, setXpToastSubtitle, setXpToastAmount, setShowXPToast]);

    // Stable handler identities so the memoized card stack doesn't re-render
    // every time a toast, modal or menu changes state.
    const stablePlantPress = useStableCallback(handlePlantPress);
    const stablePlantDetailsPress = useStableCallback(handlePlantDetailsPress);
    const stableOpenWeatherModal = useStableCallback(openWeatherModal);
    const stableShare = useStableCallback(async () => {
        await Share.share({
            message:
                "Download Fair Weather Friend (it's a beta version)\nhttps://testflight.apple.com/join/5cE5YR9W",
        });
    });

    // Fetch available plants when PlantPicker is opened and not already loaded
    useEffect(() => {
        if (showPlantPicker && availablePlants.length === 0) {
            fetchPlants();
        }
    }, [showPlantPicker, availablePlants.length, fetchPlants]);

    // Progressive loading - always show UI, let data populate as it arrives
    // No loading screen = no visual jumping

    // Debug logging for loading states
    console.log("[Home] 🔍 Loading Debug:", {
        weatherLoading,
        userProfile: !!userProfile,
        weather: !!weather,
        friendsCount: friends.length,
    });

    // Show error state
    if (error) {
        return (
            <View
                style={{
                    flex: 1,
                    justifyContent: "center",
                    alignItems: "center",
                    padding: 20,
                }}
            >
                <Text
                    style={{
                        color: "red",
                        textAlign: "center",
                        marginBottom: 20,
                    }}
                >
                    {error}
                </Text>
                <TouchableOpacity
                    onPress={() => {
                        // clearAppError(); // No longer needed
                        clearWeatherError();
                        // initializeApp(); // No longer needed
                    }}
                    style={{
                        backgroundColor: "#007AFF",
                        padding: 15,
                        borderRadius: 8,
                    }}
                >
                    <Text style={{ color: "white", textAlign: "center" }}>
                        Retry
                    </Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <>
            <View style={{ flex: 1, backgroundColor }}>
                {/* Custom Header Bar - Absolute positioned for TikTok-style */}
                <View
                    style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        right: 0,
                        zIndex: 1000,
                    }}
                >
                    <HeaderBar
                        onMenuPress={() => setShowMenu(true)}
                        onXPPress={openGardenProfileModal}
                        onActivityLogPress={openActivityLogModal}
                        xpData={xpData}
                        hasNewActivity={hasNewActivity}
                    />
                </View>
                {/* Progressive Loading Indicators */}
                {(weatherLoading || availablePlantsLoading) && (
                        <View
                            style={{
                                position: "absolute",
                                top: 140, // Adjusted for absolute header
                                right: 20,
                                zIndex: 10,
                                backgroundColor: "rgba(0,0,0,0.8)",
                                borderRadius: 12,
                                padding: 12,
                                flexDirection: "row",
                                alignItems: "center",
                                shadowColor: "#000",
                                shadowOffset: { width: 0, height: 2 },
                                shadowOpacity: 0.25,
                                shadowRadius: 4,
                                elevation: 5,
                            }}
                        >
                            <View
                                style={{
                                    width: 12,
                                    height: 12,
                                    borderRadius: 6,
                                    borderWidth: 2,
                                    borderColor: "#fff",
                                    borderTopColor: "transparent",
                                    marginRight: 8,
                                }}
                            />
                            <Text
                                style={{
                                    color: "white",
                                    fontSize: 14,
                                    fontWeight: "500",
                                }}
                            >
                                {weatherLoading && "🌤️ Loading weather..."}
                                {availablePlantsLoading &&
                                    "🌱 Loading plants..."}
                            </Text>
                        </View>
                    )}

                {/* Invite a selfie for today's weather if they don't have one yet */}
                <SelfiePrompt
                    selfieUrls={userProfile ? userProfile.selfieUrls || {} : null}
                    weatherCondition={weather?.weather?.[0]?.main}
                />

                {/* Always show UI - data populates progressively */}
                <CardStack
                        weather={weather}
                        selfieUrls={userProfile?.selfieUrls ?? null}
                        userLevel={xpData?.current_level || 1}
                        currentUserId={currentUserId}
                        plantedPlants={plantedPlants}
                        onPlantPress={stablePlantPress}
                        onPlantDetailsPress={stablePlantDetailsPress}
                        onWeatherPress={stableOpenWeatherModal}
                        forecastData={userFiveDayData}
                        hourlyForecast={hourly}
                        hourlyForGraph={hourlyForGraph}
                        dailyForecast={daily}
                        loading={weatherLoading}
                        error={weatherError}
                        cardWidth={cardWidth}
                        friends={friends}
                        friendForecasts={friendForecasts}
                        onFetchForecast={fetchFriendForecast}
                        onShare={stableShare}
                    />
            </View>

            {/* Dropdown Menu */}
            <DropdownMenu
                visible={showMenu}
                onClose={() => setShowMenu(false)}
                onRefreshContacts={handleRefreshContacts}
                onRefreshGrowth={handleRefreshGrowth}
                onRefreshLocation={handleRefreshLocation}
                onLogout={handleLogout}
                refreshingContacts={refreshingContacts}
            />

            {/* PLANT PICKER MODAL */}
            <PlantPicker
                visible={showPlantPicker}
                onClose={handleClosePlantPicker}
                onSelectPlant={handleSelectPlant}
                weatherCondition={""}
                plants={availablePlants}
                loading={availablePlantsLoading}
                userLevel={xpData?.current_level || 1}
            />

            {/* PLANT DETAILS MODAL */}
            <PlantDetailsModal
                visible={showPlantDetails}
                onClose={handleClosePlantDetails}
                plant={selectedPlant}
                onHarvest={handlePlantHarvested}
                currentUserId={currentUserId || undefined}
                friendWeather={selectedPlant?.friendWeather}
                planterName={selectedPlanterName}
                onAwardHarvestXP={awardHarvestingXP}
            />

            {/* HARVEST SPARKLE ANIMATION */}
            <SparkleParticles
                visible={showHarvestSparkle}
                position={harvestSparklePosition}
                onAnimationComplete={handleHarvestSparkleComplete}
            />

            {/* XP TOAST NOTIFICATION */}
            <XPToast
                visible={showXPToast}
                message={xpToastMessage}
                subtitle={xpToastSubtitle}
                xpAmount={xpToastAmount}
                onHide={() => setShowXPToast(false)}
            />

            {/* ACHIEVEMENT TOAST NOTIFICATION */}
            <AchievementToast
                visible={showAchievementToast}
                achievements={achievementToastData.achievements}
                totalXPAwarded={achievementToastData.totalXPAwarded}
                onHide={() => setShowAchievementToast(false)}
            />

            {/* ACHIEVEMENT DRAWER - only mount when visible to avoid duplicate useAchievements fetch */}
            {showAchievementDrawer && (
                <AchievementDrawer
                    visible={showAchievementDrawer}
                    onClose={closeAchievementDrawer}
                    userId={currentUserId}
                    xpData={xpData}
                    refreshTrigger={achievementRefreshTrigger}
                />
            )}

            {/* WEATHER MODAL */}
            <WeatherModal
                visible={showWeatherModal}
                onClose={closeWeatherModal}
                currentWeather={weather}
                hourlyForecast={hourly}
                hourlyForGraph={hourlyForGraph}
                dailyForecast={daily}
                cityName={cityName}
                timezone={weatherTimezone}
            />

            {/* ACTIVITY LOG MODAL */}
            <ActivityLogModal
                visible={showActivityLogModal}
                onClose={closeActivityLogModal}
                currentUserId={currentUserId || ""}
                activities={activities}
                setActivities={setActivities}
            />

            {/* GARDEN PROFILE MODAL - only mount when visible to avoid duplicate useAchievements fetch */}
            {showGardenProfileModal && (
                <GardenProfileModal
                    visible={showGardenProfileModal}
                    onClose={closeGardenProfileModal}
                    userId={currentUserId}
                    xpData={xpData}
                    refreshTrigger={achievementRefreshTrigger}
                />
            )}
        </>
    );
}
