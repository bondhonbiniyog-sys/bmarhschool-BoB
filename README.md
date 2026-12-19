# School Management System (Firebase + Cloudflare Pages)

Bilingual (Bangla & English) Single-School Management System powered by React, Vite, Tailwind CSS, **Firebase Authentication** (Google + Email/Password), and **Cloud Firestore**.

## Quick Setup (Manual Firebase)

1. Copy `.env.example` to `.env.local` and fill in your Firebase Web App values (`VITE_FIREBASE_*`).
2. Follow `CLOUDFLARE_DEPLOY.md` to:
   - Create your Firebase project & Firestore database `(default)`
   - Paste and publish `firestore.rules`
   - Enable **Google** and **Email/Password** in Firebase Auth
   - Add your Cloudflare Pages domain (`*.pages.dev`) to Authorized domains
   - Configure `VITE_FIREBASE_*` environment variables on Cloudflare Pages
3. Run `npm run build` for production builds (`dist/`).

No demo login buttons or pre-seeded mock records are included; the portal starts cleanly with real Firestore data.
