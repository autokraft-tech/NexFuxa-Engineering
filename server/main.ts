import { mkdirSync } from "node:fs";
import { build } from "./app.ts";
mkdirSync("data", { recursive: true });
const app = await build("data/engineering.db", true);
await app.listen({ port: 4190, host: process.env.CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1" });
for (const event of ["SIGINT", "SIGTERM"]) process.once(event, () => void app.close());
