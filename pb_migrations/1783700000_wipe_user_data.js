/// <reference path="../pb_data/types.d.ts" />

// One-time fresh start (approved by Will on 2026-12-03): delete every user and
// all their game data so everyone signs up again on 1.0.21. Keeps the plant
// catalog, the geocoding cache and admin (superuser) logins. Migrations run
// once, so this never runs again. A backup from before the wipe is in the
// admin under Settings > Backups (pb_backup_acme_20261203151748.zip).
migrate(
    (app) => {
        const keep = ["plants", "city_coordinates"];
        const collections = app
            .findAllCollections()
            .filter((c) => !c.system && keep.indexOf(c.name) === -1);

        // Game data first, users last, so relations don't block deletes.
        collections.sort((a, b) => (a.name === "users") - (b.name === "users"));

        for (const c of collections) {
            const records = app.findAllRecords(c.name);
            for (const r of records) {
                try {
                    app.delete(r); // also removes the record's uploaded files
                } catch (_) {
                    // Already removed by a cascade from an earlier delete.
                }
            }
        }
    },
    () => {
        // Can't undo; restore the backup instead.
    }
);
