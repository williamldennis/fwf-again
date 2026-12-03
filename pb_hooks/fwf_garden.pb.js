/// <reference path="../pb_data/types.d.ts" />

// Server-side game logic for Fair Weather Friends.
//
// Why this lives on the server:
//   - Growth: each garden grows at the speed its OWNER's weather allows. We keep
//     a running total (planted_plants.growth_hours) and credit time at the
//     weather that was actually in effect, so a plant doesn't jump backwards or
//     forwards when the weather changes, and gardens keep growing while their
//     owner's phone is closed.
//   - Planting, harvesting, XP and contacts run in one transaction each, so
//     two taps (or two friends) can't double-plant a pot, double-harvest a
//     plant, or overwrite each other's XP.

// ---------------------------------------------------------------------------
// Weather changes: credit growth at the OLD weather up to the moment it changed
// ---------------------------------------------------------------------------
onRecordUpdate((e) => {
    const original = e.record.original();
    const oldCondition = original ? original.getString("weather_condition") : "";
    const newCondition = e.record.getString("weather_condition");

    e.next();

    if (oldCondition === newCondition) return;
    try {
        const fwf = require(`${__hooks}/lib/fwf.js`);
        fwf.accumulateGarden(e.app, e.record.id, oldCondition, new Date());
    } catch (err) {
        e.app.logger().error("[fwf] growth on weather change failed", "user", e.record.id, "error", String(err));
    }
}, "users");

// A phone's push token belongs to whoever signed in last on it. Without this,
// signing out offline and into another account leaves both accounts on the same
// token, so one person gets the other's garden notifications.
onRecordUpdate((e) => {
    const original = e.record.original();
    const oldToken = original ? original.getString("push_token") : "";
    const token = e.record.getString("push_token");

    e.next();

    if (!token || token === oldToken) return;
    try {
        const others = e.app.findRecordsByFilter(
            "users",
            "push_token = {:token} && id != {:id}",
            "",
            0,
            0,
            { token: token, id: e.record.id }
        );
        for (const other of others) {
            other.set("push_token", "");
            e.app.save(other);
        }
    } catch (err) {
        e.app.logger().error("[fwf] clearing duplicate push token failed", "user", e.record.id, "error", String(err));
    }
}, "users");

// New plants start their growth clock at planting time.
onRecordCreate((e) => {
    if (!e.record.getString("growth_updated_at")) {
        e.record.set("growth_hours", 0);
        e.record.set("growth_updated_at", new Date().toISOString());
    }
    e.next();
}, "planted_plants");

