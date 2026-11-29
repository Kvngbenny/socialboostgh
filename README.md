# Social Boost GH payment setup

The website remains static. Paystack wallet top-ups and payment verification go through the Express API; wallet-funded orders use a Firestore client transaction that atomically deducts funds and creates the order. Firestore rules restrict orders to catalog-priced purchases funded by the same transaction. If funds are insufficient, nothing is written and the page offers a top-up action. Paystack is only used for wallet deposits. The browser never receives the Paystack secret key or the SMM API key.

## Run locally

1. Install Node.js 22 or newer, then run `npm install`.
2. Copy `.env.example` to `%LOCALAPPDATA%\SocialBoostGH\.env`. Use a Paystack **test secret key** while testing. Keeping this file outside a OneDrive-synced project folder helps protect its secrets.
3. Save the Firebase service-account key outside the project folder, for example as `%LOCALAPPDATA%\SocialBoostGH\firebase-service-account.json`, and set `FIREBASE_SERVICE_ACCOUNT_PATH` in that `.env` file to its full path.
4. Set `PAYSTACK_CALLBACK_URL` to `http://127.0.0.1:5500/payment.html` and set `ALLOWED_ORIGINS` to the exact origin used by Live Server.
5. Add `127.0.0.1`, `localhost`, and your GitHub Pages domain to Firebase Authentication's authorized domains.
6. Start the API with `npm start`, then serve this folder on `http://127.0.0.1:5500` using VS Code Live Server.

The browser uses `http://127.0.0.1:3000` for the local API. The server health check is `/api/health`.

## Configure order fulfillment

Set `SMM_API_KEY` in the server environment and configure `SMM_SERVICE_MAP` with the actual SMM Ghana service IDs for the site's local catalog IDs, for example:

```text
SMM_SERVICE_MAP={"101":"provider-id-for-tiktok-followers","102":"provider-id-for-tiktok-views"}
```

Do not guess provider IDs. If a mapping or API key is missing, a verified payment is saved and the paid order is marked as needing fulfillment configuration rather than sending an incorrect order.

## Deploy

GitHub Pages cannot run Node.js. Deploy `server.js` to a Node host and set its environment variables there, including the Paystack secret, Firebase service-account JSON, callback URL, allowed website origins, and SMM credentials. Update `PRODUCTION_API_URL` in `api-client.js` to the deployed API origin. Set the Paystack webhook URL to `https://YOUR-API-HOST/api/paystack/webhook`.

Publish `firestore.rules` in Firebase Console. Users can read their own wallet and orders and place catalog-priced orders only through an atomic wallet deduction. Only the trusted server can credit deposits or write payment results.

The previously shared live Paystack secret should be revoked and replaced. Put the replacement only in the server's `.env` or deployment secret store; never in frontend files or GitHub.
