const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const envFilePath = process.env.SOCIALBOOST_ENV_PATH
  || (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "SocialBoostGH", ".env")
    : path.join(__dirname, ".env"));
require("dotenv").config({ path: envFilePath });

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { cert, initializeApp, applicationDefault } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const {
  getOrderQuote,
  parseGhsToPesewas,
  verifyPaystackSignature
} = require("./payment-utils");

const requiredEnvironment = ["PAYSTACK_SECRET_KEY", "PAYSTACK_CALLBACK_URL", "FIREBASE_PROJECT_ID"];
const missingEnvironment = requiredEnvironment.filter((name) => !process.env[name]);
if (missingEnvironment.length) {
  throw new Error(`Missing required environment variables: ${missingEnvironment.join(", ")}`);
}

function getFirebaseCredential() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON));
  }
  if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    const serviceAccountPath = path.resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
    return cert(JSON.parse(fs.readFileSync(serviceAccountPath, "utf8")));
  }
  return applicationDefault();
}

const firebaseApp = initializeApp({
  credential: getFirebaseCredential(),
  projectId: process.env.FIREBASE_PROJECT_ID
});
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);
const app = express();
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "http://127.0.0.1:5500,http://localhost:5500")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://www.gstatic.com", "https://www.googleapis.com", "https://apis.google.com", "https://accounts.google.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "https://*.googleapis.com", "https://*.firebaseio.com", "https://firestore.googleapis.com", "https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com", "wss://*.firebaseio.com"],
      frameSrc: ["'self'", "https://accounts.google.com"],
    },
  },
}));
app.use(express.static(process.cwd()));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("This website origin is not allowed by the payment server."));
  }
}));
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false
}));

async function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer (.+)$/);
  if (!match) {
    res.status(401).json({ error: "Sign in with Google before continuing." });
    return;
  }

  try {
    const decodedToken = await auth.verifyIdToken(match[1], true);
    if (!decodedToken.uid || !decodedToken.email || decodedToken.email_verified !== true) {
      res.status(401).json({ error: "Your Firebase account must have a verified email." });
      return;
    }
    req.user = decodedToken;
    next();
  } catch (error) {
    console.error("Firebase token verification failed.", error);
    res.status(401).json({ error: "Your sign-in has expired. Sign in again and retry." });
  }
}