// ---------------------------------------------------------------------------
// Every 15 minutes:
//   1. Refresh weather + forecast older than 30 minutes for everyone with a
//      location (gardens with growing plants first). The app never calls
//      OpenWeather itself; it reads what's stored here. Needs OPENWEATHER_API_KEY.
//   2. Credit growth for every growing plant and mark ready ones mature.
// ---------------------------------------------------------------------------
cronAdd("fwf_weather_and_growth", "*/15 * * * *", () => {
    const fwf = require(`${__hooks}/lib/fwf.js`);
    // Cost dials (each refresh = one paid One Call request):
    //   WEATHER_STALE_MINUTES  refresh weather older than this (default 30)
    //   WEATHER_ACTIVE_DAYS    only refresh people whose app reported in within
    //                          this many days, plus anyone with growing plants
    //                          (default 0 = everyone with a location)
    //   WEATHER_MAX_PER_RUN    hard cap per 15-minute run (default 1000)
    const MAX_WEATHER_REFRESHES = Math.max(0, Number($os.getenv("WEATHER_MAX_PER_RUN")) || 1000);
    const activeDays = Math.max(0, Number($os.getenv("WEATHER_ACTIVE_DAYS")) || 0);
    const staleBefore = new Date(Date.now() - fwf.weatherStaleMs()).toISOString().replace("T", " ");
    const activeSince = new Date(Date.now() - activeDays * 86400000).toISOString().replace("T", " ");

    // 1. Weather
    if ($os.getenv("OPENWEATHER_API_KEY")) {
        try {
            const stale = arrayOf(new DynamicModel({ id: "" }));
            $app
                .db()
                .newQuery(
                    `SELECT u.id FROM users u
                       LEFT JOIN user_weather w ON w.user = u.id
                      WHERE (u.latitude != 0 OR u.longitude != 0)
                        AND (w.id IS NULL OR w.fetched_at IS NULL OR w.fetched_at = '' OR w.fetched_at < {:staleBefore})
                        AND ({:activeDays} = 0
                             OR w.last_seen_at >= {:activeSince}
                             OR EXISTS (SELECT 1 FROM planted_plants p2
                                         WHERE p2.garden_owner = u.id AND (p2.harvested_at IS NULL OR p2.harvested_at = '')))
                      ORDER BY EXISTS (
                                 SELECT 1 FROM planted_plants p
                                  WHERE p.garden_owner = u.id AND (p.harvested_at IS NULL OR p.harvested_at = '')
                               ) DESC,
                               w.fetched_at ASC
                      LIMIT ${MAX_WEATHER_REFRESHES}`
                )
                .bind({ staleBefore: staleBefore, activeDays: activeDays, activeSince: activeSince })
                .all(stale);

            for (const row of stale) {
                try {
                    fwf.refreshUserWeather($app, $app.findRecordById("users", row.id));
                } catch (err) {
                    $app.logger().warn("[fwf] cron: weather refresh failed", "user", row.id, "error", String(err));
                }
            }
        } catch (err) {
            $app.logger().error("[fwf] cron: weather step failed", "error", String(err));
        }
    }

    // 2. Growth
    let ownerIds = [];
    try {
        const rows = arrayOf(new DynamicModel({ owner: "" }));
        $app
            .db()
            .newQuery(
                "SELECT DISTINCT garden_owner AS owner FROM planted_plants WHERE harvested_at IS NULL OR harvested_at = ''"
            )
            .all(rows);
        ownerIds = rows.map((r) => r.owner).filter((id) => !!id);
    } catch (err) {
        $app.logger().error("[fwf] cron: listing gardens failed", "error", String(err));
        return;
    }

    for (const ownerId of ownerIds) {
        try {
            const owner = $app.findRecordById("users", ownerId);
            fwf.accumulateGarden($app, ownerId, owner.getString("weather_condition"), new Date());
        } catch (err) {
            $app.logger().error("[fwf] cron: growth failed", "user", ownerId, "error", String(err));
        }
    }

    // 3. "Ready to harvest" pushes for plants that just matured
    try {
        fwf.notifyReadyPlants($app);
    } catch (err) {
        $app.logger().error("[fwf] cron: ready notifications failed", "error", String(err));
    }
});

// ---------------------------------------------------------------------------
// POST /api/fwf/plant  { gardenOwnerId, slot, plantId }
// Planting is free. The plant must be unlocked at the planter's level, and the
// pot must exist in the owner's garden (3, 4 at level 5, 5 at level 10) and be
// empty. Checks, planting and the activity log run in one transaction.
// ---------------------------------------------------------------------------
routerAdd(
    "POST",
    "/api/fwf/plant",
    (e) => {
        const fwf = require(`${__hooks}/lib/fwf.js`);
        const body = e.requestInfo().body || {};
        const gardenOwnerId = String(body.gardenOwnerId || "");
        const slot = Number(body.slot);
        const plantId = String(body.plantId || "");
        const userId = e.auth.id;

        if (!gardenOwnerId || !plantId || !isFinite(slot) || slot < 0 || Math.floor(slot) !== slot) {
            throw new BadRequestError("gardenOwnerId, slot and plantId are required.");
        }
        if (!fwf.canTendGarden(e.app, userId, gardenOwnerId)) {
            throw new ForbiddenError("You can only plant in your own or a friend's garden.");
        }

        let result = null;
        e.app.runInTransaction((txApp) => {
            const user = txApp.findRecordById("users", userId);
            const plant = txApp.findRecordById("plants", plantId);
            const owner = gardenOwnerId === userId ? user : txApp.findRecordById("users", gardenOwnerId);

            const level = user.getInt("current_level") || 1;
            const needed = fwf.unlockLevel(plant);
            if (level < needed) {
                throw new BadRequestError(plant.getString("name") + " unlocks at level " + needed + ".", {
                    code: "plant_locked",
                });
            }

            if (slot >= fwf.potsForLevel(owner.getInt("current_level"))) {
                throw new BadRequestError("This pot isn't unlocked yet.", { code: "pot_locked" });
            }

            const occupied = txApp.findRecordsByFilter(
                "planted_plants",
                "garden_owner = {:owner} && slot = {:slot} && harvested_at = ''",
                "",
                1,
                0,
                { owner: gardenOwnerId, slot: slot }
            );
            if (occupied.length > 0) {
                throw new BadRequestError("This pot is already occupied.", { code: "slot_occupied" });
            }

            const now = new Date().toISOString();
            const planted = new Record(txApp.findCollectionByNameOrId("planted_plants"));
            planted.set("garden_owner", gardenOwnerId);
            planted.set("planter", userId);
            planted.set("plant", plantId);
            planted.set("planted_at", now);
            planted.set("current_stage", 2);
            planted.set("is_mature", false);
            planted.set("slot", slot);
            planted.set("growth_hours", 0);
            planted.set("growth_updated_at", now);
            txApp.save(planted);

            fwf.logActivity(txApp, {
                gardenOwner: gardenOwnerId,
                actor: userId,
                type: "planted",
                plant: plantId,
                plantedPlant: planted.id,
                plantName: plant.getString("name"),
                actorName: user.getString("full_name") || "Unknown",
            });

            result = { plantedPlant: planted };
        });

        return e.json(200, result);
    },
    $apis.requireAuth()
);

