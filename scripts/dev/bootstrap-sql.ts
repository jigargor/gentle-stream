/**
 * Bundles lib/db/schema.sql + every migration (ascending filename order) into one
 * SQL file for bootstrapping an EMPTY non-production Supabase project.
 *
 * Never run the output against production or any populated database: schema.sql
 * adds an unguarded constraint and migrations 017/018 delete test-tagged articles.
 *
 *   npm run db:bootstrap-sql            # writes dev-bootstrap.sql
 *   npm run db:bootstrap-sql -- out.sql
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const outputPath = path.resolve(root, process.argv[2] ?? "dev-bootstrap.sql");
const migrationsDir = path.join(root, "lib", "db", "migrations");

const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

const parts = [
  "-- Gentle Stream development bootstrap. EMPTY NON-PRODUCTION PROJECT ONLY.",
  `-- Generated ${new Date().toISOString()} from schema.sql + ${migrationFiles.length} migrations.`,
  "",
  "-- ===== lib/db/schema.sql =====",
  readFileSync(path.join(root, "lib", "db", "schema.sql"), "utf8"),
  ...migrationFiles.flatMap((name) => [
    "",
    `-- ===== lib/db/migrations/${name} =====`,
    readFileSync(path.join(migrationsDir, name), "utf8"),
  ]),
];

writeFileSync(outputPath, parts.join("\n"), "utf8");
console.log(`[db:bootstrap-sql] Wrote ${outputPath}`);
console.log(`[db:bootstrap-sql] Order: schema.sql, ${migrationFiles.join(", ")}`);
