
import { onAuthStateChanged, signInWithPopup } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
import { auth, provider } from "./firebase-client.js";
import { apiRequest } from "./api-client.js";

const summaryEl = document.getElementById("summary");
const statusMsg = document.getElementById("statusMsg");
const payNowBtn = document.getElementById("payNowBtn");
const verifyBtn = document.getElementById("verifyBtn");
const signInBtn = document.getElementById("signInBtn");
const query = new URLSearchParams(window.location.search);
const paymentReference = query.get("reference") || query.get("trxref");

let walletDeposit = null;
let currentUser = null;
let verificationStarted = false;

try {
  const storedDeposit = sessionStorage.getItem("pendingWalletDeposit");
  walletDeposit = storedDeposit ? JSON.parse(storedDeposit) : null;
} catch (error) {
  console.error("Unable to read pending payment.", error);
}

function showMessage(message, color) {
  statusMsg.textContent = message;
  statusMsg.style.color = color || "";
}

function addSummaryRow(label, value) {
  const row = document.createElement("p");
  const labelEl = document.createElement("strong");
  labelEl.textContent = `${label}: `;
  row.append(labelEl, document.createTextNode(String(value)));
  summaryEl.appendChild(row);
}

function renderWalletDeposit(deposit) {
  summaryEl.replaceChildren();
  addSummaryRow("Account Email", deposit.email || currentUser?.email || "");
  addSummaryRow("Payment", "Wallet deposit");

  const priceBox = document.createElement("div");
  priceBox.className = "price-box";
  const label = document.createElement("span");
  label.textContent = "Deposit amount:";
  const amount = document.createElement("span");
  amount.textContent = `GHC ${Number(deposit.amount).toFixed(2)}`;
  priceBox.append(label, amount);
  summaryEl.appendChild(priceBox);
}

async function startPayment() {
  if (!currentUser) {
    showMessage("Sign in with Google before paying.", "#dc2626");
    return;
  }

  if (!walletDeposit) {
    showMessage("Paystack is only available for wallet top-ups.", "#dc2626");
    return;
  }

  payNowBtn.disabled = true;
  showMessage("Connecting securely to Paystack...", "");
  try {
    const result = await apiRequest(auth, "/api/payments/initialize", {
      type: "wallet_deposit",
      amountGhs: walletDeposit.amount
    });
    if (!result.authorizationUrl || !result.authorizationUrl.startsWith("https://")) {
      throw new Error("The payment server returned an invalid checkout URL.");
    }
    window.location.assign(result.authorizationUrl);
  } catch (error) {
    console.error("Unable to start Paystack checkout.", error);
    showMessage(error.message || "Could not start checkout. Please try again.", "#dc2626");
    payNowBtn.disabled = false;
  }
}

async function verifyPayment() {
  if (!currentUser || !paymentReference || verificationStarted) {
    return;
  }

  verificationStarted = true;
  verifyBtn.disabled = true;
  showMessage("Verifying your payment with Paystack...", "");
  try {
    const result = await apiRequest(auth, "/api/payments/verify", {
      reference: paymentReference
    });

    if (result.type === "wallet_deposit") {
      sessionStorage.removeItem("pendingWalletDeposit");
      showMessage(`Payment verified. Your wallet balance is GHC ${Number(result.balance).toFixed(2)}.`, "#16a34a");
    } else {
      sessionStorage.removeItem("pendingOrder");
      if (result.fulfillmentStatus === "submitted") {
        showMessage(`Payment verified and your order was submitted. Provider order: ${result.providerOrderId}.`, "#16a34a");
      } else if (result.fulfillmentStatus === "configuration_required") {
        showMessage("Payment verified. Order fulfillment needs server configuration; contact support with your reference.", "#b45309");
      } else if (result.fulfillmentStatus === "failed") {
        showMessage("Payment verified, but automatic order delivery failed. Contact support with your payment reference.", "#dc2626");
      } else {
        showMessage("Payment verified. Your order is being processed.", "#16a34a");
      }
    }
    payNowBtn.hidden = true;
    verifyBtn.hidden = true;
  } catch (error) {
    console.error("Payment verification failed.", error);
    showMessage(error.message || "Payment verification failed. Retry in a moment.", "#dc2626");
    verifyBtn.disabled = false;
  } finally {
    verificationStarted = false;
  }
}

if (walletDeposit) {
  renderWalletDeposit(walletDeposit);
  payNowBtn.textContent = "Deposit with MoMo / Card";
} else if (!paymentReference) {
  window.location.replace("index.html");
}

payNowBtn.addEventListener("click", startPayment);
verifyBtn.addEventListener("click", verifyPayment);
signInBtn.addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    console.error("Google sign-in failed.", error);
    showMessage("Could not sign in. Please try again.", "#dc2626");
  }
});

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  signInBtn.hidden = Boolean(user);

  if (paymentReference) {
    payNowBtn.hidden = true;
    verifyBtn.hidden = !user;
    if (user) {
      verifyPayment();
    } else {
      showMessage("Sign in with the purchasing account to verify your payment.", "");
    }
    return;
  }

  payNowBtn.disabled = !user || !walletDeposit;
  if (!user) {
    showMessage("Sign in with Google before paying.", "");
  } else {
    showMessage("", "");
  }
});
