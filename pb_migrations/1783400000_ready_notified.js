/// <reference path="../pb_data/types.d.ts" />

// planted_plants.ready_notified: whether we've sent the "ready to harvest"
// push for this plant. Plants already mature at deploy are marked as notified
// so nobody gets a burst of old notifications.
migrate(
    (app) => {
        let planted;
        try {
            planted = app.findCollectionByNameOrId("planted_plants");
        } catch (_) {
            return;
        }
        if (!planted.fields.getByName("ready_notified")) {
            planted.fields.add(new Field({ name: "ready_notified", type: "bool" }));
            app.save(planted);
        }
        app.db()
            .newQuery("UPDATE planted_plants SET ready_notified = 1 WHERE is_mature = 1")
            .execute();
    },
    (app) => {
        const planted = app.findCollectionByNameOrId("planted_plants");
        planted.fields.removeByName("ready_notified");
        app.save(planted);
    }
);
