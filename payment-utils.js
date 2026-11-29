const CATALOG = Object.freeze({
  101: { platform: "tiktok", name: "1K TikTok Followers - GHC 120", rateGhs: 120 },
  102: { platform: "tiktok", name: "1K TikTok Views - GHC 10", rateGhs: 10 },
  103: { platform: "tiktok", name: "1K TikTok Likes - GHC 15", rateGhs: 15 },
  201: { platform: "instagram", name: "1K Instagram Followers - GHC 80", rateGhs: 80 },
  202: { platform: "instagram", name: "1K Instagram Views - GHC 10", rateGhs: 10 },
  203: { platform: "instagram", name: "1K Instagram Likes - GHC 17", rateGhs: 17 }
});

function parseGhsToPesewas(value) {
  const text = String(value ?? "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) {
    throw new Error("Enter a valid GHS amount with no more than two decimal places.");
  }

  const amount = Math.round(Number(text) * 100);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error("The payment amount is invalid.");
  }

  return amount;
}

function getOrderQuote(input) {
  const serviceId = Number(input?.serviceId);
  const service = CATALOG[serviceId];
  if (!service || input.platform !== service.platform) {
    throw new Error("Select a valid service.");
  }

  const quantity = Number(input.quantity);
  if (!Number.isSafeInteger(quantity) || quantity < 100 || quantity > 1000000 || quantity % 100 !== 0) {
    throw new Error("Quantity must be a multiple of 100 between 100 and 1,000,000.");
  }

  let targetUrl;
  try {
    targetUrl = new URL(input.link);
  } catch {
    throw new Error("Enter a valid profile or post URL.");
  }
  if (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") {
    throw new Error("The target URL must use HTTP or HTTPS.");
  }

  const domain = service.platform === "tiktok" ? "tiktok.com" : "instagram.com";
  if (targetUrl.hostname !== domain && !targetUrl.hostname.endsWith(`.${domain}`)) {
    throw new Error(`The target URL must be on ${domain}.`);
  }

  const amountInPesewas = (service.rateGhs * quantity) / 10;
  if (!Number.isSafeInteger(amountInPesewas)) {
    throw new Error("The calculated payment amount is invalid.");
  }

  return {
    platform: service.platform.toUpperCase(),
    serviceId,
    serviceName: service.name,
    unitRateGhs: service.rateGhs,
    quantity,
    link: targetUrl.toString(),
    amountInPesewas
  };
}

function verifyPaystackSignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== "string" || !secret) {
    return false;
  }

  const expected = require("node:crypto").createHmac("sha512", secret).update(rawBody).digest();
  let received;
  try {
    received = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return received.length === expected.length && require("node:crypto").timingSafeEqual(received, expected);
}

module.exports = {
  CATALOG,
  getOrderQuote,
  parseGhsToPesewas,
  verifyPaystackSignature
};
