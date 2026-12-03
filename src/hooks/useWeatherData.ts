import { useState, useCallback, useRef, useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { WeatherService, HourlyForecast, DailyForecast, HourlyForGraph, ServerWeather } from "../services/weatherService";
import { toDisplayWeather, getBackgroundColor, DisplayWeather } from "../utils/weatherDisplay";

export { getBackgroundColor };

export interface WeatherState {
    weather: any | null;
    forecast: any[];
    hourly: HourlyForecast[];
    hourlyForGraph: HourlyForGraph[];
    daily: DailyForecast[];
    cityName: string;
    timezone: string;
    backgroundColor: string;
    loading: boolean;
    error: string | null;
    lastUpdated: Date | null;
}

export interface WeatherActions {
    fetchWeatherData: (latitude: number, longitude: number) => Promise<void>;
    refreshWeather: () => Promise<void>;
    clearError: () => void;
}

const LOCAL_WEATHER_KEY = "weather_last_v2";
// Stable empties so effects keyed on these don't re-run every render.
const EMPTY: any[] = [];

/**
 * The signed-in user's weather.
 *
 * 1. Paint the last weather saved on this device immediately (no network).
 * 2. One request to the server with our location. The server returns stored
 *    weather (refreshing from OpenWeather only if it's 30+ minutes old or we
 *    moved), and keeps our garden's weather in sync, which drives growth.
 */
export function useWeatherData(
    latitude?: number | null,
    longitude?: number | null,
    userId?: string | null
): WeatherState & WeatherActions {
    const [display, setDisplay] = useState<DisplayWeather | null>(null);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

    const currentLocation = useRef<{ latitude: number; longitude: number } | null>(null);

    const apply = useCallback((weather: ServerWeather, lat: number, lon: number) => {
        setDisplay(toDisplayWeather(weather, lat, lon));
        setLastUpdated(weather.fetchedAt ? new Date(String(weather.fetchedAt).replace(" ", "T")) : new Date());
        setLoading(false);
    }, []);

    const fetchWeatherData = useCallback(async (lat: number, lon: number) => {
        if (!userId) return;
        setError(null);
        currentLocation.current = { latitude: lat, longitude: lon };
        const locationKey = WeatherService.getCacheKey(lat, lon);

        // 1. Last weather on this device, instantly.
        let showedLocal = false;
        try {
            const saved = await AsyncStorage.getItem(LOCAL_WEATHER_KEY);
            if (saved) {
                const local = JSON.parse(saved);
                if (local?.userId === userId && local?.key === locationKey && local?.weather?.current) {
                    apply(local.weather, lat, lon);
                    showedLocal = true;
                }
            }
        } catch {
            // ignore and go to the network
        }
        if (!showedLocal) setLoading(true);

        // 2. Fresh from the server.
        try {
            const weather = await WeatherService.updateLocation(lat, lon);
            if (weather?.current) {
                apply(weather, lat, lon);
                AsyncStorage.setItem(
                    LOCAL_WEATHER_KEY,
                    JSON.stringify({ userId, key: locationKey, weather })
                ).catch(() => {});
            } else if (!showedLocal) {
                setError("Weather isn't available yet. Pull to refresh in a minute.");
            }
        } catch (err) {
            console.warn("[Weather] Could not load weather:", err);
            if (!showedLocal) {
                const message = err instanceof Error ? err.message : "Unknown error";
                setError(`Failed to fetch weather data: ${message}`);
            }
        } finally {
            setLoading(false);
        }
    }, [userId, apply]);

    // Refresh weather data
    const refreshWeather = useCallback(async () => {
        if (!currentLocation.current) return;
        await fetchWeatherData(currentLocation.current.latitude, currentLocation.current.longitude);
    }, [fetchWeatherData]);

    const clearError = useCallback(() => {
        setError(null);
    }, []);

    // Fetch when the location (or signed-in user) changes
    useEffect(() => {
        if (typeof latitude === "number" && typeof longitude === "number") {
            fetchWeatherData(latitude, longitude);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [latitude, longitude, userId]);

    return {
        weather: display?.current ?? null,
        forecast: display?.forecast ?? EMPTY,
        hourly: (display?.hourly as HourlyForecast[]) ?? EMPTY,
        hourlyForGraph: display?.hourlyForGraph ?? EMPTY,
        daily: (display?.daily as DailyForecast[]) ?? EMPTY,
        cityName: display?.cityName ?? "",
        timezone: display?.timezone ?? "",
        backgroundColor: display?.backgroundColor ?? "#87CEEB",
        loading,
        error,
        lastUpdated,
        fetchWeatherData,
        refreshWeather,
        clearError,
    };
}

export default useWeatherData;
