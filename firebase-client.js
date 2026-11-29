import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-analytics.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDEwDKMc_LMAps8oX1hs-8OozmrKuKg2Fk",
  authDomain: "social-media-boosting-2471b.firebaseapp.com",
  projectId: "social-media-boosting-2471b",
  storageBucket: "social-media-boosting-2471b.firebasestorage.app",
  messagingSenderId: "558769153898",
  appId: "1:558769153898:web:158b49f141f9cb89572713",
  measurementId: "G-VH2MEQYF7N"
};

export const app = initializeApp(firebaseConfig);
getAnalytics(app);
export const auth = getAuth(app);
export const provider = new GoogleAuthProvider();
export const db = getFirestore(app);
