-- Remove legacy payment-provider artifacts (Lemonsqueezy support removed)
DROP INDEX IF EXISTS "Subscription_lemonsqueezySubscriptionId_idx";
DROP INDEX IF EXISTS "Subscription_lemonsqueezySubscriptionId_key";
DROP INDEX IF EXISTS "Subscription_provider_idx";

ALTER TABLE "Subscription"
    DROP COLUMN IF EXISTS "provider",
    DROP COLUMN IF EXISTS "lemonsqueezySubscriptionId",
    DROP COLUMN IF EXISTS "lemonsqueezyCustomerId",
    DROP COLUMN IF EXISTS "lemonsqueezyVariantId",
    DROP COLUMN IF EXISTS "lemonsqueezyProductId";
