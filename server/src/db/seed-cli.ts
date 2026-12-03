import { getDb } from "./client.js";
import { migrate } from "./migrate.js";
import { seedDemo, seedKnowledge } from "./seed.js";
import { seedTaxRules } from "../routes/tax.js";
import { seedContractTemplates } from "../routes/documents.js";

const db = await getDb();
await migrate(db);
await seedTaxRules(db);
await seedContractTemplates(db);
await seedKnowledge(db);
const demo = await seedDemo(db);
console.log(demo ? `Demo hesab: ${demo.email} / ${demo.password}` : "Demo data artıq mövcuddur.");
await db.close();
