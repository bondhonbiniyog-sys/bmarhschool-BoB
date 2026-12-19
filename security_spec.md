# Security Specification & Invariants

## Core Data Invariants
1. **Default Deny**: Any unmatched path is strictly denied (`allow read, write: if false`).
2. **Verified Identity**: Write operations require a signed-in user; privileged role checks require `request.auth.token.email_verified == true` for the bootstrapped super admin email (`bondhon.biniyog@gmail.com`) or a verified role document in `users/{uid}`.
3. **No Self-Role Escalation**: A non-admin creating or updating their own `users/{uid}` document can never set `role` to anything other than `'student'` or modify `isPrimarySuperAdmin` / `accountStatus`.
4. **PII Isolation**: Private student/teacher records, fees, finance ledger, and audit logs are strictly gated by role (`isStaff()`, `isAccountant()`, `isHead()`, `isAdmin()`) or record ownership (`ownerUid` / `parentUid`).
5. **Path Poisoning & Size Caps**: Single-document operations validate `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars). Text/list writes enforce bounded sizes.
6. **Resource-Scoped List Queries**: Non-staff `list` queries on private collections enforce `resource.data.ownerUid == request.auth.uid`, `resource.data.parentUid == request.auth.uid`, or `request.auth.uid in resource.data.recipientUids` / `participantUids`.

## Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated write to `/school_settings/main`.
2. Unverified spoofed email claiming `bondhon.biniyog@gmail.com` with `email_verified: false`.
3. Student self-updating `/users/{uid}` with `{ role: "super_admin" }`.
4. Student setting `{ isPrimarySuperAdmin: true }` on profile creation.
5. Student reading `/students/{otherStudentId}` belonging to another UID.
6. Student listing `/finance_ledger` without accountant/head role.
7. Parent writing `/exam_marks/{markId}` with `{ published: true }`.
8. Unauthenticated read of `/students/{id}` containing guardian phone PII.
9. Injecting a 200+ char invalid document ID (`../bad id!`) on `/notices/{id}`.
10. Sending a `/messenger_messages/{id}` with `senderUid` spoofed to another user.
11. Reading another user's `/notification_preferences/{otherUid}`.
12. Deleting `/audit_logs/{id}` as a teacher or student.
