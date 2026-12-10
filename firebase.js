import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

// Public Firebase web configuration. Access is protected by Firebase Auth and Firestore Rules.
const firebaseConfig = {
  apiKey: "AIzaSyDXo5WsSQHt4rMlDytqGhO04uYkn65wzvE",
  authDomain: "aplumeriapanel.firebaseapp.com",
  projectId: "aplumeriapanel",
  storageBucket: "aplumeriapanel.firebasestorage.app",
  messagingSenderId: "618434638450",
  appId: "1:618434638450:web:03cbc289f31c95181788eb",
  measurementId: "G-DQE4SMSKSP"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp
};
