# School Management System (Bilingual BN / EN)

A single-school management web application built with React, Vite, TypeScript, and Tailwind CSS. It runs purely in browser memory using pre-seeded demo data and local username/password authentication (changes reset on page refresh).

## Features

- Public School Portal (hero banners, notices, teacher & staff directory, public digital library)
- Role-based Workspace (Super Admin, School Admin, Head Teacher, Teacher, Staff, Accountant, Receptionist, Student, Parent, Scanner)
- Local username & password login (no external authentication service required; demo password: `123456`)
- QR Code Attendance Scanner with offline queue support
- Daily Subject Evaluation, Exams & Marksheets, Student Fees & Cashbook Ledger
- In-app Central Messenger and simulated push notification alerts
- Optional Cloudinary unsigned image/PDF upload (defaults to local preview Data-URLs / Object-URLs)
- JSON/ZIP Backup Export & Restore

## Demo Accounts (Password: `123456`)

- `superadmin` — Super Admin
- `schooladmin` — School Admin
- `headteacher` — Head Teacher
- `teacher1` — Teacher
- `staff1` — Staff
- `accountant1` — Accountant
- `receptionist1` — Receptionist
- `student1` — Student
- `parent1` — Guardian / Parent
- `scanner1` — QR Scanner Device

## Hosting (Static Cloudflare Pages)

See [CLOUDFLARE_DEPLOY.md](./CLOUDFLARE_DEPLOY.md) for deployment instructions.

- **Build command:** `npm run build`
- **Build output directory:** `dist`
