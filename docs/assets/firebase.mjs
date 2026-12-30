import { app } from "./firebase-app.mjs";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
export { app };
export const auth = getAuth(app);
export const db = getFirestore(app);
