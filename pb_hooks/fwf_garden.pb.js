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
//     plant, or overwrite each other's points/XP.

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

// New plants start their growth clock at planting time.
onRecordCreate((e) => {
    if (!e.record.getString("growth_updated_at")) {
        e.record.set("growth_hours", 0);
        e.record.set("growth_updated_at", new Date().toISOString());
    }
    e.next();
}, "planted_plants");

// ---------------------------------------------------------------------------
// Every 15 minutes: refresh stale weather for gardens with growing plants,
// then credit growth and mark plants ready to harvest.
// ---------------------------------------------------------------------------
cronAdd("fwf_weather_and_growth", "*/15 * * * *", () => {
    const fwf = require(`${__hooks}/lib/fwf.js`);
    const now = new Date();
    const STALE_MS = 30 * 60 * 1000;
    const MAX_WEATHER_FETCHES = 60; // stays well inside OpenWeather's free tier

    let ownerIds = [];
    try {
        const rows = arrayOf(new DynamicModel({ owner: "" }));
        $app
            .db()
            .newQuery(
                "SELECT DISTINCT garden_owner AS owner FROM planted_plants WHERE harvested_at = '' OR harvested_at IS NULL"
            )
            .all(rows);
        ownerIds = rows.map((r) => r.owner).filter((id) => !!id);
    } catch (err) {
        $app.logger().error("[fwf] cron: listing gardens failed", "error", String(err));
        return;
    }

    let fetched = 0;
    for (const ownerId of ownerIds) {
        let owner;
        try {
            owner = $app.findRecordById("users", ownerId);
        } catch (_) {
            continue;
        }

        // 1. Refresh the owner's weather if it's stale. Saving the new condition
        //    fires the users hook above, which credits growth at the old weather.
        const updatedAt = fwf.parseDate(owner.getString("weather_updated_at"));
        const lat = owner.getFloat("latitude");
        const lon = owner.getFloat("longitude");
        const isStale = !updatedAt || now.getTime() - updatedAt.getTime() > STALE_MS;
        if (isStale && (lat || lon) && fetched < MAX_WEATHER_FETCHES) {
            try {
                fetched++;
                const w = fwf.fetchCurrentWeather(lat, lon);
                if (w && w.condition) {
                    owner.set("weather_condition", w.condition);
                    owner.set("weather_icon", w.icon);
                    owner.set("weather_temp", w.temp);
                    owner.set("weather_updated_at", now.toISOString());
                    $app.save(owner);
                }
            } catch (err) {
                $app.logger().warn("[fwf] cron: weather refresh failed", "user", ownerId, "error", String(err));
            }
        }

        // 2. Credit growth up to now at the (possibly new) current weather.
        try {
            fwf.accumulateGarden($app, ownerId, owner.getString("weather_condition"), new Date());
        } catch (err) {
            $app.logger().error("[fwf] cron: growth failed", "user", ownerId, "error", String(err));
        }
    }
});

// ---------------------------------------------------------------------------
// POST /api/fwf/plant  { gardenOwnerId, slot, plantId }
// Checks the pot, charges the planting cost and logs the activity atomically.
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

        if (!gardenOwnerId || !plantId || !isFinite(slot)) {
            throw new BadRequestError("gardenOwnerId, slot and plantId are required.");
        }

        let result = null;
        e.app.runInTransaction((txApp) => {
            const user = txApp.findRecordById("users", userId);
            const plant = txApp.findRecordById("plants", plantId);
            const cost = plant.getInt("planting_cost");
            const points = user.getInt("points");
            if (points < cost) {
                throw new BadRequestError("Not enough points to plant " + plant.getString("name") + ".", {
                    code: "insufficient_points",
                });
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

            user.set("points", points - cost);
            txApp.save(user);

            fwf.logActivity(txApp, {
                gardenOwner: gardenOwnerId,
                actor: userId,
                type: "planted",
                plant: plantId,
                plantedPlant: planted.id,
                plantName: plant.getString("name"),
                actorName: user.getString("full_name") || "Unknown",
            });

            result = { plantedPlant: planted, points: points - cost };
        });

        return e.json(200, result);
    },
    $apis.requireAuth()
);

// ---------------------------------------------------------------------------
// POST /api/fwf/harvest  { plantedPlantId }
// Only one person can harvest a plant; points and the activity are atomic.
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

            const harvestPoints = plant.getInt("harvest_points") || 10;
            const harvester = txApp.findRecordById("users", userId);
            const points = harvester.getInt("points") + harvestPoints;
            harvester.set("points", points);
            txApp.save(harvester);

            fwf.logActivity(txApp, {
                gardenOwner: planted.getString("garden_owner"),
                actor: userId,
                type: "harvested",
                plant: plant.id,
                plantedPlant: planted.id,
                plantName: plant.getString("name"),
                actorName: harvester.getString("full_name") || "Unknown",
            });

            result = { points: points, harvestPoints: harvestPoints, plantName: plant.getString("name") };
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
                points: -0,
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
                        u.latitude, u.longitude, u.points, u.current_level, u.total_xp,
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
