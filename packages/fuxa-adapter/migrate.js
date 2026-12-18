import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { legacyRow, key } from "../engineering-core/index.ts";
const [input, output] = process.argv.slice(2);
const db = new DatabaseSync(input, { readOnly: true });
const read = (name) =>
  JSON.parse(db.prepare("SELECT value FROM general WHERE name=?").get(name)?.value ?? "[]");
const models = read("plcTagGeneratorModels");
const valve = JSON.parse(readFileSync(new URL("../../valve.v1.json", import.meta.url)));
if (!models.some((m) => key(m) === key(valve))) models.push(valve);
const instances = [
  ...read("plcTagGeneratorConfigurations"),
  ...read("plcDeviceModelInstances").map(legacyRow),
];
db.close();
writeFileSync(output, JSON.stringify({ models, instances }, null, 2), { flag: "wx" });
