/// <reference path="../pb_data/types.d.ts" />

// 1. planted_plants.growth_hours / growth_updated_at: running growth total so a
//    garden grows at the speed of its owner's actual weather over time (see
//    pb_hooks/fwf_garden.pb.js). Existing plants are backfilled with the value
//    the app shows today, so nothing visibly jumps after deploy.
// 2. users.city_name: lets the friends list show cities without a lookup per friend.
// 3. Indexes for the queries the app runs on every launch.
// Every step is guarded so it is safe to re-run.
migrate(
    (app) => {
        // --- fields -----------------------------------------------------------
        let planted;
        try {
            planted = app.findCollectionByNameOrId("planted_plants");
        } catch (_) {
            // Fresh database without the app schema yet (local dev): nothing to do.
            // scripts/setup-local-pocketbase.mjs creates these fields from pb_schema.json.
            return;
        }
        let plantedChanged = false;
        if (!planted.fields.getByName("growth_hours")) {
            planted.fields.add(new Field({ name: "growth_hours", type: "number" }));
            plantedChanged = true;
        }
        if (!planted.fields.getByName("growth_updated_at")) {
            planted.fields.add(new Field({ name: "growth_updated_at", type: "date" }));
            plantedChanged = true;
        }

        const users = app.findCollectionByNameOrId("users");
        let usersChanged = false;
        if (!users.fields.getByName("city_name")) {
            users.fields.add(new Field({ name: "city_name", type: "text" }));
            usersChanged = true;
        }

        // --- indexes ----------------------------------------------------------
        const addIndex = (collection, name, sql) => {
            if (!collection.indexes.find((i) => i.includes(name))) {
                collection.indexes.push(sql);
                return true;
            }
            return false;
        };

        if (addIndex(planted, "idx_planted_owner_harvested",
            "CREATE INDEX `idx_planted_owner_harvested` ON `planted_plants` (`garden_owner`, `harvested_at`)")) plantedChanged = true;
        if (plantedChanged) app.save(planted);
        if (usersChanged) app.save(users);

        const indexSpecs = [
            ["user_contacts", "idx_user_contacts_user", "CREATE INDEX `idx_user_contacts_user` ON `user_contacts` (`user`)"],
            ["user_contacts", "idx_user_contacts_phone", "CREATE INDEX `idx_user_contacts_phone` ON `user_contacts` (`contact_phone`)"],
            ["xp_transactions", "idx_xp_user_action", "CREATE INDEX `idx_xp_user_action` ON `xp_transactions` (`user`, `action_type`)"],
            ["garden_activities", "idx_activities_owner", "CREATE INDEX `idx_activities_owner` ON `garden_activities` (`garden_owner`)"],
            ["garden_activities", "idx_activities_actor", "CREATE INDEX `idx_activities_actor` ON `garden_activities` (`actor`)"],
            ["user_achievements", "idx_achievements_user", "CREATE INDEX `idx_achievements_user` ON `user_achievements` (`user`)"],
            ["weather_data", "idx_weather_coords_type", "CREATE INDEX `idx_weather_coords_type` ON `weather_data` (`coordinates`, `type`)"],
            ["city_coordinates", "idx_city_coords", "CREATE INDEX `idx_city_coords` ON `city_coordinates` (`coordinates`)"],
        ];
        for (const [collectionName, name, sql] of indexSpecs) {
            let collection;
            try {
                collection = app.findCollectionByNameOrId(collectionName);
            } catch (_) {
                continue;
            }
            if (addIndex(collection, name, sql)) app.save(collection);
        }

        // --- backfill growth for plants still in the ground -------------------
        const WEATHER_KEY = {
            clear: "sunny", clouds: "cloudy", rain: "rainy", drizzle: "rainy", mist: "rainy",
            fog: "rainy", haze: "rainy", snow: "rainy", thunderstorm: "rainy",
        };
        const bonusFor = (plant, condition) => {
            let bonuses = null;
            try {
                bonuses = JSON.parse(plant.getString("weather_bonus") || "null");
            } catch (_) {}
            const key = WEATHER_KEY[String(condition || "").toLowerCase()];
            const v = bonuses && key ? Number(bonuses[key]) : 1;
            return isFinite(v) && v > 0 ? v : 1;
        };

        const now = new Date();
        const growing = app.findRecordsByFilter("planted_plants", "harvested_at = ''", "", 0, 0);
        const plantCache = {};
        const ownerWeather = {};
        for (const pp of growing) {
            if (pp.getString("growth_updated_at")) continue;
            const plantId = pp.getString("plant");
            const ownerId = pp.getString("garden_owner");
            try {
                plantCache[plantId] = plantCache[plantId] || app.findRecordById("plants", plantId);
            } catch (_) {
                continue;
            }
            if (ownerWeather[ownerId] === undefined) {
                try {
                    ownerWeather[ownerId] = app.findRecordById("users", ownerId).getString("weather_condition");
                } catch (_) {
                    ownerWeather[ownerId] = "";
                }
            }
            const plantedAt = new Date(String(pp.getString("planted_at")).replace(" ", "T"));
            const elapsed = isNaN(plantedAt.getTime()) ? 0 : Math.max(0, (now.getTime() - plantedAt.getTime()) / 3600000);
            const growth = elapsed * bonusFor(plantCache[plantId], ownerWeather[ownerId]);
            pp.set("growth_hours", growth);
            pp.set("growth_updated_at", now.toISOString());
            if (growth >= (plantCache[plantId].getFloat("growth_time_hours") || 24)) {
                pp.set("is_mature", true);
            }
            app.save(pp);
        }
    },
    (app) => {
        const planted = app.findCollectionByNameOrId("planted_plants");
        planted.fields.removeByName("growth_hours");
        planted.fields.removeByName("growth_updated_at");
        planted.indexes = planted.indexes.filter((i) => !i.includes("idx_planted_owner_harvested"));
        app.save(planted);

        const users = app.findCollectionByNameOrId("users");
        users.fields.removeByName("city_name");
        app.save(users);
    }
);
