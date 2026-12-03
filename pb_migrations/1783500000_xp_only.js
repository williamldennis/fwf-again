/// <reference path="../pb_data/types.d.ts" />

// XP only: points stop being a currency.
// 1. plants.unlock_level: the level a player needs to plant it (planting is free).
// 2. Every player's unspent points become XP 1:1 (logged as an xp_transactions
//    row), levels are recomputed, and points go to 0. Nobody loses progress.
migrate(
    (app) => {
        let plants;
        try {
            plants = app.findCollectionByNameOrId("plants");
        } catch (_) {
            return; // fresh database without the app schema (local dev)
        }

        if (!plants.fields.getByName("unlock_level")) {
            plants.fields.add(new Field({ name: "unlock_level", type: "number", min: 1 }));
            app.save(plants);
        }

        const UNLOCKS = {
            "sunflower": 1,
            "mushroom": 2,
            "cactus": 3,
            "water lily": 5,
            "fern": 7,
            "pine tree": 10,
        };
        for (const plant of app.findAllRecords("plants")) {
            const level = UNLOCKS[String(plant.getString("name")).toLowerCase()] || 1;
            if (plant.getInt("unlock_level") !== level) {
                plant.set("unlock_level", level);
                app.save(plant);
            }
        }

        // Same table as pb_hooks/lib/fwf.js and src/services/xpService.ts.
        const T = [
            0, 100, 250, 450, 700, 1000, 1350, 1750, 2200, 2700, 3300, 4000, 4800, 5700,
            6700, 7800, 9000, 10300, 11700, 13200, 14800, 16500, 18300, 20200, 22200,
            24300, 26500, 28800, 31200, 33700, 36300, 39000, 41800, 44700, 47700, 50800,
            54000, 57300, 60700, 64200, 67800, 71500, 75300, 79200, 83200, 87300, 91500,
            95800, 100200, 104700,
        ];
        const levelFromXP = (xp) => {
            for (let i = T.length - 1; i >= 0; i--) if (xp >= T[i]) return Math.min(i + 1, 50);
            return 1;
        };

        let txCollection = null;
        try {
            txCollection = app.findCollectionByNameOrId("xp_transactions");
        } catch (_) {}

        const holders = app.findRecordsByFilter("users", "points > 0", "", 0, 0);
        for (const user of holders) {
            const points = user.getInt("points");
            const total = user.getInt("total_xp") + points;
            const level = levelFromXP(total);

            if (txCollection) {
                const tx = new Record(txCollection);
                tx.set("user", user.id);
                tx.set("amount", points);
                tx.set("action_type", "points_converted");
                tx.set("description", "Points converted to XP");
                tx.set("context_data", { points: points });
                app.save(tx);
            }

            user.set("total_xp", total);
            user.set("current_level", level);
            user.set("xp_to_next_level", level >= 50 ? 0 : T[level] - T[level - 1]);
            user.set("points", 0);
            app.save(user);
        }
    },
    (app) => {
        // Points can't be split back out of XP; only the field is removed.
        const plants = app.findCollectionByNameOrId("plants");
        plants.fields.removeByName("unlock_level");
        app.save(plants);
    }
);
