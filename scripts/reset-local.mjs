// Deletes the built-in development database. It is rebuilt from supabase/ on the next start.
import { rmSync } from "node:fs";
rmSync(new URL("../.data/db", import.meta.url), { recursive: true, force: true });
console.log("Local database deleted. It is rebuilt the next time the app starts.");
