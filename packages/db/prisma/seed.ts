import { PrismaClient, ListingType, ListingStatus, VerificationStatus, UserRole, ServiceCategory, OfferingPriceType } from "@prisma/client";
import { checkPriceBand } from "../src/priceBand";
import { assertSeedAllowed } from "../src/seedGuard";

// Demo identities and sample listings must never enter a production database.
// This guard runs before PrismaClient is constructed or any DB connection opens.
assertSeedAllowed(process.env.NODE_ENV);

const db = new PrismaClient();

async function main() {
  console.log("Seeding ULTRA dev database...");

  // ── Buyer (profile order 1) ──
  const buyer = await db.user.upsert({
    where: { phone: "+2348099999999" },
    update: { name: "Nora Danjuma", role: UserRole.BUYER },
    create: { phone: "+2348099999999", phoneVerified: true, name: "Nora Danjuma", role: UserRole.BUYER },
  });

  // ── Realtor (profile order 2) ──
  const realtorUser = await db.user.upsert({
    where: { phone: "+2348012345678" },
    update: { name: "Robert James", role: UserRole.REALTOR },
    create: {
      phone: "+2348012345678",
      phoneVerified: true,
      name: "Robert James",
      role: UserRole.REALTOR,
      realtorProfile: {
        create: {
          agencyName: "Nora Danjuma",
          cacRegistrationNo: "RC-1234567",
          verificationStatus: VerificationStatus.VERIFIED,
          verifiedAt: new Date(),
          responseTimeMins: 126,
        },
      },
    },
    include: { realtorProfile: true },
  });

  const realtorProfileId = realtorUser.realtorProfile!.id;
  await db.realtorProfile.update({ where: { id: realtorProfileId }, data: { agencyName: "Nora Danjuma" } });

  // ── Listings — mirrors the seed data used in the HomeApp prototype.
  // Status and flagReason are DERIVED from the real checkPriceBand logic
  // below rather than hand-written, specifically because a hand-written
  // flagReason for the Guzape listing previously drifted out of sync with
  // what the actual price-band math computes (caught by
  // packages/api/tests/unit/priceBand.test.ts — see that file's last case).
  const listings = [
    { title: "4-Bed Detached Duplex", area: "Maitama", priceNaira: 185_000_000n, bedrooms: 4, bathrooms: 5, sizeSqm: 420, type: ListingType.SALE, features: ["ENSUITE_ROOMS","FITTED_KITCHEN","BOYS_QUARTERS","COVERED_PARKING","SECURITY_24_7","INVERTER"] },
    { title: "3-Bed Terrace with BQ", area: "Jabi", priceNaira: 95_000_000n, bedrooms: 3, bathrooms: 4, sizeSqm: 260, type: ListingType.SALE, features: ["BOYS_QUARTERS","COVERED_PARKING","GATED_ESTATE"] },
    { title: "2-Bed Flat, Furnished", area: "Wuse 2", priceNaira: 4_500_000n, bedrooms: 2, bathrooms: 2, sizeSqm: 110, type: ListingType.RENT, features: ["FITTED_KITCHEN","AC_PREINSTALL","SECURITY_24_7"] },
    { title: "5-Bed Mansion, Pool", area: "Asokoro", priceNaira: 420_000_000n, bedrooms: 5, bathrooms: 6, sizeSqm: 680, type: ListingType.SALE, features: ["ENSUITE_ROOMS","SWIMMING_POOL","BOREHOLE","CCTV","SECURITY_24_7"] },
    // Deliberately priced well below Guzape's band (₦80,000–250,000/m²) —
    // ~₦54,167/m² — so this listing demonstrates the UNDER_REVIEW path with
    // a real, computed flag reason rather than a scripted one. A
    // suspiciously cheap plot is also a realistic fraud signal in its own
    // right (Blueprint §5's duplicate-plot / title-fraud risk).
    { title: "Serviced Plot, Fenced", area: "Guzape", priceNaira: 65_000_000n, bedrooms: null, bathrooms: null, sizeSqm: 1200, type: ListingType.LAND, features: ["FENCED","TARRED_ROAD","GATED_ESTATE"] },
    { title: "3-Bed Bungalow", area: "Gwarinpa", priceNaira: 3_200_000n, bedrooms: 3, bathrooms: 3, sizeSqm: 180, type: ListingType.RENT, features: ["COVERED_PARKING","BOREHOLE"] },
  ];

  for (const l of listings) {
    const flagReason = checkPriceBand(l.area, Number(l.priceNaira), l.sizeSqm);
    const status = flagReason ? ListingStatus.UNDER_REVIEW : ListingStatus.LIVE;
    const listingData = {
      ...l,
      realtorProfileId,
      status,
      flagReason,
      description: `A well-finished property in ${l.area}, one of Abuja's most sought-after districts. Listed by a realtor.`,
      publishedAt: status === ListingStatus.LIVE ? new Date() : null,
    };
    const existingListing = await db.listing.findFirst({ where: { realtorProfileId, title: l.title }, select: { id: true } });
    if (existingListing) await db.listing.update({ where: { id: existingListing.id }, data: listingData });
    else await db.listing.create({ data: listingData });
  }

  console.log(`Seeded: Robert James (realtor; public profile Nora Danjuma), Nora Danjuma (buyer), ${listings.length} listings.`);

  // ── Phase 2 — verified service provider with offerings across all 4
  // launch categories, so /services has something to show immediately
  // after seeding, same reasoning as the realtor/listings seed above.
  const providerUser = await db.user.upsert({
    where: { phone: "+2348033334444" },
    update: { name: "Umar Sani", role: UserRole.PROVIDER },
    create: {
      phone: "+2348033334444",
      phoneVerified: true,
      name: "Umar Sani",
      role: UserRole.PROVIDER,
      providerProfile: {
        create: {
          businessName: "Umar Sani Home Services",
          categories: [ServiceCategory.PAINTING, ServiceCategory.PLUMBING, ServiceCategory.ELECTRICAL],
          cacRegistrationNo: "RC-9876543",
          verificationStatus: VerificationStatus.VERIFIED,
          verifiedAt: new Date(),
          bio: "Ten years fixing up homes across Abuja — painting, plumbing, and electrical work, done right the first time.",
          serviceArea: "Abuja",
          responseTimeMins: 45,
          freeUntil: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        },
      },
    },
    include: { providerProfile: true },
  });

  const providerProfileId = providerUser.providerProfile!.id;
  await db.providerProfile.update({ where: { id: providerProfileId }, data: { businessName: "Umar Sani Home Services" } });

  // ── Admin & Super Admin (profile order 4 and 5) ──
  await db.user.upsert({
    where: { phone: "+2348011110000" },
    update: { name: "Ops Admin", role: UserRole.ADMIN },
    create: { phone: "+2348011110000", phoneVerified: true, name: "Ops Admin", role: UserRole.ADMIN },
  });
  await db.user.upsert({
    where: { phone: "+2348022220000" },
    update: { name: "Founder", role: UserRole.SUPER_ADMIN },
    create: { phone: "+2348022220000", phoneVerified: true, name: "Founder", role: UserRole.SUPER_ADMIN },
  });

  const offerings = [
    {
      category: ServiceCategory.PAINTING,
      title: "Standard 3-bedroom interior painting",
      description: "Full interior repaint — walls, ceilings, and trim. Premium washable paint included, two coats.",
      priceType: OfferingPriceType.FIXED,
      priceNaira: 180_000n,
    },
    {
      category: ServiceCategory.PLUMBING,
      title: "General plumbing callout",
      description: "Leak repairs, tap/fixture replacement, blocked drains. Billed hourly plus parts.",
      priceType: OfferingPriceType.HOURLY,
      priceNaira: 8_000n,
    },
    {
      category: ServiceCategory.ELECTRICAL,
      title: "Full house rewiring",
      description: "Complete rewire for older properties — quoted after an on-site assessment.",
      priceType: OfferingPriceType.QUOTE,
      priceNaira: null,
    },
  ];

  for (const o of offerings) {
    const existingOffering = await db.offering.findFirst({ where: { providerProfileId, title: o.title }, select: { id: true } });
    if (existingOffering) await db.offering.update({ where: { id: existingOffering.id }, data: o });
    else await db.offering.create({ data: { ...o, providerProfileId } });
  }

  console.log(`Seeded: Umar Sani (service provider), ${offerings.length} offerings.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
