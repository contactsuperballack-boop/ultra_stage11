const required = [
  "DATABASE_URL", "JWT_SECRET", "REDIS_URL", "TERMII_API_KEY", "PAYSTACK_SECRET_KEY",
  "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME",
  "R2_PUBLIC_BASE_URL", "R2_PRIVATE_BUCKET_NAME", "SENTRY_DSN", "NEXT_PUBLIC_MEDIA_HOST", "NEXT_PUBLIC_APP_URL", "CRON_SECRET",
  "NEXT_PUBLIC_SUPPORT_EMAIL", "NEXT_PUBLIC_SUPPORT_WHATSAPP", "SUPPORT_EMAIL", "SUPPORT_WHATSAPP",
];
const missing = required.filter((key) => !process.env[key]?.trim());

// Home Services is owner-approved for the supervised pilot. API and web flags
// must always match; a split boundary is unsafe.
const apiServices = process.env.HOME_SERVICES_ENABLED === "true" || process.env.PHASE2_ENABLED === "true";
const webServices = process.env.NEXT_PUBLIC_HOME_SERVICES_ENABLED === "true";
if (apiServices !== webServices) missing.push("HOME_SERVICES_ENABLED and NEXT_PUBLIC_HOME_SERVICES_ENABLED must match");

if (process.env.MORTGAGE_ENABLED === "true") missing.push("MORTGAGE_ENABLED must remain false for the pilot");
if (process.env.NEXT_PUBLIC_MORTGAGE_ENABLED === "true") missing.push("NEXT_PUBLIC_MORTGAGE_ENABLED must remain false for the pilot");
if (process.env.PAYSTACK_LIVE_ENABLED === "true") missing.push("PAYSTACK_LIVE_ENABLED must remain false until payment release approval");

const digitsOnly = /^234\d{10}$/;
if (process.env.SUPPORT_WHATSAPP && !digitsOnly.test(process.env.SUPPORT_WHATSAPP)) missing.push("SUPPORT_WHATSAPP must be digits-only in +234 format (e.g. 2348102037871)");
if (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP && process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP !== process.env.SUPPORT_WHATSAPP) missing.push("NEXT_PUBLIC_SUPPORT_WHATSAPP must match SUPPORT_WHATSAPP");
if (process.env.NEXT_PUBLIC_SUPPORT_EMAIL && process.env.NEXT_PUBLIC_SUPPORT_EMAIL !== process.env.SUPPORT_EMAIL) missing.push("NEXT_PUBLIC_SUPPORT_EMAIL must match SUPPORT_EMAIL");
if (process.env.NEXT_PUBLIC_APP_URL) {
  if (!process.env.NEXT_PUBLIC_APP_URL.startsWith("https://")) {
    missing.push("NEXT_PUBLIC_APP_URL must use HTTPS");
  } else {
    try {
      if (/^ultraapp\.ng$/i.test(new URL(process.env.NEXT_PUBLIC_APP_URL).hostname)) {
        missing.push("NEXT_PUBLIC_APP_URL must use the owner-confirmed replacement domain, not ultraapp.ng");
      }
    } catch {
      missing.push("NEXT_PUBLIC_APP_URL must be a valid HTTPS URL");
    }
  }
}

if (missing.length) {
  console.error("Pilot environment is not configured. Missing or invalid:");
  for (const key of missing) console.error(` - ${key}`);
  process.exit(1);
}
console.log("Pilot environment variables are present and feature flags are consistent. This check does not validate provider credentials or connectivity.");
