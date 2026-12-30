import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";

// Public Firebase web configuration; never add service-account credentials here.
const firebaseConfig = {
  apiKey: "AIzaSyD3xuC07NZ26sBIycBU6d_ndatznotO97o",
  authDomain: "lumen-network-cb42e.firebaseapp.com",
  projectId: "lumen-network-cb42e",
  storageBucket: "lumen-network-cb42e.firebasestorage.app",
  messagingSenderId: "395813674878",
  appId: "1:395813674878:web:2cca6bfea83713f9379d2f"
};
export const app = initializeApp(firebaseConfig);