// ---------------------------------------------------------------------------
// POST /api/fwf/harvest  { plantedPlantId }
// Only one person can harvest a plant; the XP award and the activity are atomic.
// ---------------------------------------------------------------------------
routerAdd(
    "POST",
    "/api/fwf/harvest",
    (e) => {
        const fwf = require(`${__hooks}/lib/fwf.js`);
        const body = e.requestInfo().body || {};
        const plantedPlantId = String(body.plantedPlantId || "");
        const userId = e.auth.id;
        if (!plantedPlantId) throw new BadRequestError("plantedPlantId is required.");

        let result = null;
        e.app.runInTransaction((txApp) => {
            let planted;
            try {
                planted = txApp.findRecordById("planted_plants", plantedPlantId);
            } catch (_) {
                throw new NotFoundError("This plant no longer exists.");
            }
            if (planted.getString("harvested_at")) {
                throw new BadRequestError("This plant has already been harvested.", { code: "already_harvested" });
            }

            if (!fwf.canTendGarden(txApp, userId, planted.getString("garden_owner"))) {
                throw new ForbiddenError("You can only harvest in your own or a friend's garden.");
            }

            const plant = txApp.findRecordById("plants", planted.getString("plant"));
            const owner = txApp.findRecordById("users", planted.getString("garden_owner"));
            const growth = fwf.accumulateGrowth(planted, plant, owner.getString("weather_condition"), new Date());
            // Small tolerance: the phone may be a few minutes ahead of the last weather sync.
            if (!growth.isMature && growth.growthHours < growth.growthTime * 0.97) {
                throw new BadRequestError("This plant isn't ready to harvest yet.", { code: "not_ready" });
            }

            planted.set("harvested_at", new Date().toISOString());
            planted.set("harvester_id", userId);
            planted.set("is_mature", true);
            txApp.save(planted);

            // Harvesting pays XP (one number to follow), in the same transaction.
            const harvester = txApp.findRecordById("users", userId);
            const amount = fwf.harvestXP(plant);
            const xp = fwf.awardXP(txApp, userId, amount, "harvest_plant", "Harvested " + plant.getString("name"), {
                plant_id: plant.id,
                plant_name: plant.getString("name"),
                garden_owner_id: planted.getString("garden_owner"),
                weather_condition: owner.getString("weather_condition"),
            });

            fwf.logActivity(txApp, {
                gardenOwner: planted.getString("garden_owner"),
                actor: userId,
                type: "harvested",
                plant: plant.id,
                plantedPlant: planted.id,
                plantName: plant.getString("name"),
                actorName: harvester.getString("full_name") || "Unknown",
            });

            result = { harvestXP: amount, xp: xp, plantName: plant.getString("name") };
        });

        return e.json(200, result);
    },
    $apis.requireAuth()
);

