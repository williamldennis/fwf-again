/// <reference path="../../pb_data/types.d.ts" />

// Shared server-side game rules for Fair Weather Friends.
//
// PocketBase runs each hook handler in its own isolated JS context, so handlers
// load this file with `require(`${__hooks}/lib/fwf.js`)` inside the handler.
// Keep these rules in step with src/services/growthService.ts and
// src/services/xpService.ts on the client.

// ---------------------------------------------------------------------------
// Weather -> growth
// ---------------------------------------------------------------------------

// API condition -> plant weather_bonus key (mirrors src/utils/weatherUtils.ts).
const WEATHER_KEY = {
    clear: "sunny",
    clouds: "cloudy",
    rain: "rainy",
    drizzle: "rainy",
    mist: "rainy",
    fog: "rainy",
    haze: "rainy",
    snow: "rainy",
    thunderstorm: "rainy",
};

function parseJSON(raw, fallback) {
    if (raw === null || raw === undefined || raw === "") return fallback;
    if (typeof raw === "object") return raw;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return fallback;
    }
}

function weatherBonus(weatherBonusRaw, condition) {
    const bonuses = parseJSON(weatherBonusRaw, null);
    if (!bonuses || !condition) return 1;
    const key = WEATHER_KEY[String(condition).toLowerCase()];
    if (!key) return 1;
    const value = Number(bonuses[key]);
    return isFinite(value) && value > 0 ? value : 1;
}

// PocketBase date strings look like "2026-07-03 19:33:20.123Z".
function parseDate(value) {
    if (!value) return null;
    const d = new Date(String(value).replace(" ", "T"));
    return isNaN(d.getTime()) ? null : d;
}

function hoursBetween(from, to) {
    if (!from || !to) return 0;
    return Math.max(0, (to.getTime() - from.getTime()) / 3600000);
}

/**
 * Bring a planted_plants record's accumulated growth up to `now`, crediting the
 * time since growth_updated_at at the given weather condition's bonus.
 * Mutates the record (does not save). Returns { growthHours, isMature }.
 */
function accumulateGrowth(plantedPlant, plant, condition, now) {
    const growthTime = plant.getFloat("growth_time_hours") || 24;
    let growthHours = plantedPlant.getFloat("growth_hours");
    let since = parseDate(plantedPlant.getString("growth_updated_at"));

    // Records planted before growth tracking existed: start from planted_at.
    if (!since) {
        since = parseDate(plantedPlant.getString("planted_at")) || now;
        growthHours = 0;
    }

    growthHours += hoursBetween(since, now) * weatherBonus(plant.getString("weather_bonus"), condition);

    const isMature = plantedPlant.getBool("is_mature") || growthHours >= growthTime;

    plantedPlant.set("growth_hours", growthHours);
    plantedPlant.set("growth_updated_at", now.toISOString());
    plantedPlant.set("is_mature", isMature);
    if (isMature) plantedPlant.set("current_stage", 5);

    return { growthHours: growthHours, isMature: isMature, growthTime: growthTime };
}

/**
 * Credit growth up to now for every growing plant in one garden, using the
 * weather condition that was in effect over that period.
 */
function accumulateGarden(app, gardenOwnerId, condition, now) {
    const plants = app.findRecordsByFilter(
        "planted_plants",
        "garden_owner = {:owner} && harvested_at = ''",
        "",
        0,
        0,
        { owner: gardenOwnerId }
    );
    const plantCache = {};
    for (const pp of plants) {
        const plantId = pp.getString("plant");
        if (!plantCache[plantId]) {
            try {
                plantCache[plantId] = app.findRecordById("plants", plantId);
            } catch (_) {
                continue;
            }
        }
        accumulateGrowth(pp, plantCache[plantId], condition, now);
        app.save(pp);
    }
    return plants.length;
}

// ---------------------------------------------------------------------------
// XP
// ---------------------------------------------------------------------------

