import React, { useState, useRef, useEffect } from "react";
import {
    View,
    Text,
    Alert,
    ActivityIndicator,
    TouchableOpacity,
    Dimensions,
    Image,
    Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import { WeatherService } from "../services/weatherService";
import { SELFIE_KEYS, SelfieKey, isSelfieKey, selfieKeyForWeather } from "../utils/selfies";
import { CameraView, useCameraPermissions } from "expo-camera";
import { pb } from "../utils/pocketbase";
import LottieView from "lottie-react-native";
// Note: expo-file-system legacy API for SDK 55 compatibility
import * as FileSystem from "expo-file-system/legacy";

const { width: screenWidth } = Dimensions.get("window");
const CAMERA_SIZE = Math.min(screenWidth * 0.3, 300);

const WEATHER_TYPES = [
    {
        key: "sunny",
        label: "How do you feel when it's sunny?",
        color: "#FFD700",
        lottieSource: require("../../assets/lottie/sunny.json"),
    },
    {
        key: "cloudy",
        label: "How do you feel when it's cloudy?",
        color: "#B0B0B0",
        lottieSource: require("../../assets/lottie/cloudy.json"),
    },
    {
        key: "rainy",
        label: "How do you feel when it's rainy?",
        color: "#4A90E2",
        lottieSource: require("../../assets/lottie/rainy.json"),
    },
    {
        key: "snowy",
        label: "How do you feel when it's snowy?",
        color: "#F0F8FF",
        lottieSource: require("../../assets/lottie/snowy.json"),
    },
    {
        key: "thunderstorm",
        label: "How do you feel during a thunderstorm?",
        color: "#2C3E50",
        lottieSource: require("../../assets/lottie/thunderstorm.json"),
    },
];

/**
 * Today's weather where the user is, as a selfie slot. Uses the weather on
 * their record if we have it; otherwise reports their location (which also
 * loads their weather for the home screen). Falls back to sunny.
 */
async function detectTodaysSelfieKey(): Promise<SelfieKey> {
    const condition = (pb.authStore.model as any)?.weather_condition;
    if (condition) return selfieKeyForWeather(condition);
    try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status !== "granted") return "sunny";
        const position =
            (await Location.getLastKnownPositionAsync({ maxAge: 60 * 60 * 1000 }).catch(() => null)) ??
            (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        const weather = await WeatherService.updateLocation(position.coords.latitude, position.coords.longitude);
        return selfieKeyForWeather(weather?.current?.weather?.[0]?.main);
    } catch {
        return "sunny";
    }
}

/**
 * Selfie capture.
 *   /selfie                 signup: one selfie for today's weather
 *   /selfie?weather=rainy   add one selfie (prompted when that weather happens)
 *   /selfie?all=1           retake all five
 */