async function paystackRequest(endpoint, options) {
  const response = await fetch(`https://api.paystack.co${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
      ...(options && options.headers)
    },
    signal: AbortSignal.timeout(20000)
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Paystack returned an unreadable response.");
  }
  if (!response.ok || result.status !== true) {
    throw new Error(result.message || "Paystack could not complete the request.");
  }
  return result.data;
}

async function initializePayment(req, res) {
  const { type } = req.body || {};
  const reference = `SBG_${crypto.randomUUID()}`;
  let payment;

  if (type === "wallet_deposit") {
    let amountInPesewas;
    try {
      amountInPesewas = parseGhsToPesewas(req.body.amountGhs);
    } catch (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    if (amountInPesewas < 500) {
      res.status(400).json({ error: "The minimum wallet deposit is GHC 5.00." });
      return;
    }
    if (amountInPesewas > 100000000) {
      res.status(400).json({ error: "The maximum wallet deposit is GHC 1,000,000.00." });
      return;
    }
    payment = {
      type,
      amountInPesewas,
      currency: "GHS"
    };
  } else {
    res.status(400).json({ error: "Paystack can only be used to add money to your wallet." });
    return;
  }

  const paymentRef = db.collection("payments").doc(reference);
  await paymentRef.create({
    ...payment,
    reference,
    userId: req.user.uid,
    userEmail: req.user.email,
    status: "initializing",
    createdAt: FieldValue.serverTimestamp()
  });

  try {
    const data = await paystackRequest("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: req.user.email,
        amount: payment.amountInPesewas,
        currency: payment.currency,
        channels: ["card", "mobile_money"],
        reference,
        callback_url: process.env.PAYSTACK_CALLBACK_URL,
        metadata: {
          firebaseUid: req.user.uid,
          paymentType: payment.type
        }
      })
    });

    await paymentRef.update({
      status: "pending",
      initializedAt: FieldValue.serverTimestamp()
    });
    res.json({
      authorizationUrl: data.authorization_url,
      reference: data.reference
    });
  } catch (error) {
    console.error("Paystack transaction initialization failed.", error);
    await paymentRef.update({
      status: "initialization_failed",
      initializationError: error.message,
      updatedAt: FieldValue.serverTimestamp()
    });
    res.status(502).json({ error: "Could not start Paystack checkout. Please try again." });
  }
}

async function verifyPaystackTransaction(reference) {
  const result = await paystackRequest(
    `/transaction/verify/${encodeURIComponent(reference)}`,
    { method: "GET" }
  );
  if (result.reference !== reference || result.status !== "success") {
    throw new Error("Paystack has not confirmed a successful payment.");
  }
  return result;
}

async function submitSmmOrder(reference) {
  const orderRef = db.collection("orders").doc(reference);
  const orderSnapshot = await orderRef.get();
  if (!orderSnapshot.exists) {
    return;
  }
  const order = orderSnapshot.data();
  const item = order.items?.[0];
  if (!item) {
    await orderRef.update({
      fulfillmentStatus: "configuration_required",
      fulfillmentUpdatedAt: FieldValue.serverTimestamp()
    });
    return;
  }
  let serviceMap;
  try {
    serviceMap = JSON.parse(process.env.SMM_SERVICE_MAP || "{}");
  } catch (error) {
    console.error("SMM_SERVICE_MAP must contain valid JSON.", error);
    await orderRef.update({
      fulfillmentStatus: "configuration_required",
      fulfillmentUpdatedAt: FieldValue.serverTimestamp()
    });
    return;
  }
  const providerServiceId = serviceMap[String(item.serviceId)];
  if (!process.env.SMM_API_KEY || !providerServiceId) {
    await orderRef.update({
      fulfillmentStatus: "configuration_required",
      fulfillmentUpdatedAt: FieldValue.serverTimestamp()
    });
    return;
  }

  const claimed = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(orderRef);
    if (!snapshot.exists || snapshot.data().fulfillmentStatus !== "pending") {
      return false;
    }
    transaction.update(orderRef, {
      fulfillmentStatus: "submitting",
      fulfillmentStartedAt: FieldValue.serverTimestamp()
    });
    return true;
  });
  if (!claimed) {
    return;
  }

  try {
    const form = new URLSearchParams({
      key: process.env.SMM_API_KEY,
      action: "add",
      service: String(providerServiceId),
      link: item.link,
      quantity: String(item.quantity)
    });
    const response = await fetch("https://smmghana.com/api/v2", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(20000)
    });
    const result = await response.json();
    if (!response.ok || result.error || !result.order) {
      throw new Error(result.error || "The SMM provider did not return an order ID.");
    }
    await orderRef.update({
      status: "processing",
      fulfillmentStatus: "submitted",
      providerOrderId: String(result.order),
      fulfillmentUpdatedAt: FieldValue.serverTimestamp()
    });
  } catch (error) {
    console.error(`SMM fulfillment failed for payment ${reference}.`, error);
    await orderRef.update({
      fulfillmentStatus: "failed",
      fulfillmentError: error.message,
      fulfillmentUpdatedAt: FieldValue.serverTimestamp()
    });
  }
}

async function processSuccessfulPayment(reference, userId) {
  const paymentRef = db.collection("payments").doc(reference);
  const paymentSnapshot = await paymentRef.get();
  if (!paymentSnapshot.exists) {
    throw new Error("No matching payment was found.");
  }
  const payment = paymentSnapshot.data();
  if (userId && payment.userId !== userId) {
    throw new Error("This payment belongs to a different account.");
  }

  const verified = await verifyPaystackTransaction(reference);
  if (
    verified.amount !== payment.amountInPesewas
    || verified.currency !== payment.currency
    || verified.customer?.email?.toLowerCase() !== payment.userEmail.toLowerCase()
  ) {
    throw new Error("The verified email, amount, or currency does not match this payment.");
  }

  const result = await db.runTransaction(async (transaction) => {
    const currentPaymentSnapshot = await transaction.get(paymentRef);
    if (!currentPaymentSnapshot.exists) {
      throw new Error("No matching payment was found.");
    }
    const currentPayment = currentPaymentSnapshot.data();
    if (userId && currentPayment.userId !== userId) {
      throw new Error("This payment belongs to a different account.");
    }
    if (currentPayment.status === "paid") {
      return { alreadyProcessed: true, payment: currentPayment };
    }
    if (currentPayment.status !== "pending") {
      throw new Error("This payment is not awaiting verification.");
    }

    const paidAt = FieldValue.serverTimestamp();
    if (currentPayment.type === "wallet_deposit") {
      const walletRef = db.collection("wallets").doc(currentPayment.userId);
      const depositRef = walletRef.collection("deposits").doc(reference);
      const walletSnapshot = await transaction.get(walletRef);
      const currentBalance = walletSnapshot.exists ? Number(walletSnapshot.data().balance) : 0;
      if (!Number.isFinite(currentBalance) || currentBalance < 0) {
        throw new Error("The wallet balance is invalid and needs support review.");
      }

      const depositAmount = currentPayment.amountInPesewas / 100;
      transaction.set(walletRef, {
        userId: currentPayment.userId,
        balance: currentBalance + depositAmount,
        currency: "GHS",
        lastDepositReference: reference,
        updatedAt: paidAt
      });
      transaction.create(depositRef, {
        userId: currentPayment.userId,
        userEmail: currentPayment.userEmail,
        amount: depositAmount,
        currency: "GHS",
        paystackReference: reference,
        status: "paid",
        createdAt: paidAt
      });
    } else {
      const orderRef = db.collection("orders").doc(reference);
      transaction.create(orderRef, {
        userId: currentPayment.userId,
        userEmail: currentPayment.userEmail,
        items: [{
          platform: currentPayment.order.platform,
          serviceId: currentPayment.order.serviceId,
          serviceName: currentPayment.order.serviceName,
          link: currentPayment.order.link,
          quantity: currentPayment.order.quantity
        }],
        totalAmount: currentPayment.amountInPesewas / 100,
        currency: currentPayment.currency,
        paystackReference: reference,
        status: "paid",
        fulfillmentStatus: "pending",
        createdAt: paidAt
      });
    }
    transaction.update(paymentRef, {
      status: "paid",
      paystackStatus: verified.status,
      paidAt
    });
    return { alreadyProcessed: false, payment: currentPayment };
  });

  if (result.payment.type === "order") {
    await submitSmmOrder(reference);
  }
  if (result.payment.type === "wallet_deposit") {
    const walletSnapshot = await db.collection("wallets").doc(result.payment.userId).get();
    return {
      type: "wallet_deposit",
      alreadyProcessed: result.alreadyProcessed,
      balance: Number(walletSnapshot.data().balance)
    };
  }

  const orderSnapshot = await db.collection("orders").doc(reference).get();
  return {
    type: "order",
    alreadyProcessed: result.alreadyProcessed,
    status: orderSnapshot.data().status,
    fulfillmentStatus: orderSnapshot.data().fulfillmentStatus,
    providerOrderId: orderSnapshot.data().providerOrderId || null
  };
}

const jsonParser = express.json({ limit: "30kb" });

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.post(
  "/api/paystack/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  async (req, res) => {
    const signature = req.get("x-paystack-signature");
    if (!verifyPaystackSignature(req.body, signature, process.env.PAYSTACK_SECRET_KEY)) {
      res.status(401).send("Invalid webhook signature.");
      return;
    }

    let event;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      res.status(400).send("Invalid webhook payload.");
      return;
    }
    if (event.event !== "charge.success" || !event.data?.reference) {
      res.sendStatus(200);
      return;
    }

    try {
      await processSuccessfulPayment(event.data.reference);
      res.sendStatus(200);
    } catch (error) {
      console.error("Paystack webhook processing failed.", error);
      res.status(500).send("Webhook processing failed.");
    }
  }
);

app.use(jsonParser);
app.post("/api/payments/initialize", authenticate, async (req, res) => {
  try {
    await initializePayment(req, res);
  } catch (error) {
    console.error("Payment initialization failed.", error);
    res.status(500).json({ error: "Could not initialize payment. Please try again." });
  }
});

app.post("/api/payments/verify", authenticate, async (req, res) => {
  const reference = String(req.body?.reference || "");
  if (!/^SBG_[0-9a-f-]{36}$/i.test(reference)) {
    res.status(400).json({ error: "The Paystack reference is invalid." });
    return;
  }

  try {
    const result = await processSuccessfulPayment(reference, req.user.uid);
    res.json(result);
  } catch (error) {
    console.error("Payment verification failed.", error);
    const status = error.message.includes("different account") ? 403 : 400;
    res.status(status).json({ error: error.message || "Payment could not be verified." });
  }
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error.message.includes("origin is not allowed")) {
    res.status(403).json({ error: error.message });
    return;
  }
  console.error("Unhandled server error.", error);
  res.status(500).json({ error: "An unexpected server error occurred." });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => {
    console.log(`Social Boost payment API listening on port ${port}.`);
  });
}

module.exports = { app, processSuccessfulPayment };
