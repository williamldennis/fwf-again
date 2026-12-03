import { useState, useRef } from "react";
import { DateTime } from "luxon";
import { XPService } from "../services/xpService";
import { AchievementService } from "../services/achievementService";
import { GrowthService } from "../services/growthService";
import { analytics } from "../services/analyticsService";

/**
 * XP, achievements and their toasts for daily use, planting and harvesting.
 * Moved out of the home screen so its state changes (toasts appearing and
 * disappearing) live in one place.
 */
export function useGardenRewards({
    currentUserId,
    availablePlants,
    refreshXP,
}: {
    currentUserId: string | null;
    availablePlants: any[];
    refreshXP: () => Promise<void>;
}) {
    // XP Toast state
    const [showXPToast, setShowXPToast] = useState(false);
    const [xpToastMessage, setXpToastMessage] = useState("");
    const [xpToastSubtitle, setXpToastSubtitle] = useState<string | undefined>(
        undefined
    );
    const [xpToastAmount, setXpToastAmount] = useState<number | undefined>(
        undefined
    );

    // Achievement Toast state
    const [showAchievementToast, setShowAchievementToast] = useState(false);
    const [achievementToastData, setAchievementToastData] = useState<{
        achievements: any[];
        totalXPAwarded: number;
    }>({ achievements: [], totalXPAwarded: 0 });

    // Achievement drawer refresh trigger
    const [achievementRefreshTrigger, setAchievementRefreshTrigger] =
        useState(0);

    // Daily XP award function
    const dailyXPCheckRef = useRef<string | null>(null);
    const awardDailyXP = async () => {
        if (!currentUserId) {
            console.log("[XP] ❌ No currentUserId available for daily XP");
            return;
        }

        // Launch, the user id arriving and returning to the foreground can all
        // ask at once; check at most once per local day per session.
        const today = DateTime.now().toISODate();
        if (dailyXPCheckRef.current === `${currentUserId}:${today}`) return;
        dailyXPCheckRef.current = `${currentUserId}:${today}`;

        try {
            // The server only awards this once per local day.
            const result = await XPService.awardDailyXP(currentUserId);

            console.log("[XP] 📊 Daily XP result:", result);

            if (result.success) {
                console.log("[XP] ✅ Daily XP awarded:", result.newTotalXP);

                // Check for daily achievements (like Daily Gardener)
                let achievementResult: any = null;
                try {
                    achievementResult =
                        await AchievementService.checkAndAwardAchievements(
                            currentUserId,
                            "daily_use",
                            { date: new Date().toISOString().split("T")[0] }
                        );

                    if (achievementResult.unlocked.length > 0) {
                        console.log(
                            "[XP] 🏆 Daily achievements unlocked:",
                            achievementResult.unlocked
                        );
                        // Show achievement toast if any were unlocked
                        if (achievementResult.unlocked.includes("daily_use")) {
                            setXpToastMessage("Daily Gardener!");
                            setXpToastSubtitle("7 consecutive days!");
                            setXpToastAmount(50);
                            setShowXPToast(true);
                        }
                    }
                } catch (achievementError) {
                    console.error(
                        "[XP] ❌ Error checking daily achievements:",
                        achievementError
                    );
                }

                // Refresh XP data to update the display
                await refreshXP();

                // Trigger achievement drawer refresh to update daily streak
                // Small delay to allow state to settle after XP award
                setTimeout(() => {
                    setAchievementRefreshTrigger((prev) => prev + 1);
                }, 100);

                // Show toast notification (only if no achievement toast was shown)
                if (
                    !achievementResult ||
                    achievementResult.unlocked.length === 0
                ) {
                    setXpToastMessage("Daily Reward!");
                    setXpToastSubtitle("You opened the app today!");
                    setXpToastAmount(5);
                    setShowXPToast(true);
                }

                console.log("[XP] 🎉 +5 XP Daily Reward!");
            } else {
                console.log(
                    "[XP] ⏰ Daily XP already awarded today or failed:",
                    result.error
                );
            }
        } catch (error) {
            console.error("[XP] ❌ Error awarding daily XP:", error);
            dailyXPCheckRef.current = null; // allow a retry later
        }
    };

    // Planting XP award function
    const awardPlantingXP = async (
        plantId: string,
        plantName: string,
        weatherCondition: string,
        friendId: string
    ) => {
        if (!currentUserId) {
            console.log("[XP] ❌ No currentUserId available for planting XP");
            return;
        }

        console.log(
            "[XP] 🌱 Starting planting XP award for user:",
            currentUserId,
            {
                plantId,
                plantName,
                weatherCondition,
                friendId,
                isOwnGarden: friendId === currentUserId,
            }
        );

        try {
            let totalXP = 0;
            let xpBreakdown: string[] = [];
            let errors: string[] = [];

            // 1. Award base XP for planting (10 XP)
            try {
                const baseXP = 10;
                const baseResult = await XPService.awardXP(
                    currentUserId,
                    baseXP,
                    "plant_seed",
                    `Planted ${plantName}`,
                    {
                        plant_id: plantId,
                        plant_name: plantName,
                        weather_condition: weatherCondition,
                    }
                );

                if (baseResult.success) {
                    totalXP += baseXP;
                    xpBreakdown.push(`+${baseXP} XP for planting`);
                    console.log("[XP] ✅ Base planting XP awarded:", baseXP);
                } else {
                    const errorMsg = `Base XP failed: ${baseResult.error}`;
                    errors.push(errorMsg);
                    console.error(
                        "[XP] ❌ Failed to award base planting XP:",
                        baseResult.error
                    );
                }
            } catch (error) {
                const errorMsg = `Base XP exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error(
                    "[XP] ❌ Exception awarding base planting XP:",
                    error
                );
            }

            // 2. Check for weather bonus XP
            try {
                const selectedPlant = availablePlants.find(
                    (p) => p.id === plantId
                );
                if (selectedPlant) {
                    const weatherBonus = GrowthService.getWeatherBonus(
                        selectedPlant,
                        weatherCondition
                    );

                    // Log weather bonus calculation for debugging
                    console.log(`[XP] 🌤️ Weather bonus calculation:`, {
                        plant: plantName,
                        weather_condition: weatherCondition,
                        weather_bonus: weatherBonus,
                        plant_weather_prefs: selectedPlant.weather_bonus,
                    });

                    // Consider 1.5x or higher as optimal weather for bonus XP
                    const isOptimalWeather = weatherBonus >= 1.5;

                    if (isOptimalWeather) {
                        try {
                            const weatherBonusXP = 5;
                            const weatherResult = await XPService.awardXP(
                                currentUserId,
                                weatherBonusXP,
                                "weather_bonus_planting",
                                `Planted ${plantName} in optimal weather (${weatherCondition})`,
                                {
                                    plant_id: plantId,
                                    plant_name: plantName,
                                    weather_condition: weatherCondition,
                                    weather_bonus: weatherBonus,
                                    is_optimal: true,
                                }
                            );

                            if (weatherResult.success) {
                                totalXP += weatherBonusXP;
                                xpBreakdown.push(
                                    `+${weatherBonusXP} XP optimal weather`
                                );
                                console.log(
                                    "[XP] ✅ Weather bonus XP awarded:",
                                    weatherBonusXP,
                                    `(${plantName} in ${weatherCondition} - ${weatherBonus}x bonus)`
                                );
                            } else {
                                const errorMsg = `Weather bonus XP failed: ${weatherResult.error}`;
                                errors.push(errorMsg);
                                console.error(
                                    "[XP] ❌ Failed to award weather bonus XP:",
                                    weatherResult.error
                                );
                            }
                        } catch (error) {
                            const errorMsg = `Weather bonus XP exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                            errors.push(errorMsg);
                            console.error(
                                "[XP] ❌ Exception awarding weather bonus XP:",
                                error
                            );
                        }
                    } else {
                        console.log(
                            `[XP] ℹ️ No weather bonus XP - ${plantName} in ${weatherCondition} (${weatherBonus}x bonus, need 1.5x+)`
                        );
                    }
                } else {
                    const errorMsg = `Plant not found for XP calculation: ${plantId}`;
                    errors.push(errorMsg);
                    console.warn(
                        `[XP] ⚠️ Plant not found for XP calculation:`,
                        plantId
                    );
                }
            } catch (error) {
                const errorMsg = `Weather bonus calculation exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error(
                    "[XP] ❌ Exception in weather bonus calculation:",
                    error
                );
            }

            // 3. Award social XP for planting in friend gardens (25 XP)
            try {
                const isFriendGarden = friendId !== currentUserId;

                if (isFriendGarden) {
                    const socialXP = 25;
                    const socialResult = await XPService.awardXP(
                        currentUserId,
                        socialXP,
                        "social_planting",
                        `Planted ${plantName} in friend's garden`,
                        {
                            plant_id: plantId,
                            plant_name: plantName,
                            garden_owner_id: friendId,
                            planter_id: currentUserId,
                            is_friend_garden: true,
                        }
                    );

                    if (socialResult.success) {
                        totalXP += socialXP;
                        xpBreakdown.push(`+${socialXP} XP social planting`);
                        console.log(
                            "[XP] ✅ Social XP awarded:",
                            socialXP,
                            `(${plantName} in friend's garden)`
                        );
                    } else {
                        const errorMsg = `Social XP failed: ${socialResult.error}`;
                        errors.push(errorMsg);
                        console.error(
                            "[XP] ❌ Failed to award social XP:",
                            socialResult.error
                        );
                    }
                } else {
                    console.log(
                        "[XP] ℹ️ No social XP - planting in own garden"
                    );
                }
            } catch (error) {
                const errorMsg = `Social XP exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error("[XP] ❌ Exception awarding social XP:", error);
            }

            // 4. Check and award achievements
            let achievementResult = { xpAwarded: 0, unlocked: [] as string[] };
            try {
                const isFriendGarden = friendId !== currentUserId;
                const selectedPlant = availablePlants.find(
                    (p) => p.id === plantId
                );
                const weatherBonus = selectedPlant
                    ? GrowthService.getWeatherBonus(
                        selectedPlant,
                        weatherCondition
                    )
                    : 1.0;

                // Enhanced achievement context with all relevant data
                const achievementContext = {
                    // Plant information
                    plant_type: plantId,
                    plant_name: plantName,
                    plant_id: plantId,

                    // Weather information
                    weather_condition: weatherCondition,
                    weather_bonus: weatherBonus,
                    is_optimal_weather: weatherBonus >= 1.5,

                    // Social information
                    friend_garden: isFriendGarden,
                    garden_owner_id: friendId,
                    planter_id: currentUserId,

                    // Achievement tracking data
                    action_type: "plant_seed",
                    action_count: 1, // This will be calculated by the service

                    // Additional context for specific achievements
                    unique_plants: true, // For collection achievements
                    friend_gardens: isFriendGarden ? [friendId] : [], // For social achievements
                    weather_mastery: {
                        plant: plantName,
                        weather: weatherCondition,
                        bonus: weatherBonus,
                        is_optimal: weatherBonus >= 1.5,
                    },
                };

                console.log(
                    "[XP] 🏆 Checking achievements with enhanced context:",
                    achievementContext
                );

                achievementResult =
                    await AchievementService.checkAndAwardAchievements(
                        currentUserId,
                        "plant_seed",
                        achievementContext
                    );

                if (achievementResult.xpAwarded > 0) {
                    totalXP += achievementResult.xpAwarded;
                    xpBreakdown.push(
                        `+${achievementResult.xpAwarded} XP achievements`
                    );
                    console.log(
                        "[XP] 🏆 Achievement XP awarded:",
                        achievementResult.xpAwarded
                    );
                    console.log(
                        "[XP] 🏆 Unlocked achievements:",
                        achievementResult.unlocked
                    );

                    // Trigger achievement drawer refresh
                    setAchievementRefreshTrigger((prev) => prev + 1);
                }
            } catch (error) {
                const errorMsg = `Achievement check exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error(
                    "[XP] ❌ Exception checking achievements:",
                    error
                );
            }

            // 5. Refresh XP data and show toast
            try {
                if (totalXP > 0) {
                    await refreshXP();

                    // Enhanced toast notification with better messaging
                    let toastMessage: string;
                    let toastSubtitle: string | undefined;

                    if (xpBreakdown.length === 1) {
                        // Single XP source
                        toastMessage = "Planting Reward!";
                        toastSubtitle = xpBreakdown[0];
                    } else if (xpBreakdown.length === 2) {
                        // Two XP sources (e.g., base + weather bonus)
                        toastMessage = "Planting Reward!";
                        toastSubtitle = xpBreakdown.join(" + ");
                    } else {
                        // Multiple XP sources (base + weather + social + achievements)
                        const baseAndWeather = xpBreakdown.filter(
                            (x) =>
                                x.includes("planting") ||
                                x.includes("optimal weather")
                        );
                        const socialXP = xpBreakdown.filter((x) =>
                            x.includes("social planting")
                        );
                        const achievementXP = xpBreakdown.filter((x) =>
                            x.includes("achievements")
                        );

                        if (achievementXP.length > 0) {
                            toastMessage = "Planting Reward + Achievements!";
                            const baseWeatherSocial = [
                                ...baseAndWeather,
                                ...socialXP,
                            ];
                            toastSubtitle = `${baseWeatherSocial.join(" + ")} + ${achievementXP.join(" + ")}`;
                        } else if (socialXP.length > 0) {
                            toastMessage = "Planting Reward!";
                            toastSubtitle = xpBreakdown.join(" + ");
                        } else {
                            toastMessage = "Planting Reward!";
                            toastSubtitle = xpBreakdown.join(" + ");
                        }
                    }

                    // Set toast with enhanced information
                    setXpToastMessage(toastMessage);
                    setXpToastSubtitle(toastSubtitle);
                    setXpToastAmount(totalXP);
                    setShowXPToast(true);

                    // Log detailed XP breakdown
                    console.log("[XP] 🎉 Planting XP Breakdown:", {
                        total: totalXP,
                        breakdown: xpBreakdown,
                        message: toastMessage,
                        subtitle: toastSubtitle,
                    });

                    // Log achievement details if any were unlocked
                    if (achievementResult.unlocked.length > 0) {
                        console.log(
                            "[XP] 🏆 New achievements unlocked:",
                            achievementResult.unlocked
                        );

                        // Show achievement toast
                        const achievementDetails =
                            AchievementService.getAchievementsByIds(
                                achievementResult.unlocked
                            );
                        setAchievementToastData({
                            achievements: achievementDetails,
                            totalXPAwarded: achievementResult.xpAwarded,
                        });
                        setShowAchievementToast(true);

                        // Trigger achievement drawer refresh (in case it's already open)
                        setAchievementRefreshTrigger((prev) => prev + 1);
                    }
                } else {
                    console.log("[XP] ℹ️ No XP awarded for planting");
                }
            } catch (error) {
                const errorMsg = `Toast/refresh exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error("[XP] ❌ Exception in toast/refresh:", error);
            }

            // 6. Log final summary with any errors
            if (errors.length > 0) {
                console.warn("[XP] ⚠️ Planting XP completed with errors:", {
                    totalXP,
                    errors,
                    plantName,
                    weatherCondition,
                });
            } else {
                console.log("[XP] ✅ Planting XP completed successfully:", {
                    totalXP,
                    plantName,
                    weatherCondition,
                });
            }
        } catch (error) {
            console.error("[XP] ❌ Error awarding planting XP:", error);
            // Don't throw - XP failures shouldn't break planting
        }
    };

    // Harvest XP award function (similar to awardPlantingXP)
    const awardHarvestingXP = async (
        plantId: string,
        plantName: string,
        friendWeather: string,
        friendId: string
    ) => {
        if (!currentUserId) {
            console.log("[XP] ❌ No currentUserId available for harvesting XP");
            return;
        }

        console.log(
            "[XP] 🌾 Starting harvesting XP award for user:",
            currentUserId,
            {
                plantId,
                plantName,
                friendWeather,
                friendId,
                isOwnGarden: friendId === currentUserId,
            }
        );

        try {
            let totalXP = 0;
            let xpBreakdown: string[] = [];
            let errors: string[] = [];

            // 1. Award base XP for harvesting (20 XP)
            try {
                const baseXP = 20;
                const baseResult = await XPService.awardXP(
                    currentUserId,
                    baseXP,
                    "harvest_plant",
                    `Harvested ${plantName}`,
                    {
                        plant_id: plantId,
                        plant_name: plantName,
                        weather_condition: friendWeather,
                    }
                );

                if (baseResult.success) {
                    totalXP += baseXP;
                    xpBreakdown.push(`+${baseXP} XP for harvesting`);
                    console.log("[XP] ✅ Base harvesting XP awarded:", baseXP);
                } else {
                    const errorMsg = `Base XP failed: ${baseResult.error}`;
                    errors.push(errorMsg);
                    console.error(
                        "[XP] ❌ Failed to award base harvesting XP:",
                        baseResult.error
                    );
                }
            } catch (error) {
                const errorMsg = `Base XP exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error(
                    "[XP] ❌ Exception awarding base harvesting XP:",
                    error
                );
            }

            // 2. Check for achievements
            let achievementResult: any = null;
            try {
                const contextData = {
                    // Plant information
                    plant_id: plantId,
                    plant_name: plantName,
                    plant_type: plantName.toLowerCase().replace(/\s+/g, "_"),

                    // Weather information
                    weather_condition: friendWeather,

                    // Social information
                    is_own_garden: friendId === currentUserId,
                    garden_owner_id: friendId,
                    harvester_id: currentUserId,

                    // Action information
                    action_type: "harvest_plant",
                };

                achievementResult =
                    await AchievementService.checkAndAwardAchievements(
                        currentUserId,
                        "harvest_plant",
                        contextData
                    );

                if (achievementResult.unlocked.length > 0) {
                    totalXP += achievementResult.xpAwarded;
                    xpBreakdown.push(
                        `+${achievementResult.xpAwarded} XP achievements`
                    );
                    console.log(
                        "[XP] 🏆 Achievement XP awarded:",
                        achievementResult.xpAwarded,
                        `(${achievementResult.unlocked.join(", ")})`
                    );
                } else {
                    console.log("[XP] ℹ️ No new achievements unlocked");
                }
            } catch (error) {
                const errorMsg = `Achievement check exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error(
                    "[XP] ❌ Exception checking achievements:",
                    error
                );
            }

            // 3. Refresh XP data and show toast
            try {
                if (totalXP > 0) {
                    await refreshXP();

                    // Enhanced toast notification with better messaging
                    let toastMessage: string;
                    let toastSubtitle: string | undefined;

                    if (xpBreakdown.length === 1) {
                        // Single XP source
                        toastMessage = "Harvest Reward!";
                        toastSubtitle = xpBreakdown[0];
                    } else if (xpBreakdown.length === 2) {
                        // Two XP sources (e.g., base + achievements)
                        toastMessage = "Harvest Reward + Achievements!";
                        toastSubtitle = xpBreakdown.join(" + ");
                    } else {
                        // Multiple XP sources
                        toastMessage = "Harvest Reward + Achievements!";
                        toastSubtitle = xpBreakdown.join(" + ");
                    }

                    // Set toast with enhanced information
                    setXpToastMessage(toastMessage);
                    setXpToastSubtitle(toastSubtitle);
                    setXpToastAmount(totalXP);
                    setShowXPToast(true);

                    // Log detailed XP breakdown
                    console.log("[XP] 🎉 Harvesting XP Breakdown:", {
                        total: totalXP,
                        breakdown: xpBreakdown,
                        message: toastMessage,
                        subtitle: toastSubtitle,
                    });

                    // Log achievement details if any were unlocked
                    if (achievementResult?.unlocked.length > 0) {
                        console.log(
                            "[XP] 🏆 New achievements unlocked:",
                            achievementResult.unlocked
                        );

                        // Show achievement toast
                        const achievementDetails =
                            AchievementService.getAchievementsByIds(
                                achievementResult.unlocked
                            );
                        setAchievementToastData({
                            achievements: achievementDetails,
                            totalXPAwarded: achievementResult.xpAwarded,
                        });
                        setShowAchievementToast(true);

                        // Trigger achievement drawer refresh (in case it's already open)
                        setAchievementRefreshTrigger((prev) => prev + 1);
                    }
                } else {
                    console.log("[XP] ℹ️ No XP awarded for harvesting");
                }
            } catch (error) {
                const errorMsg = `Toast/refresh exception: ${error instanceof Error ? error.message : "Unknown error"}`;
                errors.push(errorMsg);
                console.error("[XP] ❌ Exception in toast/refresh:", error);
            }

            // 4. Log final summary with any errors
            if (errors.length > 0) {
                console.warn("[XP] ⚠️ Harvesting XP completed with errors:", {
                    totalXP,
                    errors,
                    plantName,
                    friendWeather,
                });
            } else {
                console.log("[XP] ✅ Harvesting XP completed successfully:", {
                    totalXP,
                    plantName,
                    friendWeather,
                });

                // Track plant harvest in analytics
                analytics.track('plant_harvested', {
                    plant_name: plantName,
                    plant_id: plantId,
                    xp_earned: totalXP,
                    weather_condition: friendWeather,
                    garden_owner: friendId === currentUserId ? 'self' : 'friend',
                    achievements_unlocked: achievementResult?.unlocked?.length || 0,
                });
            }
        } catch (error) {
            console.error("[XP] ❌ Error awarding harvesting XP:", error);
            // Don't throw - XP failures shouldn't break harvesting
        }
    };

    return {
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
    };
}
