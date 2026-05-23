/**
 * Backfill NULL values in Postgres array columns to empty arrays `{}`.
 *
 * Prisma 7's data-mapper crashes (`e.map is not a function`) when a scalar
 * list field (declared as `String[]` / `Int[]` in schema.prisma) returns NULL
 * from the database. Schemas use `@default([])`, but legacy rows created
 * before the column was added store NULL and Prisma never normalises them.
 *
 * Run: `npx ts-node scripts/fixNullArrayColumns.ts`
 */
import prisma from '../src/utils/prisma';

type Col = { table: string; column: string };

const TARGETS: Col[] = [
  { table: '"Voucher"', column: 'voucher_images' },
  { table: '"Voucher"', column: 'addresses' },
  { table: '"VoucherClaim"', column: 'serial_nos' },
  { table: '"BusinessPromotion"', column: 'services' },
  { table: '"Event"', column: 'venue_images' },
  { table: '"Category"', column: 'subcategories' },
  { table: '"BusinessCard"', column: 'category' },
  { table: '"Ad"', column: 'web_links' },
  { table: '"Ad"', column: 'reference_images_gridfs' },
  { table: '"Ad"', column: 'reference_videos_gridfs' },
  { table: '"AdCampaign"', column: 'creative_urls' },
];

async function main() {
  for (const { table, column } of TARGETS) {
    try {
      const sql = `UPDATE ${table} SET "${column}" = '{}' WHERE "${column}" IS NULL`;
      const affected = await prisma.$executeRawUnsafe(sql);
      console.log(`[fix] ${table}.${column}: updated ${affected} row(s)`);
    } catch (err: any) {
      console.warn(`[skip] ${table}.${column}:`, err?.message ?? err);
    }
  }
}

main()
  .catch((err) => {
    console.error('[fixNullArrayColumns] FAILED:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
