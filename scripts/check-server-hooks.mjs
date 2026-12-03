// Syntax-check the PocketBase hooks and migrations (plain JS run by PocketBase's
// JS VM, so neither tsc nor Jest compiles them).
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const dirs = ["pb_hooks", "pb_hooks/lib", "pb_migrations"];
let failed = 0;
for (const dir of dirs) {
    for (const file of readdirSync(dir)) {
        if (!file.endsWith(".js")) continue;
        const full = path.join(dir, file);
        try {
            execFileSync(process.execPath, ["--check", full], { stdio: "pipe" });
        } catch (err) {
            failed++;
            console.error(`✗ ${full}\n${err.stderr?.toString() || err.message}`);
        }
    }
}
if (failed) process.exit(1);
console.log("Server hooks and migrations: syntax OK");
