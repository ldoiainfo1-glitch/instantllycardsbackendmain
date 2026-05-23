// Narrow down WHICH field type breaks Prisma's data-mapper for Voucher.
// Run: npx ts-node scripts/probeVoucherFields.ts
import 'dotenv/config';
import prisma from '../src/utils/prisma';

const FIELDS = [
  'id', 'legacy_id', 'business_id', 'business_name', 'title', 'description',
  'discount_type', 'discount_value', 'code', 'max_claims', 'claimed_count',
  'expires_at', 'status', 'created_at', 'updated_at', 'owner_user_id',
  'original_owner_id', 'voucher_number', 'mrp', 'issue_date', 'expiry_date',
  'redeemed_status', 'voucher_images', 'product_video_link', 'redeemed_at',
  'max_uses', 'remaining_uses', 'company_logo', 'company_name', 'phone_number',
  'address', 'amount', 'discount_percentage', 'validity', 'voucher_image',
  'min_vouchers_required', 'template_id', 'is_published', 'published_at',
  'created_by_admin_id', 'source', 'transferred_from_id', 'transferred_at',
  'business_promotion_id', 'min_claim', 'what_we_do', 'website',
  'voucher_banner', 'subtitle', 'allows_installment', 'upfront_amount',
  'terms', 'city', 'pincode', 'instagram', 'marketed_by_instantlly',
  'voucher_start_no', 'voucher_end_no', 'facebook', 'addresses', 'youtube',
];

async function main() {
  console.log('--- Prisma client version ---');
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pkg = require('@prisma/client/package.json');
    console.log('@prisma/client:', pkg.version);
  } catch {}
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pkg = require('prisma/package.json');
    console.log('prisma:', pkg.version);
  } catch {}

  console.log('\n--- Probing each field individually ---');
  for (const field of FIELDS) {
    try {
      await prisma.voucher.findMany({
        where: { id: 90 },
        select: { id: true, [field]: true } as any,
      });
      // console.log(`OK  ${field}`);
    } catch (e: any) {
      console.error(`FAIL  ${field} -> ${e.message}`);
    }
  }
  console.log('Field probe done.');

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
