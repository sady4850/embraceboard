import test from "node:test";
import assert from "node:assert/strict";

const CONFIG_MODULE_PATH = "../config/index";

test("shouldBypassPaywall returns true when user is configured", async () => {
  const originalEnv = process.env.PAYWALL_BYPASS_USER_IDS;

  process.env.PAYWALL_BYPASS_USER_IDS = "user_test_a, user_test_b";
  delete require.cache[require.resolve(CONFIG_MODULE_PATH)];

  const { shouldBypassPaywall, config } = await import(CONFIG_MODULE_PATH);

  try {
    assert.equal(config.paywallBypassUserIds.length, 2);
    assert.equal(shouldBypassPaywall("user_test_a"), true);
    assert.equal(shouldBypassPaywall("user_test_b"), true);
    assert.equal(shouldBypassPaywall("user_not_configured"), false);
    assert.equal(shouldBypassPaywall(null), false);
  } finally {
    process.env.PAYWALL_BYPASS_USER_IDS = originalEnv;
    delete require.cache[require.resolve(CONFIG_MODULE_PATH)];
  }
});

