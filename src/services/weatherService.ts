import { pb, fwfApi } from "../utils/pocketbase";
import { z } from "zod";

const ZWeatherCondition = z.object({
    main: z.string(),
    description: z.string(),
    icon: z.string(),
});

const ZHourlyForecast = z.object({
    dt: z.number(),
    temp: z.number(),
    feels_like: z.number(),
    humidity: z.number(),
    pressure: z.number(),
    weather: z.array(ZWeatherCondition),
    wind_speed: z.number(),
    wind_deg: z.number(),
    pop: z.number(), // precipitation probability (0-1)
    uvi: z.number(), // UV index
    visibility: z.number().optional(),
    clouds: z.number().optional(),
});

const ZHourlyForGraph = z.object({
    dt: z.number(),
    temp: z.number(),
    feels_like: z.number(),
    humidity: z.number(),
    pressure: z.number(),
    weather: z.array(ZWeatherCondition),
    wind_speed: z.number(),
    wind_deg: z.number(),
    pop: z.number().optional(),
    uvi: z.number(), // UV index
    visibility: z.number().optional(),
    clouds: z.number().optional(),
});

const ZDailyForecast = z.object({
    dt: z.number(),
    temp: z.object({
        day: z.number(),
        min: z.number(),
        max: z.number(),
        night: z.number(),
        eve: z.number(),
        morn: z.number(),
    }),
    feels_like: z.object({
        day: z.number(),
        night: z.number(),
        eve: z.number(),
        morn: z.number(),
    }),
    humidity: z.number(),
    pressure: z.number(),
    weather: z.array(ZWeatherCondition),
    wind_speed: z.number(),
    wind_deg: z.number(),
    pop: z.number(),
    uvi: z.number(),
    clouds: z.number().optional(),
});

const ZWeatherData = z.object({
    current: z.any(),
    forecast: z.array(z.any()),
    hourly: z.array(ZHourlyForecast).optional(),
    daily: z.array(ZDailyForecast).optional(),
    // IANA timezone of the location (from OneCall), e.g. "America/New_York"
    timezone: z.string().optional(),
})

export const ZCompleteWeatherData = ZWeatherData.extend({
    hourlyForGraph: z.array(ZHourlyForGraph).optional(),
    cityName: z.string(),
    localHour: z.number(),
    backgroundColor: z.string(),
})

const ZCoordinates = z.object({
    latitude: z.number(),
    longitude: z.number(),
})

export type WeatherData = z.infer<typeof ZWeatherData>;

export type Coordinates = z.infer<typeof ZCoordinates>;

export interface FiveDayForecast {
    date: string;
    high: number;
    low: number;
    icon: string;
}

// New interfaces for OneCall API 3.0
export interface HourlyForecast {
    dt: number;
    temp: number;
    feels_like: number;
    humidity: number;
    pressure: number;
    weather: WeatherCondition[];
    wind_speed: number;
    wind_deg: number;
    pop: number; // precipitation probability (0-1)
    uvi: number; // UV index
    visibility?: number;
    clouds?: number;
}

export interface HourlyForGraph {
    dt: number;
    temp: number;
    feels_like: number;
    humidity: number;
    pressure: number;
    weather: WeatherCondition[];
    wind_speed: number;
    wind_deg: number;
    pop?: number;
    uvi: number; // UV index
    visibility?: number;
    clouds?: number;
}

export interface DailyForecast {
    dt: number;
    temp: {
        day: number;
        min: number;
        max: number;
        night: number;
        eve: number;
        morn: number;
    };
    feels_like: {
        day: number;
        night: number;
        eve: number;
        morn: number;
    };
    humidity: number;
    pressure: number;
    weather: WeatherCondition[];
    wind_speed: number;
    wind_deg: number;
    pop: number; // precipitation probability (0-1)
    uvi: number; // UV index
    clouds?: number;
}

export interface WeatherCondition {
    main: string;
    description: string;
    icon: string;
}

