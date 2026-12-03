import React, { useState, useEffect, useRef } from "react";
import { View, TouchableOpacity, Text } from "react-native";
import { Image } from "expo-image";
import LottieView from "lottie-react-native";
import { GardenAreaProps, GrowthStage } from "../types/garden";
import { GrowthService } from "../services/growthService";
import DirtParticles from "./DirtParticles";

const DEFAULT_POT_COUNT = 3;
// Pots shrink a little as a garden grows so 4 or 5 still fit on one card.
const potSizeFor = (count: number) => (count >= 5 ? 64 : count === 4 ? 76 : 90);

// Simple image mapping - no complex preloading
const plantStageImages: Record<string, Record<number, any>> = {
    sunflower: {
        3: require("../../assets/images/plants/sunflower/sprout.png"),
        4: require("../../assets/images/plants/sunflower/adolescent.png"),
        5: require("../../assets/images/plants/sunflower/mature.png"),
    },
    mushroom: {
        3: require("../../assets/images/plants/mushroom/sprout.png"),
        4: require("../../assets/images/plants/mushroom/adolescent.png"),
        5: require("../../assets/images/plants/mushroom/mature.png"),
    },
    fern: {
        3: require("../../assets/images/plants/fern/sprout.png"),
        4: require("../../assets/images/plants/fern/adolescent.png"),
        5: require("../../assets/images/plants/fern/mature.png"),
    },
    cactus: {
        3: require("../../assets/images/plants/cactus/sprout.png"),
        4: require("../../assets/images/plants/cactus/adolescent.png"),
        5: require("../../assets/images/plants/cactus/mature.png"),
    },
    water_lily: {
        3: require("../../assets/images/plants/water_lily/sprout.png"),
        4: require("../../assets/images/plants/water_lily/adolescent.png"),
        5: require("../../assets/images/plants/water_lily/mature.png"),
    },
    pine_tree: {
        3: require("../../assets/images/plants/pine_tree/sprout.png"),
        4: require("../../assets/images/plants/pine_tree/adolescent.png"),
        5: require("../../assets/images/plants/pine_tree/mature.png"),
    },
};

const getPlantImage = (plantName: string, stage: GrowthStage) => {
    if (stage === 2) return require("../../assets/images/plants/dirt.png");

    const plantKey = plantName.toLowerCase().replace(/\s+/g, "_");
    return (
        plantStageImages[plantKey]?.[stage] ||
        require("../../assets/images/plants/dirt.png")
    );
};

const emptyPotImg = require("../../assets/images/plants/empty_pot.png");

const WEATHER_EMOJI: Record<string, string> = {
    clear: "☀️",
    clouds: "☁️",
    rain: "🌧️",
    drizzle: "🌦️",
    mist: "🌫️",
    fog: "🌫️",
    haze: "🌫️",
    snow: "❄️",
    thunderstorm: "⛈️",
};

function formatMultiplier(bonus: number): string {
    if (Math.abs(bonus - 0.5) < 0.01) return "½×";
    const rounded = Math.round(bonus * 10) / 10;
    return `${rounded}×`;
}

/**
 * Small chip on a growing plant showing how today's weather (in this garden)
 * changes its speed: "☀️ 2×" faster, "🌧️ ½×" slower.
 */
const WeatherSpeedChip: React.FC<{ plant: any; weatherCondition: string }> = ({ plant, weatherCondition }) => {
    if (!plant || !weatherCondition) return null;
    const bonus = GrowthService.getWeatherBonus(plant, weatherCondition);
    const emoji = WEATHER_EMOJI[weatherCondition.toLowerCase()] || "🌤️";
    const faster = bonus > 1.01;
    const slower = bonus < 0.99;
    const label = faster
        ? `Growing ${formatMultiplier(bonus)} faster in today's weather`
        : slower
          ? `Growing slower (${formatMultiplier(bonus)}) in today's weather`
          : "Growing at normal speed in today's weather";
    return (
        <View
            accessible
            accessibilityLabel={label}
            style={{
                position: "absolute",
                top: -4,
                right: -6,
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 2,
                paddingHorizontal: 6,
                borderRadius: 999,
                backgroundColor: faster ? "#E8F5E9" : slower ? "#FFF3E0" : "rgba(255,255,255,0.9)",
                borderWidth: 1,
                borderColor: faster ? "#66BB6A" : slower ? "#FFA726" : "#DDD",
            }}
        >
            <Text style={{ fontSize: 10 }}>{emoji}</Text>
            <Text
                style={{
                    fontSize: 10,
                    fontWeight: "700",
                    marginLeft: 2,
                    color: faster ? "#2E7D32" : slower ? "#E65100" : "#555",
                }}
            >
                {formatMultiplier(bonus)}
            </Text>
        </View>
    );
};