// Mirrors XP_THRESHOLDS in src/services/xpService.ts.
const XP_THRESHOLDS = [
    0, 100, 250, 450, 700, 1000, 1350, 1750, 2200, 2700, 3300, 4000, 4800, 5700,
    6700, 7800, 9000, 10300, 11700, 13200, 14800, 16500, 18300, 20200, 22200,
    24300, 26500, 28800, 31200, 33700, 36300, 39000, 41800, 44700, 47700, 50800,
    54000, 57300, 60700, 64200, 67800, 71500, 75300, 79200, 83200, 87300, 91500,
    95800, 100200, 104700,
];

function levelFromXP(totalXP) {
    for (let i = XP_THRESHOLDS.length - 1; i >= 0; i--) {
        if (totalXP >= XP_THRESHOLDS[i]) return Math.min(i + 1, 50);
    }
    return 1;
}

function xpToNextLevel(level) {
    if (level >= 50) return 0;
    return XP_THRESHOLDS[level] - XP_THRESHOLDS[level - 1];
}

/**
 * Record an XP transaction and bump the user's totals. Call inside a
 * transaction (pass txApp) so concurrent awards can't overwrite each other.
 */
function awardXP(app, userId, amount, actionType, description, context) {
    const user = app.findRecordById("users", userId);
    const previousLevel = user.getInt("current_level") || 1;
    const total = user.getInt("total_xp") + amount;
    const level = levelFromXP(total);

    const txCollection = app.findCollectionByNameOrId("xp_transactions");
    const tx = new Record(txCollection);
    tx.set("user", userId);
    tx.set("amount", amount);
    tx.set("action_type", actionType);
    tx.set("description", description);
    tx.set("context_data", context || {});
    app.save(tx);

    user.set("total_xp", total);
    user.set("current_level", level);
    user.set("xp_to_next_level", xpToNextLevel(level));
    app.save(user);

    return {
        success: true,
        newTotalXP: total,
        newLevel: level,
        leveledUp: level > previousLevel,
    };
}

// ---------------------------------------------------------------------------
// Progression: one number (XP). Levels unlock plants and pots.
// Mirrors src/utils/progression.ts on the app.
// ---------------------------------------------------------------------------

const BASE_HARVEST_XP = 20;

/** Pots in a garden for its owner's level: 3, a 4th at level 5, a 5th at 10. */
function potsForLevel(level) {
    const l = Number(level) || 1;
    return 3 + (l >= 5 ? 1 : 0) + (l >= 10 ? 1 : 0);
}

/** XP for harvesting: a base plus the plant's value (old harvest points). */
function harvestXP(plant) {
    return BASE_HARVEST_XP + (plant.getInt("harvest_points") || 0);
}

