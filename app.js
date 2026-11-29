  import { signInWithPopup, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
    import {
      collection,
      doc,
      getDoc,
      onSnapshot,
      runTransaction,
      serverTimestamp
    } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js";
    import { auth, db, provider } from "./firebase-client.js";
    let currentUser = null;
    let stopWalletListener = null;

    const authArea = document.getElementById("auth-area");
    const walletBalance = document.getElementById("walletBalance");
    const walletStatus = document.getElementById("walletStatus");
    const orderStatus = document.getElementById("orderStatus");
    const topUpWalletBtn = document.getElementById("topUpWalletBtn");
    const walletCard = document.getElementById("walletCard");

    onAuthStateChanged(auth, (user) => {
      currentUser = user;
      if (stopWalletListener) {
        stopWalletListener();
        stopWalletListener = null;
      }

      if (user) {
        authArea.innerHTML = `
          <span style="font-size:0.85rem; margin-right:8px;">Hi, ${user.displayName.split(" ")[0]}</span>
          <button id="logoutBtn" class="btn btn-google">Logout</button>
        `;
        document.getElementById("logoutBtn").onclick = () => signOut(auth);
        walletStatus.textContent = "";
        stopWalletListener = onSnapshot(doc(db, "wallets", user.uid), (snapshot) => {
          const balance = snapshot.exists() ? Number(snapshot.data().balance) : 0;
          if (!Number.isFinite(balance) || balance < 0) {
            walletBalance.textContent = "Unavailable";
            walletStatus.textContent = "Could not read the wallet balance.";
            return;
          }
          walletBalance.textContent = `GHC ${balance.toFixed(2)}`;
        }, (error) => {
          console.error("Unable to load wallet balance.", error);
          walletBalance.textContent = "Unavailable";
          walletStatus.textContent = "Could not load your wallet. Please refresh.";
        });
      } else {
        authArea.innerHTML = `<button id="googleLoginBtn" class="btn btn-google">Sign in with Google</button>`;
        document.getElementById("googleLoginBtn").onclick = () => signInWithPopup(auth, provider);
        walletBalance.textContent = "GHC 0.00";
        walletStatus.textContent = "Sign in to view and fund your wallet.";
      }
    });

    // Flyer Pricing Table (Rate per 1,000)
    const services = {
      tiktok: [
        { name: "1K TikTok Followers - GHC 120", rate: 120, serviceId: 101 },
        { name: "1K TikTok Views - GHC 10", rate: 10, serviceId: 102 },
        { name: "1K TikTok Likes - GHC 15", rate: 15, serviceId: 103 }
      ],
      instagram: [
        { name: "1K Instagram Followers - GHC 80", rate: 80, serviceId: 201 },
        { name: "1K Instagram Views - GHC 10", rate: 10, serviceId: 202 },
        { name: "1K Instagram Likes - GHC 17", rate: 17, serviceId: 203 }
      ]
    };

    const platformEl = document.getElementById("platform");
    const serviceEl = document.getElementById("service");
    const quantityEl = document.getElementById("quantity");
    const totalPriceEl = document.getElementById("totalPrice");

    function updateServices() {
      const selected = services[platformEl.value];
      serviceEl.innerHTML = selected
        .map((s, idx) => `<option value="${idx}">${s.name}</option>`)
        .join("");
      calculatePrice();
    }

    function calculatePrice() {
      const item = services[platformEl.value][serviceEl.value];
      const qty = parseInt(quantityEl.value) || 0;
      const total = ((qty / 1000) * item.rate).toFixed(2);
      totalPriceEl.textContent = `GHC ${total}`;
      return { item, qty, total };
    }

    platformEl.addEventListener("change", updateServices);
    serviceEl.addEventListener("change", calculatePrice);
    quantityEl.addEventListener("input", calculatePrice);
    updateServices();

    document.getElementById("walletDepositForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!currentUser) {
        walletStatus.textContent = "Sign in before depositing.";
        try {
          await signInWithPopup(auth, provider);
        } catch (error) {
          console.error("Google sign-in failed.", error);
          walletStatus.textContent = "Could not sign in. Please try again.";
        }
        return;
      }

      const amount = Number(document.getElementById("depositAmount").value);
      if (!Number.isFinite(amount) || amount < 5) {
        walletStatus.textContent = "Minimum wallet deposit is GHC 5.00.";
        return;
      }

      sessionStorage.setItem("pendingWalletDeposit", JSON.stringify({
        email: currentUser.email,
        amount: Math.round(amount * 100) / 100
      }));
      window.location.href = "payment.html";
    });

    topUpWalletBtn.addEventListener("click", () => {
      walletCard.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("depositAmount").focus({ preventScroll: true });
    });

    document.getElementById("orderForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      orderStatus.textContent = "";
      orderStatus.style.color = "";
      topUpWalletBtn.hidden = true;

      let user = auth.currentUser;
      if (!user) {
        try {
          const signInResult = await signInWithPopup(auth, provider);
          user = signInResult.user;
        } catch (error) {
          console.error("Google sign-in failed.", error);
          orderStatus.textContent = "Please sign in with Google before placing an order.";
          return;
        }
      }

      const { item, qty } = calculatePrice();
      const submitButton = document.querySelector("#orderForm button[type='submit']");
      const originalLabel = submitButton.textContent;
      submitButton.disabled = true;
      submitButton.textContent = "Placing order...";

      try {
        const totalAmount = (item.rate * qty) / 1000;
        const walletRef = doc(db, "wallets", user.uid);
        const walletSnapshot = await getDoc(walletRef);
        const currentBalance = walletSnapshot.exists()
          ? Number(walletSnapshot.data().balance)
          : 0;

        if (!Number.isFinite(currentBalance) || currentBalance < 0) {
          throw new Error("Your wallet balance could not be read. Please try again.");
        }
        if (currentBalance < totalAmount) {
          orderStatus.style.color = "#dc2626";
          orderStatus.textContent = `Insufficient balance, please top up. You need GHC ${totalAmount.toFixed(2)} but have GHC ${currentBalance.toFixed(2)}.`;
          topUpWalletBtn.hidden = false;
          return;
        }

        const targetUrl = new URL(document.getElementById("link").value);
        const orderRef = doc(collection(db, "orders"));
        const transactionResult = await runTransaction(db, async (transaction) => {
          const latestWalletSnapshot = await transaction.get(walletRef);
          const latestBalance = latestWalletSnapshot.exists()
            ? Number(latestWalletSnapshot.data().balance)
            : 0;

          if (!Number.isFinite(latestBalance) || latestBalance < 0) {
            throw new Error("Your wallet balance is invalid.");
          }
          if (latestBalance < totalAmount) {
            return { insufficient: true, balance: latestBalance };
          }

          const newBalance = latestBalance - totalAmount;
          transaction.update(walletRef, {
            balance: newBalance,
            lastOrderId: orderRef.id,
            updatedAt: serverTimestamp()
          });
          transaction.set(orderRef, {
            userId: user.uid,
            userEmail: user.email,
            items: [{
              platform: platformEl.value.toUpperCase(),
              serviceId: item.serviceId,
              serviceName: item.name,
              unitRateGhs: item.rate,
              link: targetUrl.toString(),
              quantity: qty
            }],
            totalAmount,
            currency: "GHS",
            paymentMethod: "wallet",
            status: "pending",
            createdAt: serverTimestamp()
          });

          return { insufficient: false, balance: newBalance };
        });

        if (transactionResult.insufficient) {
          const balance = transactionResult.balance;
          orderStatus.style.color = "#dc2626";
          orderStatus.textContent = `Insufficient balance, please top up. You need GHC ${totalAmount.toFixed(2)} but have GHC ${balance.toFixed(2)}.`;
          topUpWalletBtn.hidden = false;
          return;
        }

        const newBalance = transactionResult.balance;
        walletBalance.textContent = `GHC ${newBalance.toFixed(2)}`;
        walletStatus.textContent = "Wallet balance updated.";
        orderStatus.style.color = "#16a34a";
        orderStatus.textContent = `Order placed successfully. New balance: GHC ${newBalance.toFixed(2)}.`;
      } catch (error) {
        console.log("Wallet order placement failed:", error);
        orderStatus.style.color = "#dc2626";
        orderStatus.textContent = error.message || "Could not place the order. Please try again.";
      } finally {
        submitButton.disabled = false;
        submitButton.textContent = originalLabel;
      }
    });