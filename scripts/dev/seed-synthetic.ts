/**
 * Seeds deterministic synthetic stories (and the static game word pool) into a
 * NON-PRODUCTION Supabase project. Refuses to run unless the target passes
 * `assertDbTestTarget` (APP_ENV, SUPABASE_PROJECT_REF, SUPABASE_PRODUCTION_PROJECT_REF).
 *
 * Re-running replaces previous seed rows (headline prefix DEV_SEED).
 *
 *   npm run db:seed-dev
 */
import { config } from "dotenv";
import { assertDbTestTarget } from "../../lib/env-target";
import type { Category } from "../../lib/constants";

config({ path: ".env.local" });
assertDbTestTarget();

const SEED_PREFIX = "DEV_SEED";
/** Appears only in story bodies, for checking full-text search over `body`. */
const BODY_ONLY_SEARCH_TERM = "zephyrlark";

const STORY_CATEGORIES: Category[] = [
  "Science & Discovery",
  "Community Heroes",
  "Arts & Culture",
];

async function main() {
  const [{ db }, { insertArticles }, { seedGameWordPoolFromStaticIfEmpty }] = await Promise.all([
    import("../../lib/db/client"),
    import("../../lib/db/articles"),
    import("../../lib/db/gameWordPool"),
  ]);

  const { error: purgeError } = await db
    .from("articles")
    .delete()
    .ilike("headline", `${SEED_PREFIX}%`);
  if (purgeError) throw new Error(`purge previous seed: ${purgeError.message}`);

  const moderatedAt = new Date().toISOString();
  const stories = STORY_CATEGORIES.flatMap((category, categoryIndex) =>
    Array.from({ length: 4 }, (_, storyIndex) => ({
      headline: `${SEED_PREFIX} ${category} story ${storyIndex + 1}`,
      subheadline: "Synthetic development story",
      byline: "By Dev Seed",
      location: "Global",
      category,
      body: [
        `Synthetic paragraph one for ${category}.`,
        `Body-only search marker ${BODY_ONLY_SEARCH_TERM} number ${categoryIndex * 4 + storyIndex}.`,
        "Synthetic closing paragraph.",
      ].join("\n\n"),
      pullQuote: "A gentle synthetic quote.",
      imagePrompt: "soft watercolor landscape",
      sourceUrls: [`https://example.org/dev-seed/${categoryIndex}-${storyIndex}`],
      tags: ["dev-seed", `seedtag${categoryIndex}`],
      sentiment: "uplifting" as const,
      emotions: ["hope"],
      locale: "global",
      readingTimeSecs: 90,
      qualityScore: 0.5 + storyIndex * 0.1,
      moderationStatus: "approved" as const,
      moderatedAt,
      moderatedByUserId: "dev-seed",
      moderationConfidence: 1,
      moderationLabels: {},
    }))
  );

  const inserted = await insertArticles(stories);
  const ids = inserted.map((article) => article.id);
  const { error: tagError } = await db.from("articles").update({ tagged: true }).in("id", ids);
  if (tagError) throw new Error(`tag seed stories: ${tagError.message}`);

  const [flaggedControl, deletedControl] = ids;
  const { error: flagError } = await db
    .from("articles")
    .update({ moderation_status: "flagged" })
    .eq("id", flaggedControl);
  if (flagError) throw new Error(`flag control story: ${flagError.message}`);
  const { error: deleteError } = await db
    .from("articles")
    .update({ deleted_at: moderatedAt, delete_reason: "dev-seed control" })
    .eq("id", deletedControl);
  if (deleteError) throw new Error(`soft-delete control story: ${deleteError.message}`);

  const wordsSeeded = await seedGameWordPoolFromStaticIfEmpty();

  console.log(`[db:seed-dev] Inserted ${ids.length} stories (${ids.length - 2} visible).`);
  console.log(`[db:seed-dev] Controls: flagged ${flaggedControl}, soft-deleted ${deletedControl}.`);
  console.log(`[db:seed-dev] Body-only search term: "${BODY_ONLY_SEARCH_TERM}".`);
  console.log(`[db:seed-dev] Game word pool rows added: ${wordsSeeded}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
