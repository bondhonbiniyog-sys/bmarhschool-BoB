# GitHub → Cloudflare Pages Static Hosting Deployment Guide

This application is a **pure Firebase + Cloudinary + FCM Web App** hosted statically on **Cloudflare Pages** (`npm run build` → `dist/`). There is **no Cloudflare KV** and **no Cloudflare Pages Functions**.

---

## Architecture Summary

- **Authentication**: Firebase Authentication (Email/Password and Google Sign-In)
- **Database**: Firebase Firestore (real-time security-rules-protected collections)
- **QR Attendance**: Offline-first IndexedDB queue with automatic Firestore batch sync when internet returns
- **Push Notifications**: Firebase Cloud Messaging (FCM Web Push via `firebase-messaging-sw.js`)
- **Media & Images**: Cloudinary direct client-side uploads (unsigned upload preset)
- **Hosting**: Cloudflare Pages static asset hosting (`dist/`)

---

## Step 1: Download & Push to GitHub

1. Download or clone this repository.
2. Push your files to your GitHub repository (`main` branch). Make sure NOT to commit `node_modules/`, `dist/`, or `.env`.

## Step 2: Configure Firebase Console

1. **Authentication → Sign-in method**:
   - Enable **Email/Password** (used for Super Admin, Teachers, Staff, Students, and Guardians).
   - Optionally enable **Google** Sign-In.
2. **Authentication → Users → Add user**:
   - Create the Primary Super Admin user using the exact email you will set in `VITE_SUPER_ADMIN_EMAIL` (e.g., `superadmin@yourschool.com`).
3. **Authentication → Settings → Authorized domains**:
   - Add your Cloudflare Pages domain (e.g., `your-app.pages.dev` and any custom domain).
4. **Firestore Database → Rules**:
   - Copy the contents of `firestore.rules` from this repository and click **Publish**.
5. **Cloud Messaging (Web Push)**:
   - In **Project Settings → Cloud Messaging → Web Push certificates**, generate a **Key pair (VAPID key)** for FCM notifications.

## Step 3: Configure Cloudinary (Unsigned Upload)

1. Log in to **Cloudinary Console → Settings → Upload → Upload presets**.
2. Create an **Unsigned** upload preset and note the **Cloud Name** and **Upload Preset Name**.
3. You can configure these in Cloudflare Pages build environment variables or inside the app under **Settings → System & Integrations**.

## Step 4: Deploy Static Site on Cloudflare Pages

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Select your repository and configure Build Settings:
   - **Production branch**: `main`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. Under **Settings → Variables and Secrets** (Build variables), add:
   - `FIREBASE_CONFIG_JSON` (or individual `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`)
   - `VITE_SUPER_ADMIN_EMAIL` (exact Firebase Auth email for Primary Super Admin)
   - `VITE_CLOUDINARY_CLOUD_NAME`
   - `VITE_CLOUDINARY_UPLOAD_PRESET`
   - `VITE_FIREBASE_VAPID_KEY` (FCM Web Push VAPID public key)
4. Click **Save and Deploy**.

## Step 5: Verify Live Deployment

1. Open your live `.pages.dev` URL.
2. Click **Portal Login**, sign in with your Super Admin Firebase Authentication email/username and password.
3. Verify Firestore sync, Cloudinary photo upload, QR Scanner offline queue/sync, and FCM notification permission under **Settings**.
