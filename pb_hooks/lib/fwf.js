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
// Activity log
// ---------------------------------------------------------------------------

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
// OpenWeather (server-side refresh so gardens grow with real weather even
// when their owner hasn't opened the app)
// ---------------------------------------------------------------------------

function fetchCurrentWeather(lat, lon) {
    const key = $os.getenv("OPENWEATHER_API_KEY");
    if (!key) return null;
    let res;
    try {
        res = $http.send({
            url:
                "https://api.openweathermap.org/data/2.5/weather?units=imperial&lat=" +
                lat +
                "&lon=" +
                lon +
                "&appid=" +
                key,
            method: "GET",
            timeout: 10,
        });
    } catch (err) {
        // Don't let the request URL (which carries the API key) reach the logs.
        throw new Error("OpenWeather request failed: " + String(err).split(key).join("***"));
    }
    if (res.statusCode !== 200 || !res.json || !res.json.weather) return null;
    return {
        condition: res.json.weather[0] ? res.json.weather[0].main : "",
        icon: res.json.weather[0] ? res.json.weather[0].icon : "",
        temp: res.json.main ? res.json.main.temp : 0,
    };
}

module.exports = {
    weatherBonus: weatherBonus,
    parseDate: parseDate,
    accumulateGrowth: accumulateGrowth,
    accumulateGarden: accumulateGarden,
    levelFromXP: levelFromXP,
    xpToNextLevel: xpToNextLevel,
    awardXP: awardXP,
    logActivity: logActivity,
    fetchCurrentWeather: fetchCurrentWeather,
};