export default function Selfie() {
    const params = useLocalSearchParams<{ weather?: string; all?: string }>();
    const mode: "signup" | "single" | "all" =
        params.all === "1" ? "all" : isSelfieKey(params.weather) ? "single" : "signup";

    const [keys, setKeys] = useState<SelfieKey[] | null>(
        mode === "all" ? [...SELFIE_KEYS] : mode === "single" ? [params.weather as SelfieKey] : null
    );
    useEffect(() => {
        if (mode === "signup" && !keys) {
            detectTodaysSelfieKey().then((key) => setKeys([key]));
        }
    }, [mode, keys]);

    const steps = (keys || []).map((key) => WEATHER_TYPES.find((w) => w.key === key)!).filter(Boolean);

    const [currentIndex, setCurrentIndex] = useState(0);
    const [selfies, setSelfies] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(false);
    const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
    const cameraRef = useRef<CameraView>(null);
    const [permission, requestPermission] = useCameraPermissions();

    const currentWeather = steps[currentIndex] || WEATHER_TYPES[0];
    const isLastStep = currentIndex >= steps.length - 1;

    const handleCapture = async () => {
        if (cameraRef.current) {
            const photo = await cameraRef.current.takePictureAsync({
                quality: 0.7,
            });
            setCapturedPhoto(photo.uri);
            // Store the file URI for later upload
            setSelfies((prev) => ({
                ...prev,
                [currentWeather.key]: photo.uri,
            }));

            // Auto-advance to next weather type after a short delay
            setTimeout(() => {
                if (!isLastStep) {
                    setCurrentIndex((prev) => prev + 1);
                    setCapturedPhoto(null);
                } else {
                    // For the last selfie, ensure we include the just-captured photo
                    const updatedSelfies = {
                        ...selfies,
                        [currentWeather.key]: photo.uri,
                    };
                    saveSelfiesWithData(updatedSelfies);
                }
            }, 1000); // 1 second delay to show the captured photo
        }
    };

    const handleNext = async () => {
        if (!isLastStep) {
            setCurrentIndex((prev) => prev + 1);
            setCapturedPhoto(null);
        } else {
            await saveSelfies();
        }
    };

    const saveSelfies = async () => {
        await saveSelfiesWithData(selfies);
    };

    const saveSelfiesWithData = async (selfieData: Record<string, string>) => {
        setLoading(true);
        try {
            const user = pb.authStore.model;
            if (!user) throw new Error("No user found");

            // Create FormData for file uploads
            const formData = new FormData();

            for (const [weatherKey, fileUri] of Object.entries(selfieData)) {
                if (fileUri && fileUri.startsWith('file://')) {
                    // Get file info
                    const fileInfo = await FileSystem.getInfoAsync(fileUri);
                    if (fileInfo.exists) {
                        // Create a file object for FormData
                        const fileName = `selfie_${weatherKey}_${Date.now()}.jpg`;
                        formData.append(`selfie_${weatherKey}`, {
                            uri: fileUri,
                            type: 'image/jpeg',
                            name: fileName,
                        } as any);
                    }
                }
            }

            // Upload files to PocketBase
            await pb.collection("users").update(user.id, formData);

            if (mode === "single" && router.canGoBack()) {
                router.back();
            } else {
                router.replace("/home");
            }
        } catch (error: any) {
            console.error("Failed to save selfies:", error);
            Alert.alert("Error", `Failed to save selfies: ${error?.message || error}`);
        } finally {
            setLoading(false);
        }
    };

    if (!keys || steps.length === 0) {
        return (
            <View className="flex-1 justify-center items-center">
                <ActivityIndicator size="large" />
                <Text className="mt-4">Checking your weather...</Text>
            </View>
        );
    }

    if (!permission) {
        return (
            <View className="flex-1 justify-center items-center">
                <ActivityIndicator size="large" />
                <Text className="mt-4">Loading camera permissions...</Text>
            </View>
        );
    }

    if (!permission.granted) {
        return (
            <View className="flex-1 justify-center items-center px-5">
                <Text className="mb-8 text-xl font-bold text-center text-gray-800">
                    Camera permission is required to take selfies.
                </Text>
                <TouchableOpacity
                    className="px-8 py-3 mb-5 bg-blue-500 rounded-full"
                    onPress={requestPermission}
                >
                    <Text className="text-lg font-bold text-white">
                        Grant Permission
                    </Text>
                </TouchableOpacity>
            </View>
        );
    }

    if (loading) {
        return (
            <View className="flex-1 justify-center items-center">
                <ActivityIndicator size="large" />
                <Text className="mt-4">Saving your selfies...</Text>
            </View>
        );
    }

    return (
        <View className="flex-1 bg-white">
            {/* Title at top */}

            {/* Camera view in center */}
            <View className="flex-1 justify-center items-center">
                <LottieView
                    source={currentWeather.lottieSource}
                    autoPlay
                    loop
                    style={{
                        width: CAMERA_SIZE * 6,
                        height: CAMERA_SIZE * 6,
                        position: "absolute",
                        zIndex: 1,
                        opacity: 0.7,
                        marginBottom: 60,
                    }}
                />
                {capturedPhoto ? (
                    <Image
                        source={{ uri: capturedPhoto }}
                        className="overflow-hidden rounded-full"
                        style={{
                            width: CAMERA_SIZE,
                            height: CAMERA_SIZE,
                            borderRadius: CAMERA_SIZE,
                        }}
                    />
                ) : (
                    <View
                        className="overflow-hidden rounded-full"
                        style={{
                            width: CAMERA_SIZE,
                            height: CAMERA_SIZE,
                            borderRadius: CAMERA_SIZE / 2,
                        }}
                    >
                        <CameraView
                            ref={cameraRef}
                            style={{
                                width: CAMERA_SIZE,
                                height: CAMERA_SIZE,
                                borderRadius: CAMERA_SIZE / 2,
                            }}
                            facing="front"
                            ratio="1:1"
                        />
                    </View>
                )}
                <View className="flex justify-center items-center px-5 pt-10">
                    <Text className="text-xl font-bold text-center text-gray-800">
                        {currentWeather.label}
                    </Text>
                </View>
            </View>

            {/* Bottom section with progress and buttons */}
            <View className="px-5 pb-10">
                {/* Progress dots and text */}
                <View className="items-center mb-6">
                    <View className="flex-row mb-3">
                        {steps.length > 1 && steps.map((weather, index) => (
                            <View key={weather.key} className="mx-1">
                                <LottieView
                                    source={weather.lottieSource}
                                    autoPlay={index <= currentIndex}
                                    loop={index <= currentIndex}
                                    style={{ width: 50, height: 50 }}
                                />
                            </View>
                        ))}
                    </View>
                    {steps.length > 1 ? (
                        <Text className="text-base text-gray-600">
                            {currentIndex + 1} of {steps.length}
                        </Text>
                    ) : (
                        <Text className="text-base text-center text-gray-600">
                            {mode === "signup"
                                ? "This is how friends see you on days like today. You'll add other weather as it happens."
                                : "Friends will see this whenever it's like this where you are."}
                        </Text>
                    )}
                </View>

                {/* Buttons */}
                {!capturedPhoto ? (
                    <TouchableOpacity
                        className="py-4 w-full bg-blue-500 rounded-full"
                        onPress={handleCapture}
                    >
                        <Text className="text-lg font-bold text-center text-white">
                            Take Photo
                        </Text>
                    </TouchableOpacity>
                ) : (
                    <View className="py-4 w-full bg-gray-300 rounded-full">
                        <Text className="text-lg font-bold text-center text-gray-600">
                            {!isLastStep ? "Moving to next..." : "Saving..."}
                        </Text>
                    </View>
                )}
            </View>
        </View>
    );
}
