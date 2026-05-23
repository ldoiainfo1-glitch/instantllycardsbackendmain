// Probe which voucher / which column crashes Prisma's data-mapper.
// Run: npx ts-node scripts/probeVouchers.ts
import 'dotenv/config';
import prisma from '../src/utils/prisma';

async function main() {
  console.log('--- 1. Raw count ---');
  const count = await prisma.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*)::bigint AS c FROM "Voucher"`;
  console.log('Voucher rows:', count[0].c.toString());

  console.log('\n--- 2. findMany with select: id only ---');
  try {
    const ids = await prisma.voucher.findMany({ select: { id: true }, take: 5 });
    console.log('OK. First 5 ids:', ids.map((v) => v.id));
  } catch (e: any) {
    console.error('FAILED on id-only select:', e.message);
  }

  console.log('\n--- 3. findMany with all scalars, take: 1 ---');
  try {
    const one = await prisma.voucher.findMany({ take: 1, orderBy: { id: 'asc' } });
    console.log('OK. First row id:', one[0]?.id);
  } catch (e: any) {
    console.error('FAILED full select take=1:', e.message);
  }

  console.log('\n--- 4. Walk every row one by one to find the bad one ---');
  const allIds = await prisma.$queryRaw<{ id: number }[]>`SELECT id FROM "Voucher" ORDER BY id ASC`;
  console.log(`Walking ${allIds.length} rows...`);
  for (const { id } of allIds) {
    try {
      await prisma.voucher.findUnique({ where: { id } });
    } catch (e: any) {
      console.error(`BAD ROW id=${id} -> ${e.message}`);
    }
  }
  console.log('Walk done.');

  console.log('\n--- 5. Raw inspection of array/json cols for any row that looked odd ---');
  const sample = await prisma.$queryRaw<any[]>`
    SELECT id,
           voucher_images,
           pg_typeof(voucher_images)::text AS images_type,
           addresses,
           pg_typeof(addresses)::text AS addresses_type
    FROM "Voucher"
    ORDER BY id ASC
    LIMIT 5
  `;
  console.log(JSON.stringify(sample, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2));

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
