# GitHub → Cloudflare Pages Static Hosting Deployment Guide

This application is a **pure static React + Vite SPA** hosted on **Cloudflare Pages** (`npm run build` → `dist/`). It runs in local in-memory mode with zero external database or auth configuration required.

## Deployment Steps

1. Push your repository to GitHub (`main` branch).
2. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
3. Select your repository and configure Build Settings:
   - **Production branch**: `main`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. *(Optional)* Add `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET` under build variables if you want direct Cloudinary uploads instead of local previews.
5. Click **Save and Deploy**.

## Demo Login

All pre-seeded role accounts (`superadmin`, `schooladmin`, `headteacher`, `teacher1`, `staff1`, `accountant1`, `receptionist1`, `student1`, `parent1`, `scanner1`) use password `123456`. Data resets cleanly to demo defaults when the browser page is refreshed.
