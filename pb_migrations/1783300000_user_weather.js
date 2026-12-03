/// <reference path="../pb_data/types.d.ts" />

// user_weather: each user's latest weather + forecast, fetched by the server
// (pb_hooks/fwf_garden.pb.js) so the app never calls OpenWeather itself.
// No API rules: it's only read and written through the /api/fwf routes.
migrate(
    (app) => {
        try {
            app.findCollectionByNameOrId("user_weather");
            return; // already exists
        } catch (_) {}

        let users;
        try {
            users = app.findCollectionByNameOrId("users");
        } catch (_) {
            return;
        }

        const collection = new Collection({
            type: "base",
            name: "user_weather",
            listRule: null,
            viewRule: null,
            createRule: null,
            updateRule: null,
            deleteRule: null,
            fields: [
                { name: "user", type: "relation", required: true, collectionId: users.id, cascadeDelete: true, maxSelect: 1 },
                { name: "data", type: "json", maxSize: 2000000 },
                { name: "city", type: "text" },
                { name: "latitude", type: "number" },
                { name: "longitude", type: "number" },
                { name: "geocoded_lat", type: "number" },
                { name: "geocoded_lon", type: "number" },
                { name: "fetched_at", type: "date" },
                // Last time the user's app reported its location (for the optional
                // WEATHER_ACTIVE_DAYS cost limit).
                { name: "last_seen_at", type: "date" },
                { name: "created", type: "autodate", onCreate: true, onUpdate: false },
                { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
            ],
            indexes: [
                "CREATE UNIQUE INDEX `idx_user_weather_user` ON `user_weather` (`user`)",
                "CREATE INDEX `idx_user_weather_fetched` ON `user_weather` (`fetched_at`)",
            ],
        });
        app.save(collection);
    },
    (app) => {
        try {
            app.delete(app.findCollectionByNameOrId("user_weather"));
        } catch (_) {}
    }
);
