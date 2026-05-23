/**
 * One-off script: Reset every voucher's serial numbering to a clean 001-based sequence.
 *
 * For each voucher:
 *   - voucher_start_no = 1
 *   - voucher_end_no   = max(max_claims ?? 0, total issued quantity)
 *   - Re-assign each VoucherClaim.serial_nos so that serials are contiguous
 *     starting from 1, in the order claims were created (claimed_at, id).
 *   - voucher.claimed_count = sum of quantities of remaining claims.
 *
 * Run:
 *   npx tsx scripts/resetVoucherSerials.ts          # dry run
 *   npx tsx scripts/resetVoucherSerials.ts --apply  # actually write
 */

import prisma from "../src/utils/prisma";

const APPLY = process.argv.includes("--apply");

async function main() {
  console.log(`[resetVoucherSerials] mode = ${APPLY ? "APPLY" : "DRY RUN"}`);

  const vouchers = await prisma.voucher.findMany({
    select: { id: true, title: true, max_claims: true, voucher_start_no: true, voucher_end_no: true },
    orderBy: { id: "asc" },
  });

  console.log(`[resetVoucherSerials] processing ${vouchers.length} vouchers...`);

  let updatedVouchers = 0;
  let updatedClaims = 0;

  for (const v of vouchers) {
    const claims = await prisma.voucherClaim.findMany({
      where: { voucher_id: v.id },
      select: { id: true, quantity: true, serial_nos: true, claimed_at: true, user_id: true },
      orderBy: [{ claimed_at: "asc" }, { id: "asc" }],
    });

    let cursor = 1;
    const claimUpdates: { id: number; oldSerials: number[]; newSerials: number[] }[] = [];

    for (const c of claims) {
      const qty = Math.max(1, Number(c.quantity ?? 1));
      const newSerials: number[] = [];
      for (let i = 0; i < qty; i++) newSerials.push(cursor++);

      const oldSerials = Array.isArray(c.serial_nos) ? c.serial_nos.map(Number) : [];
      const changed =
        oldSerials.length !== newSerials.length ||
        oldSerials.some((n, i) => n !== newSerials[i]);

      if (changed) {
        claimUpdates.push({ id: c.id, oldSerials, newSerials });
      }
    }

    const totalIssued = cursor - 1;
    const newStart = 1;
    const newEnd = Math.max(Number(v.max_claims ?? 0), totalIssued);

    const voucherChanged =
      Number(v.voucher_start_no ?? 0) !== newStart ||
      Number(v.voucher_end_no ?? 0) !== newEnd;

    if (claimUpdates.length === 0 && !voucherChanged) {
      continue;
    }

    console.log(
      `\n  Voucher #${v.id} "${v.title}" — claims=${claims.length}, issued=${totalIssued}, ` +
        `start ${v.voucher_start_no ?? "?"}→${newStart}, end ${v.voucher_end_no ?? "?"}→${newEnd}`
    );
    for (const u of claimUpdates) {
      console.log(
        `    claim #${u.id}: [${u.oldSerials.join(",")}] → [${u.newSerials.join(",")}]`
      );
    }

    if (APPLY) {
      await prisma.$transaction(async (tx) => {
        for (const u of claimUpdates) {
          await tx.voucherClaim.update({
            where: { id: u.id },
            data: { serial_nos: u.newSerials },
          });
        }
        if (voucherChanged || claimUpdates.length > 0) {
          await tx.voucher.update({
            where: { id: v.id },
            data: {
              voucher_start_no: newStart,
              voucher_end_no: newEnd,
              claimed_count: totalIssued,
            },
          });
        }
      });
      updatedClaims += claimUpdates.length;
      updatedVouchers += 1;
    }
  }

  console.log(
    `\n[resetVoucherSerials] done. ${
      APPLY ? `Updated ${updatedVouchers} vouchers, ${updatedClaims} claims.` : "Dry run — no changes written."
    }`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