export type CompleteWeatherData = z.infer<typeof ZCompleteWeatherData>;






/** Weather as stored and returned by the server (pb_hooks/lib/fwf.js shapeOneCall). */
export type ServerWeather = WeatherData & {
    cityName: string;
    fetchedAt?: string;
};

export class WeatherService {
    /**
     * Report the device's location and get the user's weather + forecast.
     *
     * The server fetches from OpenWeather (only if the stored copy is over 30
     * minutes old or the user moved ~1km), saves it, and updates the user's
     * weather condition, which drives their garden's growth. The app never
     * calls OpenWeather itself.
     */
    static async updateLocation(latitude: number, longitude: number): Promise<ServerWeather | null> {
        const result = await fwfApi<{ weather: ServerWeather | null }>("location", { latitude, longitude });
        return result.weather;
    }

    /**
     * Stored weather + forecast for the signed-in user and/or their friends,
     * keyed by user id. No OpenWeather calls; one request for up to 50 people.
     */
    static async getWeatherForUsers(userIds: string[]): Promise<Record<string, ServerWeather>> {
        const ids = Array.from(new Set(userIds.filter(Boolean))).slice(0, 50);
        if (ids.length === 0) return {};
        const result = await pb.send<{ weather: Record<string, ServerWeather> }>("/api/fwf/weather", {
            method: "GET",
            query: { users: ids.join(",") },
        });
        return result.weather || {};
    }

    /**
     * ~1km grid key for a location (used to match the on-device weather copy).
     */
    static getCacheKey(latitude: number, longitude: number): string {
        return `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
    }

    /**
     * Aggregate forecast data into 5-day format
     */
    static aggregateToFiveDay(forecastList: any[]): FiveDayForecast[] {
        if (!forecastList || forecastList.length === 0) return [];

        const days: {
            [date: string]: {
                date: string;
                high: number;
                low: number;
                icon: string;
            };
        } = {};

        forecastList.forEach((item: any) => {
            // Validate item structure
            if (!item || !item.main || !item.weather || !item.weather[0]) {
                return;
            }

            // Handle both old API format (dt_txt) and new OneCall API format (dt)
            let date: string;
            let hour: number;

            try {
                if (item.dt_txt && typeof item.dt_txt === "string") {
                    // Handle both old API format (space-separated) and ISO format
                    if (item.dt_txt.includes(" ")) {
                        // Old API format: "2025-07-16 15:00:00"
                        const parts = item.dt_txt.split(" ");
                        if (parts.length >= 2) {
                            date = parts[0];
                            hour = parseInt(parts[1].split(":")[0], 10);
                        } else {
                            return;
                        }
                    } else {
                        // ISO format: "2025-07-16T15:00:00.000Z"
                        const dateObj = new Date(item.dt_txt);
                        if (isNaN(dateObj.getTime())) {
                            return;
                        }
                        date = dateObj.toISOString().split("T")[0];
                        hour = dateObj.getHours();
                    }
                } else if (item.dt && typeof item.dt === "number") {
                    // New OneCall API format
                    const dateObj = new Date(item.dt * 1000);
                    date = dateObj.toISOString().split("T")[0];
                    hour = dateObj.getHours();
                } else {
                    return;
                }

                if (!days[date]) {
                    days[date] = {
                        date,
                        high: item.main.temp_max || item.main.temp || 0,
                        low: item.main.temp_min || item.main.temp || 0,
                        icon: item.weather[0].icon || "01d",
                    };
                } else {
                    days[date].high = Math.max(
                        days[date].high,
                        item.main.temp_max || item.main.temp || 0
                    );
                    days[date].low = Math.min(
                        days[date].low,
                        item.main.temp_min || item.main.temp || 0
                    );
                }
                // Use the icon from the midday forecast if possible
                if (hour === 12) {
                    days[date].icon = item.weather[0].icon || "01d";
                }
            } catch (error) {
                return;
            }
        });

        // Return only the first 5 days
        return Object.values(days).slice(0, 5);
    }

}
