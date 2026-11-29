// auth.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js";
import { 
  getAuth, 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut 
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyDEwDKMc_LMAps8oX1hs-8OozmrKuKg2Fk",
  authDomain: "social-media-boosting-2471b.firebaseapp.com",
  projectId: "social-media-boosting-2471b",
  storageBucket: "social-media-boosting-2471b.firebasestorage.app",
  messagingSenderId: "558769153898",
  appId: "1:558769153898:web:158b49f141f9cb89572713",
  measurementId: "G-VH2MEQYF7N"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

// Forces Google to always show the account picker
provider.setCustomParameters({ prompt: "select_account" });

export let currentUser = null;

export function initAuth(onUserChange) {
  onAuthStateChanged(auth, (user) => {
    currentUser = user;
    onUserChange(user);
  });
}

export async function loginWithGoogle() {
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (error) {
    console.error("Google Sign-In Error:", error.code, error.message);
    alert("Sign-in failed: " + error.message);
    return null;
  }
}

export async function logoutUser() {
  await signOut(auth);
}