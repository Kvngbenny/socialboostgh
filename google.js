// auth.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js";
import { 
  getAuth, 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut 
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";

// PASTE YOUR REAL KEYS FROM STEP 3 HERE
const firebaseConfig = {
  apiKey: "AIzaSyYourRealApiKeyHere",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.firebasestorage.app",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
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