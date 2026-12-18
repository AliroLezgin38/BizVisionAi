import { bootstrapDatabase } from "../bootstrap.js";
import { closeMongo } from "../lib/mongo.js";

await bootstrapDatabase();
console.log("[seed] hazırdır.");
await closeMongo();