function unlockLevel(plant) {
    return Math.max(1, plant.getInt("unlock_level") || 1);
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------

// Whether userId may plant in or harvest from ownerId's garden: their own, or
// a friend in either direction (one has the other's phone number in contacts).
function canTendGarden(app, userId, ownerId) {
    if (!userId || !ownerId) return false;
    if (userId === ownerId) return true;
    const rows = arrayOf(new DynamicModel({ id: "" }));
    app.db()
        .newQuery(
            `SELECT c.id FROM user_contacts c
               JOIN users u ON u.phone_number = c.contact_phone AND u.phone_number != ''
              WHERE (c.user = {:a} AND u.id = {:b}) OR (c.user = {:b} AND u.id = {:a})
              LIMIT 1`
        )
        .bind({ a: userId, b: ownerId })
        .all(rows);
    return rows.length > 0;
}

function logActivity(app, fields) {
    const collection = app.findCollectionByNameOrId("garden_activities");
    const activity = new Record(collection);
    activity.set("garden_owner", fields.gardenOwner);
    activity.set("actor", fields.actor);
    activity.set("activity_type", fields.type);
    activity.set("plant", fields.plant);
    activity.set("planted_plant", fields.plantedPlant);
    activity.set("plant_name", fields.plantName);
    activity.set("actor_name", fields.actorName);
    app.save(activity);
    return activity;
}

// ---------------------------------------------------------------------------
// Weather (the server is the only thing that talks to OpenWeather)
// ---------------------------------------------------------------------------

// How old stored weather can get before we fetch again. Each refresh is one
// paid One Call request, so this is the main cost dial (env: WEATHER_STALE_MINUTES).
function weatherStaleMs() {
    const minutes = Number($os.getenv("WEATHER_STALE_MINUTES")) || 30;
    return Math.max(5, minutes) * 60 * 1000;
}
// Re-geocode the city only when someone moves this far (degrees, ~2km).
const GEOCODE_MOVE_DEG = 0.02;

function openWeatherGet(path) {
    const key = $os.getenv("OPENWEATHER_API_KEY");
    if (!key) throw new Error("OPENWEATHER_API_KEY is not set");
    let res;
    try {
        res = $http.send({
            // OPENWEATHER_BASE_URL is only for local testing against a stub.
            url:
                ($os.getenv("OPENWEATHER_BASE_URL") || "https://api.openweathermap.org") +
                path +
                (path.indexOf("?") >= 0 ? "&" : "?") +
                "appid=" +
                key,
            method: "GET",
            timeout: 15,
        });
    } catch (err) {
        // Don't let the request URL (which carries the API key) reach the logs.
        throw new Error("OpenWeather request failed: " + String(err).split(key).join("***"));
    }
    if (res.statusCode !== 200) {
        throw new Error("OpenWeather returned " + res.statusCode);
    }
    return res.json;
}

function reverseGeocode(lat, lon) {
    try {
        const data = openWeatherGet("/geo/1.0/reverse?limit=1&lat=" + lat + "&lon=" + lon);
        if (data && data.length > 0) return data[0].district || data[0].name || "";
    } catch (_) {}
    return "";
}

function condition(w) {
    const first = (w && w[0]) || {};
    return { main: first.main || "", description: first.description || "", icon: first.icon || "" };
}

/**
 * OneCall 3.0 response -> the shape the app renders (same as the old
 * client-side WeatherService.fetchWeatherData output), plus timezone.
 */
function shapeOneCall(data, cityName) {
    const c = data.current;
    const current = c
        ? {
              name: cityName,
              main: { temp: c.temp, feels_like: c.feels_like, humidity: c.humidity, pressure: c.pressure },
              weather: [condition(c.weather)],
              wind: { speed: c.wind_speed, deg: c.wind_deg },
              dt: c.dt,
              dt_txt: new Date(c.dt * 1000).toISOString(),
          }
        : null;

    const hourlyRaw = data.hourly || [];
    const forecast = hourlyRaw.slice(0, 40).map((h) => ({
        dt: h.dt,
        dt_txt: new Date(h.dt * 1000).toISOString(),
        main: {
            temp: h.temp,
            feels_like: h.feels_like,
            humidity: h.humidity,
            pressure: h.pressure,
            temp_min: h.temp,
            temp_max: h.temp,
        },
        weather: [condition(h.weather)],
        wind: { speed: h.wind_speed, deg: h.wind_deg },
    }));

    const hourly = hourlyRaw.slice(0, 25).map((h) => ({
        dt: h.dt,
        temp: h.temp,
        feels_like: h.feels_like,
        humidity: h.humidity,
        pressure: h.pressure,
        weather: [condition(h.weather)],
        wind_speed: h.wind_speed,
        wind_deg: h.wind_deg,
        pop: h.pop || 0,
        uvi: h.uvi || 0,
        visibility: h.visibility,
        clouds: h.clouds,
    }));

    const daily = (data.daily || []).slice(0, 7).map((d) => ({
        dt: d.dt,
        temp: d.temp,
        feels_like: d.feels_like,
        humidity: d.humidity,
        pressure: d.pressure,
        weather: [condition(d.weather)],
        wind_speed: d.wind_speed,
        wind_deg: d.wind_deg,
        pop: d.pop || 0,
        uvi: d.uvi || 0,
        clouds: d.clouds,
    }));

    return {
        current: current,
        forecast: forecast,
        hourly: hourly,
        daily: daily,
        cityName: cityName,
        timezone: data.timezone || "",
    };
}

function findUserWeather(app, userId) {
    try {
        return app.findFirstRecordByFilter("user_weather", "user = {:user}", { user: userId });
    } catch (_) {
        return null;
    }
}

/**
 * Fetch fresh weather for a user, store the full forecast in user_weather and
 * the current condition on the user record (which credits growth at the old
 * weather via the users update hook). Returns the stored payload.
 */
function refreshUserWeather(app, user, options) {
    const lat = user.getFloat("latitude");
    const lon = user.getFloat("longitude");
    if (!lat && !lon) return null;

    let stored = findUserWeather(app, user.id);

    // City: reuse unless they've moved ~2km since we last looked it up.
    let city = stored ? stored.getString("city") : "";
    const geoLat = stored ? stored.getFloat("geocoded_lat") : 0;
    const geoLon = stored ? stored.getFloat("geocoded_lon") : 0;
    const moved = Math.abs(geoLat - lat) > GEOCODE_MOVE_DEG || Math.abs(geoLon - lon) > GEOCODE_MOVE_DEG;
    let geocoded = false;
    if (!city || moved) {
        city = reverseGeocode(lat, lon) || city || "Unknown";
        geocoded = true;
    }

    const raw = openWeatherGet(
        "/data/3.0/onecall?units=imperial&exclude=minutely,alerts&lat=" + lat + "&lon=" + lon
    );
    const payload = shapeOneCall(raw, city);
    const now = new Date().toISOString();

    if (!stored) {
        stored = new Record(app.findCollectionByNameOrId("user_weather"));
        stored.set("user", user.id);
    }
    stored.set("data", payload);
    stored.set("city", city);
    stored.set("latitude", lat);
    stored.set("longitude", lon);
    stored.set("fetched_at", now);
    if (options && options.seen) stored.set("last_seen_at", now);
    if (geocoded) {
        stored.set("geocoded_lat", lat);
        stored.set("geocoded_lon", lon);
    }
    app.save(stored);

    if (payload.current) {
        user.set("weather_condition", payload.current.weather[0].main);
        user.set("weather_icon", payload.current.weather[0].icon);
        user.set("weather_temp", payload.current.main.temp);
    }
    user.set("weather_updated_at", now);
    user.set("city_name", city);
    app.save(user);

    payload.fetchedAt = now;
    return payload;
}

function storedPayload(record) {
    if (!record) return null;
    let data = null;
    try {
        data = JSON.parse(record.getString("data") || "null");
    } catch (_) {}
    if (!data) return null;
    data.fetchedAt = record.getString("fetched_at");
    data.cityName = data.cityName || record.getString("city");
    return data;
}

function isStale(record) {
    if (!record) return true;
    const at = parseDate(record.getString("fetched_at"));
    return !at || Date.now() - at.getTime() > weatherStaleMs();
}

// ---------------------------------------------------------------------------
// Push notifications
// ---------------------------------------------------------------------------

/** Send Expo push messages in one request (Expo accepts up to 100 per call). */
function sendPushes(app, messages) {
    if (!messages || messages.length === 0) return;
    const pushUrl = $os.getenv("EXPO_PUSH_API_URL") || "https://exp.host/--/api/v2/push/send";
    for (let i = 0; i < messages.length; i += 100) {
        const batch = messages.slice(i, i + 100);
        try {
            const res = $http.send({
                url: pushUrl,
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify(batch),
                timeout: 10,
            });
            app.logger().info("[fwf] push batch sent", "count", batch.length, "status", res.statusCode);
        } catch (err) {
            app.logger().warn("[fwf] push batch failed", "count", batch.length, "error", String(err));
        }
    }
}

function plural(n, one, many) {
    return n === 1 ? one : many;
}

/**
 * Tell people when plants are ready to harvest: the garden owner, and the
 * friend who planted it if that's someone else. One notification per person
 * per run (grouped), and each plant is only announced once (ready_notified).
 */
function notifyReadyPlants(app) {
    const ready = app.findRecordsByFilter(
        "planted_plants",
        "is_mature = true && ready_notified = false && harvested_at = ''",
        "",
        500,
        0
    );
    if (ready.length === 0) return 0;

    const users = {};
    const plants = {};
    const getUser = (id) => {
        if (!id) return null;
        if (users[id] === undefined) {
            try {
                users[id] = app.findRecordById("users", id);
            } catch (_) {
                users[id] = null;
            }
        }
        return users[id];
    };
    const plantName = (id) => {
        if (plants[id] === undefined) {
            try {
                plants[id] = app.findRecordById("plants", id).getString("name") || "plant";
            } catch (_) {
                plants[id] = "plant";
            }
        }
        return plants[id];
    };

    // recipient id -> { own: [names], forFriends: { ownerId: [names] } }
    const byRecipient = {};
    const bucket = (id) => (byRecipient[id] = byRecipient[id] || { own: [], forFriends: {} });

    for (const pp of ready) {
        const ownerId = pp.getString("garden_owner");
        const planterId = pp.getString("planter");
        const name = plantName(pp.getString("plant"));
        bucket(ownerId).own.push(name);
        if (planterId && planterId !== ownerId) {
            const b = bucket(planterId);
            (b.forFriends[ownerId] = b.forFriends[ownerId] || []).push(name);
        }
    }

    const messages = [];
    for (const recipientId of Object.keys(byRecipient)) {
        const user = getUser(recipientId);
        const token = user ? user.getString("push_token") : "";
        if (!token) continue;
        const b = byRecipient[recipientId];
        const friendIds = Object.keys(b.forFriends);
        const friendCount = friendIds.reduce((n, id) => n + b.forFriends[id].length, 0);

        let title;
        let body;
        if (b.own.length > 0 && friendCount === 0) {
            title = "🌼 Ready to harvest";
            body =
                b.own.length === 1
                    ? "Your " + b.own[0] + " is ready to harvest."
                    : b.own.length + " plants in your garden are ready to harvest.";
        } else if (b.own.length === 0 && friendIds.length === 1) {
            const friend = getUser(friendIds[0]);
            const friendName = (friend && friend.getString("full_name")) || "your friend";
            const names = b.forFriends[friendIds[0]];
            title = "🌼 Ready to harvest";
            body =
                names.length === 1
                    ? "The " + names[0] + " you planted for " + friendName + " is ready."
                    : names.length + " plants you planted for " + friendName + " are ready.";
        } else {
            const total = b.own.length + friendCount;
            title = "🌼 " + total + " " + plural(total, "plant is", "plants are") + " ready";
            body =
                (b.own.length > 0 ? b.own.length + " in your garden" : "") +
                (b.own.length > 0 && friendCount > 0 ? " and " : "") +
                (friendCount > 0 ? friendCount + " you planted for friends" : "") +
                ".";
        }

        messages.push({
            to: token,
            title: title,
            body: body,
            sound: "default",
            priority: "high",
            data: { type: "plants_ready" },
        });
    }

    sendPushes(app, messages);

    for (const pp of ready) {
        pp.set("ready_notified", true);
        app.save(pp);
    }
    return ready.length;
}

module.exports = {
    weatherBonus: weatherBonus,
    parseDate: parseDate,
    accumulateGrowth: accumulateGrowth,
    accumulateGarden: accumulateGarden,
    levelFromXP: levelFromXP,
    potsForLevel: potsForLevel,
    harvestXP: harvestXP,
    unlockLevel: unlockLevel,
    xpToNextLevel: xpToNextLevel,
    awardXP: awardXP,
    logActivity: logActivity,
    canTendGarden: canTendGarden,
    refreshUserWeather: refreshUserWeather,
    findUserWeather: findUserWeather,
    storedPayload: storedPayload,
    isStale: isStale,
    weatherStaleMs: weatherStaleMs,
    notifyReadyPlants: notifyReadyPlants,
    sendPushes: sendPushes,
};
