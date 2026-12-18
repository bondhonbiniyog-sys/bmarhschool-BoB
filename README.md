# School Management System (Bilingual BN / EN)

A single-school management web application built with React, Vite, TypeScript, Tailwind CSS, Firebase (Authentication + Firestore + FCM Cloud Messaging), Cloudinary media uploads, and static Cloudflare Pages hosting.

## Features

- Public School Portal (hero banners, notices, teacher & staff directory, public digital library)
- Role-based Workspace (Super Admin, School Admin, Head Teacher, Teacher, Accountant, Receptionist, Student, Parent, Scanner)
- Pure Firebase Authentication login (Email/Password & Google Sign-In)
- All school data stored directly in Firebase Firestore with role-based security rules
- QR Code Attendance Scanner with offline IndexedDB queue and automatic Firestore sync on reconnect
- Daily Subject Evaluation, Exams & Marksheets, Student Fees & Cashbook Ledger
- In-app Central Messenger, Facebook Messenger link support, and Firebase Cloud Messaging (FCM) Web Push notifications
- Direct Cloudinary upload for photos, banners, notices, and library assets

## Hosting (Static Cloudflare Pages)

See [CLOUDFLARE_DEPLOY.md](./CLOUDFLARE_DEPLOY.md) for deployment instructions.

- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Required Build Env Vars:** `FIREBASE_CONFIG_JSON` (or `VITE_FIREBASE_*`), `VITE_SUPER_ADMIN_EMAIL`, `VITE_CLOUDINARY_CLOUD_NAME`, `VITE_CLOUDINARY_UPLOAD_PRESET`, `VITE_FIREBASE_VAPID_KEY`
