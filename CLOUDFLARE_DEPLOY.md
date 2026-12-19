# Manual Firebase Setup + GitHub → Cloudflare Pages Deployment Guide

This app connects directly to **your own Firebase project** (Authentication + Cloud Firestore) and deploys as a static React + Vite SPA to **Cloudflare Pages**. No quick demo accounts or secrets are committed to GitHub.

## Step 1: Manual Firebase Console Setup

1. Open [Firebase Console](https://console.firebase.google.com/) and create a **new project**.
2. Go to **Project settings → Your apps → Web (`</>`)**, register a web app, and copy the Firebase config values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`, `measurementId`).
3. Go to **Build → Firestore Database → Create database** (use database ID `(default)` in your preferred region).
4. Go to **Build → Firestore Database → Rules**, copy the entire contents of `firestore.rules` from this repository, paste it there, and click **Publish**.
   - Before sharing broadly, review `firestore.rules` and confirm the bootstrapped super admin email matches your `VITE_SUPER_ADMIN_EMAIL` (currently `bondhon.biniyog@gmail.com`).
5. Go to **Build → Authentication → Sign-in method** and enable:
   - **Google**
   - **Email/Password**

## Step 2: Push to GitHub & Deploy on Cloudflare Pages

1. Commit and push all files to your GitHub repository (`main` branch).
2. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
3. Select your repository and configure Build Settings:
   - **Production branch**: `main`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Open **Settings → Environment variables** (Production & Preview) and add:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_MEASUREMENT_ID` *(optional)*
   - `VITE_FIREBASE_DATABASE_ID` = `(default)`
   - `VITE_SUPER_ADMIN_EMAIL` = `bondhon.biniyog@gmail.com`
   - `VITE_CLOUDINARY_CLOUD_NAME` *(optional, for image/PDF uploads)*
   - `VITE_CLOUDINARY_UPLOAD_PRESET` *(optional, unsigned upload preset)*
5. Click **Save and Deploy** (or **Retry deployment** after adding variables).

## Step 3: Authorize Cloudflare Domain in Firebase Auth

1. Copy your live Cloudflare Pages URL (e.g., `your-app.pages.dev`) and any custom domain.
2. Go to **Firebase Console → Authentication → Settings → Authorized domains → Add domain**.
3. Add the domain (without `https://`). Google Sign-In popups will now work in production.

## Step 4: First Admin Login

Sign in using **Google** with your verified super admin email (`bondhon.biniyog@gmail.com`). The app starts cleanly with empty real Firestore data—use Settings and Students/Teachers modules to add your school's profile, classes, banners, notices, and users.
