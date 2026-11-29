const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  getOrderQuote,
  parseGhsToPesewas,
  verifyPaystackSignature
} = require("../payment-utils");

test("calculates an order total from the server catalog", () => {
  const quote = getOrderQuote({
    platform: "tiktok",
    serviceId: 101,
    link: "https://www.tiktok.com/@example",
    quantity: 1000
  });

  assert.equal(quote.amountInPesewas, 12000);
  assert.equal(quote.serviceName, "1K TikTok Followers - GHC 120");
});

test("rejects a service whose platform does not match", () => {
  assert.throws(() => getOrderQuote({
    platform: "instagram",
    serviceId: 101,
    link: "https://www.instagram.com/example",
    quantity: 1000
  }), /valid service/);
});

test("rejects invalid GHS precision and wallet amounts", () => {
  assert.equal(parseGhsToPesewas("5.25"), 525);
  assert.throws(() => parseGhsToPesewas("5.251"), /valid GHS amount/);
});

test("accepts only a valid Paystack webhook signature", () => {
  const secret = "test-secret";
  const rawBody = Buffer.from('{"event":"charge.success"}');
  const signature = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");

  assert.equal(verifyPaystackSignature(rawBody, signature, secret), true);
  assert.equal(verifyPaystackSignature(rawBody, "invalid", secret), false);
});