// ---------------------------------------------------------------------------
// POST /api/fwf/xp  { amount, actionType, description, context, localDate? }
// Atomic XP award. daily_use is limited to once per local calendar day.
// ---------------------------------------------------------------------------
routerAdd(
    "POST",
    "/api/fwf/xp",
    (e) => {
        const fwf = require(`${__hooks}/lib/fwf.js`);
        const body = e.requestInfo().body || {};
        const amount = Math.floor(Number(body.amount));
        const actionType = String(body.actionType || "");
        const description = String(body.description || "");
        const context = body.context && typeof body.context === "object" ? body.context : {};
        const userId = e.auth.id;

        if (!actionType || !description || !(amount > 0) || amount > 1000) {
            throw new BadRequestError("Invalid XP award.");
        }

        let result = null;
        e.app.runInTransaction((txApp) => {
            if (actionType === "daily_use") {
                const localDate = String(body.localDate || context.date || "");
                const since = new Date(Date.now() - 48 * 3600000).toISOString().replace("T", " ");
                const recent = txApp.findRecordsByFilter(
                    "xp_transactions",
                    "user = {:user} && action_type = 'daily_use' && created >= {:since}",
                    "-created",
                    20,
                    0,
                    { user: userId, since: since }
                );
                const already = recent.some((r) => {
                    let ctx = {};
                    try {
                        ctx = JSON.parse(r.getString("context_data") || "{}");
                    } catch (_) {}
                    return ctx && ctx.date === localDate;
                });
                if (already) {
                    result = { success: false, error: "Daily XP already awarded today" };
                    return;
                }
                context.date = localDate;
            }
            result = fwf.awardXP(txApp, userId, amount, actionType, description, context);
        });

        return e.json(200, result);
    },
    $apis.requireAuth()
);

// ---------------------------------------------------------------------------
// GET /api/fwf/friends
// Matches the caller's saved contacts to users in one query.
// ---------------------------------------------------------------------------
routerAdd(
    "GET",
    "/api/fwf/friends",
    (e) => {
        const userId = e.auth.id;
        const rows = arrayOf(
            new DynamicModel({
                id: "",
                phone_number: "",
                full_name: "",
                contact_name: "",
                city_name: "",
                weather_temp: -0,
                weather_condition: "",
                weather_icon: "",
                weather_updated_at: "",
                latitude: -0,
                longitude: -0,
                current_level: -0,
                total_xp: -0,
                selfie_sunny: "",
                selfie_cloudy: "",
                selfie_rainy: "",
                selfie_snowy: "",
                selfie_thunderstorm: "",
            })
        );

        e.app
            .db()
            .newQuery(
                `SELECT u.id, u.phone_number, u.full_name, MIN(c.contact_name) AS contact_name,
                        COALESCE(u.city_name, '') AS city_name,
                        u.weather_temp, u.weather_condition, u.weather_icon,
                        COALESCE(u.weather_updated_at, '') AS weather_updated_at,
                        u.latitude, u.longitude, u.current_level, u.total_xp,
                        u.selfie_sunny, u.selfie_cloudy, u.selfie_rainy, u.selfie_snowy, u.selfie_thunderstorm
                   FROM user_contacts c
                   JOIN users u ON u.phone_number = c.contact_phone
                  WHERE c.user = {:user} AND u.id != {:user} AND u.phone_number != ''
                  GROUP BY u.id`
            )
            .bind({ user: userId })
            .all(rows);

        const collectionId = e.app.findCollectionByNameOrId("users").id;
        return e.json(200, { collectionId: collectionId, friends: rows });
    },
    $apis.requireAuth()
);

