// @ts-ignore
import tzlookup from "tz-lookup";
import { DateTime } from "luxon";
import type { ServerWeather, HourlyForGraph } from "../services/weatherService";

// Background color for the time of day at the weather's location
export const getBackgroundColor = (hour: number): string => {
    if (hour >= 6 && hour < 9) return "#FFA500"; // Sunrise orange
    if (hour >= 9 && hour < 18) return "#87CEEB"; // Day blue
    if (hour >= 18 && hour < 21) return "#FF8C00"; // Sunset orange
    return "#191970"; // Night blue
};

/**
 * IANA timezone for the weather's location: the server's (from OneCall), else
 * looked up from coordinates, else the device's.
 */
export function resolveTimezone(
    weather: Pick<ServerWeather, "timezone"> | null | undefined,
    latitude?: number | null,
    longitude?: number | null
): string {
    if (weather?.timezone) return weather.timezone;
    if (typeof latitude === "number" && typeof longitude === "number") {
        try {
            return tzlookup(latitude, longitude);
        } catch {
            // fall through
        }
    }
    return DateTime.local().zoneName || "UTC";
}

export interface DisplayWeather {
    current: any;
    forecast: any[];
    hourly: ServerWeather["hourly"];
    hourlyForGraph: HourlyForGraph[];
    daily: ServerWeather["daily"];
    cityName: string;
    timezone: string;
    localHour: number;
    backgroundColor: string;
}

/** Server weather -> what the cards and weather modal render. */
export function toDisplayWeather(
    weather: ServerWeather,
    latitude?: number | null,
    longitude?: number | null
): DisplayWeather {
    const timezone = resolveTimezone(weather, latitude, longitude);
    const localHour = DateTime.now().setZone(timezone).hour;
    const hourly = weather.hourly || [];
    return {
        current: weather.current,
        forecast: weather.forecast || [],
        hourly,
        hourlyForGraph: hourly.slice(0, 25) as HourlyForGraph[],
        daily: weather.daily || [],
        cityName: weather.cityName || weather.current?.name || "",
        timezone,
        localHour,
        backgroundColor: getBackgroundColor(localHour),
    };
}
