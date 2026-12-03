/// <reference path="../pb_data/types.d.ts" />

// 1. Older collections were created without created/updated fields, so queries
//    that sort or filter on them (XP history, the once-a-day XP check) fail.
//    Add them where missing; existing rows keep an empty value.
// 2. Game state is written only by the server routes (pb_hooks), so the app
//    can't create plants or XP directly and skip the rules.
// 3. Users can edit their own profile, but not their XP, level or weather,
//    which only the server sets.
migrate(
    (app) => {
        const find = (name) => {
            try {
                return app.findCollectionByNameOrId(name);
            } catch (_) {
                return null;
            }
        };

        for (const name of ["users", "plants", "planted_plants", "user_contacts", "xp_transactions", "user_achievements"]) {
            const c = find(name);
            if (!c) continue;
            let changed = false;
            if (!c.fields.getByName("created")) {
                c.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
                changed = true;
            }
            if (!c.fields.getByName("updated")) {
                c.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
                changed = true;
            }
            if (changed) app.save(c);
        }

        const planted = find("planted_plants");
        if (planted) {
            planted.createRule = null;
            planted.updateRule = null;
            planted.deleteRule = null;
            app.save(planted);
        }

        const xp = find("xp_transactions");
        if (xp) {
            xp.createRule = null;
            xp.updateRule = null;
            xp.deleteRule = null;
            app.save(xp);
        }

        const activities = find("garden_activities");
        if (activities) {
            activities.createRule = null;
            app.save(activities);
        }

        const users = find("users");
        if (users) {
            const locked = [
                "total_xp",
                "current_level",
                "xp_to_next_level",
                "points",
                "weather_condition",
                "weather_temp",
                "weather_updated_at",
                "city_name",
            ].filter((f) => users.fields.getByName(f));
            users.updateRule = ["id = @request.auth.id"]
                .concat(locked.map((f) => "@request.body." + f + ":isset = false"))
                .join(" && ");
            app.save(users);
        }
    },
    (app) => {
        // Rules only; the added date fields are harmless to keep.
        const set = (name, fn) => {
            try {
                const c = app.findCollectionByNameOrId(name);
                fn(c);
                app.save(c);
            } catch (_) {}
        };
        const authed = '@request.auth.id != ""';
        set("planted_plants", (c) => {
            c.createRule = authed;
            c.updateRule = authed;
            c.deleteRule = "garden_owner = @request.auth.id";
        });
        set("xp_transactions", (c) => {
            c.createRule = authed;
        });
        set("garden_activities", (c) => {
            c.createRule = authed;
        });
        set("users", (c) => {
            c.updateRule = "id = @request.auth.id";
        });
    }
);