// ---------------------------------------------------------------------------
// POST /api/fwf/contacts  { contacts: [{ phone, name }] }
// Replaces the caller's saved contacts in one transaction.
// ---------------------------------------------------------------------------
routerAdd(
    "POST",
    "/api/fwf/contacts",
    (e) => {
        const body = e.requestInfo().body || {};
        const input = Array.isArray(body.contacts) ? body.contacts.slice(0, 10000) : [];
        const deviceCount = Number(body.deviceCount) || input.length;
        const userId = e.auth.id;

        // De-duplicate by phone number.
        const byPhone = {};
        for (const c of input) {
            const phone = c && typeof c.phone === "string" ? c.phone.trim() : "";
            if (phone && !byPhone[phone]) byPhone[phone] = String((c && c.name) || "").slice(0, 200);
        }

        e.app.runInTransaction((txApp) => {
            txApp
                .db()
                .newQuery("DELETE FROM user_contacts WHERE user = {:user}")
                .bind({ user: userId })
                .execute();

            const collection = txApp.findCollectionByNameOrId("user_contacts");
            for (const phone of Object.keys(byPhone)) {
                const rec = new Record(collection);
                rec.set("user", userId);
                rec.set("contact_phone", phone);
                rec.set("contact_name", byPhone[phone]);
                txApp.save(rec);
            }

            const user = txApp.findRecordById("users", userId);
            user.set("contacts_count", deviceCount);
            txApp.save(user);
        });

        return e.json(200, { saved: Object.keys(byPhone).length });
    },
    $apis.requireAuth()
);

// ---------------------------------------------------------------------------
// POST /api/fwf/location  { latitude, longitude }
// The app reports where it is; we refresh weather if it's stale or the user
// moved, and return their weather + forecast. This is the app's only weather call.
// ---------------------------------------------------------------------------
routerAdd(
    "POST",
    "/api/fwf/location",
    (e) => {
        const fwf = require(`${__hooks}/lib/fwf.js`);
        const body = e.requestInfo().body || {};
        const lat = Number(body.latitude);
        const lon = Number(body.longitude);
        if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
            throw new BadRequestError("latitude and longitude are required.");
        }

        const user = e.app.findRecordById("users", e.auth.id);
        const MOVE_DEG = 0.01; // ~1km
        const moved =
            Math.abs(user.getFloat("latitude") - lat) > MOVE_DEG ||
            Math.abs(user.getFloat("longitude") - lon) > MOVE_DEG;
        if (moved) {
            user.set("latitude", lat);
            user.set("longitude", lon);
            e.app.save(user);
        }

        let stored = fwf.findUserWeather(e.app, user.id);
        if (stored) {
            stored.set("last_seen_at", new Date().toISOString());
            e.app.save(stored);
        }
        if (moved || fwf.isStale(stored)) {
            try {
                const fresh = fwf.refreshUserWeather(e.app, user, { seen: true });
                if (fresh) return e.json(200, { weather: fresh });
            } catch (err) {
                e.app.logger().warn("[fwf] location: weather refresh failed", "user", user.id, "error", String(err));
                // fall back to whatever we have stored
            }
        }

        return e.json(200, { weather: fwf.storedPayload(stored) });
    },
    $apis.requireAuth()
);

// ---------------------------------------------------------------------------
// GET /api/fwf/weather?users=id1,id2
// Stored weather + forecast for the caller and their friends (no API calls).
// ---------------------------------------------------------------------------
routerAdd(
    "GET",
    "/api/fwf/weather",
    (e) => {
        const fwf = require(`${__hooks}/lib/fwf.js`);
        const me = e.auth.id;
        const requested = String(e.request.url.query().get("users") || "")
            .split(",")
            .map((s) => s.trim())
            .filter((s) => !!s)
            .slice(0, 50);

        // Only the caller and people in their contacts who are on the app.
        const allowedRows = arrayOf(new DynamicModel({ id: "" }));
        e.app
            .db()
            .newQuery(
                `SELECT DISTINCT u.id FROM user_contacts c
                   JOIN users u ON u.phone_number = c.contact_phone
                  WHERE c.user = {:me} AND u.phone_number != ''`
            )
            .bind({ me: me })
            .all(allowedRows);
        const allowed = { [me]: true };
        for (const r of allowedRows) allowed[r.id] = true;

        const result = {};
        for (const id of requested) {
            if (!allowed[id]) continue;
            const payload = fwf.storedPayload(fwf.findUserWeather(e.app, id));
            if (payload) result[id] = payload;
        }
        return e.json(200, { weather: result });
    },
    $apis.requireAuth()
);
