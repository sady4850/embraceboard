import { PrismaClient } from '@prisma/client';

export async function grantSubscription(
  prisma: PrismaClient,
  userId: string,
  billingInterval: 'month' | 'year' = 'month',
) {
  const periodStart = new Date();
  const periodEnd = new Date(periodStart);
  if (billingInterval === 'year') {
    periodEnd.setFullYear(periodEnd.getFullYear() + 1);
  } else {
    periodEnd.setMonth(periodEnd.getMonth() + 1);
  }

  const pricePerPeriodCents = billingInterval === 'year' ? 19000 : 1900;

  const subscription = await prisma.$transaction(async (tx) => {
    return tx.subscription.upsert({
      where: { userId },
      create: {
        userId,
        status: 'active',
        tier: 'pro',
        billingInterval,
        pricePerPeriodCents,
        currency: 'USD',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        dodopaymentsSubscriptionId: null,
        dodopaymentsCustomerId: null,
        dodopaymentsTransactionId: null,
        dodopaymentsPriceId: null,
      },
      update: {
        status: 'active',
        tier: 'pro',
        billingInterval,
        pricePerPeriodCents,
        currency: 'USD',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
    });
  });

  console.log(`✅ Subscription granted successfully!`);
  console.log(`   Status: ${subscription.status}`);
  console.log(`   Tier: ${subscription.tier}`);
  console.log(`   Billing Interval: ${subscription.billingInterval}`);
  console.log(`   Current Period: ${periodStart.toISOString()} to ${periodEnd.toISOString()}`);
  console.log(`   Price: $${(pricePerPeriodCents / 100).toFixed(2)} ${subscription.currency}`);

  return subscription;
}
