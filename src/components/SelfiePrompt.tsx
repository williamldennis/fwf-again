import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { router } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { missingSelfieForWeather, SelfieKey } from "../utils/selfies";

const COPY: Record<SelfieKey, { emoji: string; text: string }> = {
    sunny: { emoji: "☀️", text: "It's sunny. Add your sunny-day selfie" },
    cloudy: { emoji: "☁️", text: "It's cloudy. Add your cloudy-day selfie" },
    rainy: { emoji: "🌧️", text: "It's raining. Add your rainy-day selfie" },
    snowy: { emoji: "❄️", text: "It's snowing. Add your snow-day selfie" },
    thunderstorm: { emoji: "⛈️", text: "Storm's here. Add your stormy selfie" },
};

const dismissKey = (key: SelfieKey) => `selfie_prompt_dismissed_${key}`;
const today = () => new Date().toDateString();

/**
 * Signup only asks for one selfie. When the weather turns to one the user
 * doesn't have a selfie for yet, invite them to add it. Dismissible for the day.
 */
export default function SelfiePrompt({
    selfieUrls,
    weatherCondition,
}: {
    selfieUrls: Record<string, string> | null | undefined;
    weatherCondition: string | null | undefined;
}) {
    const missing = missingSelfieForWeather(selfieUrls, weatherCondition);
    const [dismissed, setDismissed] = useState(true);

    useEffect(() => {
        let cancelled = false;
        if (!missing) return;
        AsyncStorage.getItem(dismissKey(missing))
            .then((value) => {
                if (!cancelled) setDismissed(value === today());
            })
            .catch(() => {
                if (!cancelled) setDismissed(false);
            });
        return () => {
            cancelled = true;
        };
    }, [missing]);

    // Only once we know who they are (selfieUrls loaded) and the weather.
    if (!missing || !selfieUrls || dismissed) return null;

    const { emoji, text } = COPY[missing];
    const dismiss = () => {
        setDismissed(true);
        AsyncStorage.setItem(dismissKey(missing), today()).catch(() => {});
    };

    return (
        <View
            style={{
                position: "absolute",
                top: 110,
                left: 16,
                right: 16,
                zIndex: 20,
                flexDirection: "row",
                alignItems: "center",
                backgroundColor: "rgba(255,255,255,0.95)",
                borderRadius: 16,
                paddingVertical: 10,
                paddingHorizontal: 14,
                shadowColor: "#000",
                shadowOpacity: 0.12,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 2 },
                elevation: 4,
            }}
        >
            <TouchableOpacity
                style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
                onPress={() => router.push(`/selfie?weather=${missing}`)}
                accessibilityRole="button"
                accessibilityLabel={text}
            >
                <Text style={{ fontSize: 22, marginRight: 10 }}>{emoji}</Text>
                <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: "#222" }}>{text}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={dismiss} hitSlop={12} accessibilityLabel="Not now">
                <Text style={{ fontSize: 16, color: "#888", marginLeft: 10 }}>✕</Text>
            </TouchableOpacity>
        </View>
    );
}