export const GardenArea: React.FC<GardenAreaProps> = (props) => {
    const {
        gardenOwnerId,
        plants,
        weatherCondition,
        onPlantPress,
        isGardenFull,
        onPlantDetailsPress, // New callback for plant details
        potCount = DEFAULT_POT_COUNT,
    } = props;
    const potSize = potSizeFor(potCount);

    // State for dirt particle animation
    const [showParticles, setShowParticles] = useState(false);
    const [particlePosition, setParticlePosition] = useState({ x: 0, y: 0 });
    const [containerWidth, setContainerWidth] = useState(300); // Default width
    const previousPlantsRef = useRef<any[]>([]);
    const containerRef = useRef<View>(null);

    // Track when new plants are added and trigger animation
    useEffect(() => {
        const currentPlantCount = plants?.length || 0;
        const previousPlantCount = previousPlantsRef.current.length;

        // If we have more plants than before, a new plant was added
        if (currentPlantCount > previousPlantCount) {
            // Find the new plant (it will be the one without a slot in previous plants)
            const newPlant = plants?.find(
                (plant) =>
                    !previousPlantsRef.current.some(
                        (prevPlant) => prevPlant.id === plant.id
                    )
            );

            if (newPlant && typeof newPlant.slot === "number") {
                // Wait for container width to be measured before triggering animation
                const triggerAnimation = () => {
                    const slotIndex = newPlant.slot;

                    // Use a fallback width if container hasn't been measured yet
                    const effectiveWidth =
                        containerWidth > 0 ? containerWidth : 300;

                    // Calculate pot position based on the actual layout
                    // Container uses space-between with flex: 1 for each slot
                    // Each slot takes up 1/3 of the container width
                    const slotWidth = effectiveWidth / 3;

                    // Calculate the center of each slot
                    // Slot 0: 0 to slotWidth (center at slotWidth/2)
                    // Slot 1: slotWidth to 2*slotWidth (center at slotWidth + slotWidth/2)
                    // Slot 2: 2*slotWidth to 3*slotWidth (center at 2*slotWidth + slotWidth/2)
                    const potX = slotIndex * slotWidth + slotWidth / 2;
                    const potY = 45; // Center of the pot (90px height / 2)

                    setParticlePosition({ x: potX, y: potY });

                    // Trigger animation with a small delay
                    setTimeout(() => {
                        setShowParticles(true);
                    }, 500);
                };

                // If container width is already measured, trigger immediately
                if (containerWidth > 0) {
                    triggerAnimation();
                } else {
                    // Wait for container width to be measured, then trigger
                    const checkWidth = () => {
                        if (containerWidth > 0) {
                            triggerAnimation();
                        } else {
                            // Check again in 50ms
                            setTimeout(checkWidth, 50);
                        }
                    };
                    checkWidth();
                }
            }
        }

        // Update previous plants reference
        previousPlantsRef.current = plants || [];
    }, [plants, containerWidth]);

    const handleParticleAnimationComplete = () => {
        setShowParticles(false);
    };

    // Measure container width when layout changes
    const handleLayout = (event: any) => {
        const { width } = event.nativeEvent.layout;
        setContainerWidth(width);
    };

    // Map plants by slot for consistent rendering
    const slotMap: Record<number, any> = {};
    (plants || []).forEach((plant) => {
        if (typeof plant.slot === "number") {
            slotMap[plant.slot] = plant;
        }
    });

    // Fill up to 3 slots with either a plant or null (for empty)
    const slots = Array(potCount)
        .fill(null)
        .map((_, i) => slotMap[i] || null);

    // Memoize stage calculations for all plants to prevent unnecessary re-renders
    const plantStages = React.useMemo(() => {
        const stages: Record<string, GrowthStage> = {};

        slots.forEach((plant, idx) => {
            if (plant) {
                // PocketBase expanded relations are at plant.expand.plant
                // Note: plant.plant is just the ID string, not the full object
                const expandedPlant = plant.expand?.plant;
                const plantName =
                    expandedPlant?.name || plant.plant_name || "Unknown";
                const plantObject = expandedPlant || {
                    id: plant.plant || plant.plant_id,
                    name: plantName,
                    growth_time_hours: 24, // Default to 24 hours if expand failed
                    weather_bonus: plant.weather_bonus || {
                        sunny: 1,
                        cloudy: 1,
                        rainy: 1,
                    },
                    image_path: plant.image_path || "",
                    created_at: plant.planted_at,
                };

                const growthCalculation = GrowthService.calculateGrowthStage(
                    plant,
                    plantObject,
                    weatherCondition
                );

                stages[plant.id] = growthCalculation.stage as GrowthStage;
            }
        });
        return stages;
    }, [slots, weatherCondition]);

    // Handler for empty slot tap
    const handleEmptySlotPress = (slotIdx: number) => {
        if (isGardenFull) {
            // No log needed here
        } else {
            onPlantPress(slotIdx);
        }
    };

    // Refs for pot positions
    const potRefs = useRef<(View | null)[]>([null, null, null]);

    // Handler for planted plant tap - captures screen position
    const handlePlantPress = (plant: any, slotIdx: number) => {
        if (onPlantDetailsPress) {
            const potRef = potRefs.current[slotIdx];
            if (potRef) {
                // Measure the pot's position on screen
                potRef.measureInWindow((x, y, width, height) => {
                    const position = {
                        x: x + width / 2, // Center of pot
                        y: y + height / 2,
                    };
                    console.log("[GardenArea] 📍 Pot position measured:", position);
                    onPlantDetailsPress(plant, weatherCondition, position);
                });
            } else {
                // Fallback if ref not available
                onPlantDetailsPress(plant, weatherCondition, undefined);
            }
        }
    };

    return (
        <View
            ref={containerRef}
            onLayout={handleLayout}
            style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "flex-end",
                borderRadius: 8,
                height: 128,
                marginTop: 20,
                marginBottom: -20,
                position: "relative",
                backgroundColor: "transparent",
            }}
        >
            {/* Dirt Particles Animation */}
            <DirtParticles
                key={`particles-${gardenOwnerId}-${particlePosition.x}-${particlePosition.y}`}
                visible={showParticles}
                potPosition={particlePosition}
                onAnimationComplete={handleParticleAnimationComplete}
            />
            {slots.map((plant, idx) => {
                if (!plant) {
                    // Empty slot
                    return (
                        <TouchableOpacity
                            key={`empty-${idx}`}
                            onPress={() => handleEmptySlotPress(idx)}
                            style={{
                                flex: 1,
                                alignItems: "center",
                            }}
                        >
                            <Image
                                source={emptyPotImg}
                                style={{ width: potSize, height: potSize }}
                                contentFit="contain"
                                cachePolicy="memory-disk"
                                priority="high"
                                recyclingKey={`empty-pot-${idx}`}
                                onLoad={() => {
                                    // Image loaded successfully
                                }}
                                onError={(error) => {
                                    console.warn(
                                        "Failed to load empty pot image:",
                                        error
                                    );
                                }}
                            />
                            <Text
                                style={{
                                    fontSize: 10,
                                    color: "green",
                                    marginBottom: 20,
                                    marginTop: 10,
                                    fontWeight: "bold",
                                    padding: 6,
                                    paddingHorizontal: 12,
                                    borderRadius: 10,
                                }}
                            >
                                Tap to plant
                            </Text>
                        </TouchableOpacity>
                    );
                }

                // Get the memoized stage for this plant
                // PocketBase expanded relations are at plant.expand.plant
                // Note: plant.plant is just the ID string, not the full object
                const expandedPlant = plant.expand?.plant;
                const plantName =
                    expandedPlant?.name || plant.plant_name || "Unknown";
                const stage = plantStages[plant.id] || 2; // Default to dirt stage

                return (
                    <TouchableOpacity
                        key={plant.id || `plant-${idx}`}
                        onPress={() => handlePlantPress(plant, idx)}
                        style={{ flex: 1, alignItems: "center" }}
                    >
                        <View
                            ref={(ref) => { potRefs.current[idx] = ref; }}
                            style={{ position: "relative" }}
                        >
                            <Image
                                source={getPlantImage(plantName, stage)}
                                style={{ width: potSize, height: potSize }}
                                contentFit="contain"
                                cachePolicy="memory-disk"
                                priority="high"
                                transition={200}
                                recyclingKey={`${plantName}-${stage}-${plant.id}`}
                                onLoad={() => {
                                    // Image loaded successfully
                                }}
                                onError={(error) => {
                                    console.warn(
                                        "Failed to load plant image:",
                                        error
                                    );
                                }}
                            />
                            {/* How today's weather here is changing its speed */}
                            {stage < 5 && expandedPlant && (
                                <WeatherSpeedChip plant={expandedPlant} weatherCondition={weatherCondition} />
                            )}
                            {/* Shining stars animation for mature plants */}
                            {stage === 5 && (
                                <View
                                    style={{
                                        position: "absolute",
                                        top: 0,
                                        left: potSize * 0.11,
                                        width: potSize * 0.78,
                                        height: potSize * 0.78,
                                        justifyContent: "center",
                                        alignItems: "center",
                                    }}
                                >
                                    <LottieView
                                        source={require("../../assets/lottie/shining-stars.json")}
                                        autoPlay
                                        loop
                                        style={{
                                            width: potSize * 0.89,
                                            height: potSize * 0.89,
                                        }}
                                    />
                                </View>
                            )}
                        </View>
                        <View
                            style={{
                                marginBottom: 20,
                                marginTop: 10,
                                paddingVertical: 6,
                                paddingHorizontal: 12,
                                borderRadius: 999,
                                backgroundColor:
                                    stage === 5 ? "#4CAF50" : "transparent",
                            }}
                        >
                            <Text
                                style={{
                                    fontSize: 10,
                                    color: stage === 5 ? "white" : "#333",
                                    fontWeight: "bold",
                                }}
                            >
                                {plantName}
                            </Text>
                        </View>
                    </TouchableOpacity>
                );
            })}
        </View>
    );
};

export default GardenArea;
