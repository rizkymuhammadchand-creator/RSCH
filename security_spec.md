# Security Specification & Threat Model

## 1. Data Invariants
1. **Verified Authentication**: No user may read or write operational collections (`reports`, `vehicles`, `loginLogs`) without a verified Firebase Auth identity (`request.auth != null && request.auth.token.email_verified == true`) and an active `users/{uid}` document with `status == 'approved'`.
2. **Deleted Account Revocation**: A user whose `users/{uid}` document has `status == 'deleted'` or `status == 'rejected'` loses all access immediately and cannot overwrite their own `status` or `role` to regain access.
3. **Role Segregation (RBAC)**:
   - `viewer`: Read-only access to `reports`, `vehicles` (count), own `users/{uid}` profile, and `settings/appearance`. Cannot create, update, or delete reports or vehicles.
   - `qc`: Can read/create/update `reports` and `vehicles`. Cannot delete `reports`, `vehicles`, `users`, or `loginLogs`, and cannot modify `settings/appearance`.
   - `admin`: Full access to all collections including account management (`users`, `invites`), deleting any data, viewing `loginLogs`, and updating `settings/appearance`.
4. **No Self-Role Escalation**: Non-admin users cannot set `role: 'admin'` or `status: 'approved'` during creation unless matching the bootstrap admin email (`rizkymuhammadchand@gmail.com`) or an existing valid `invites/{inviteId}` document. During updates, non-admins can only update `nama`, `username`, `photoUrl`, `passwordHash`, `passwordSalt`, and `updatedAt` on their own `users/{uid}` document.
5. **PII Isolation**: User documents (`users/{uid}`) and login audit logs (`loginLogs/{logId}`) contain emails and location data. `users/{uid}` `get` is restricted to `isOwner(uid) || isAdmin()`, and `list` is restricted to `isAdmin()`. `loginLogs` `read` is restricted to `isAdmin()`.
6. **Temporal Integrity & Bounded Arrays**: All `createdAt` and `updatedAt` timestamps must match `request.time`. `reports.items` is strictly bounded to `<= 200` items.

## 2. The "Dirty Dozen" Attack Payloads
1. **Self-Admin Escalation on Registration**: Unprivileged user creates `users/{uid}` with `{ role: 'admin', status: 'approved' }`. -> **Expected: PERMISSION_DENIED**
2. **Deleted User Re-Activation**: Deleted user updates `users/{uid}` with `{ status: 'approved' }`. -> **Expected: PERMISSION_DENIED**
3. **Viewer Report Tampering**: `viewer` user attempts to create or update `reports/{id}`. -> **Expected: PERMISSION_DENIED**
4. **QC Unauthorized Deletion**: `qc` user attempts to delete `reports/{id}` or `vehicles/{id}`. -> **Expected: PERMISSION_DENIED**
5. **Shadow Field Injection**: `qc` user creates `reports/{id}` with an extra undocumented field `{ isVerified: true }`. -> **Expected: PERMISSION_DENIED**
6. **Unverified Email Spoofing**: User with `email: 'rizkymuhammadchand@gmail.com'` and `email_verified: false` tries to create admin profile. -> **Expected: PERMISSION_DENIED**
7. **ID Poisoning**: User writes to `/reports/<1500-char-invalid-id>` or `/reports/bad$id`. -> **Expected: PERMISSION_DENIED**
8. **PII Scrape (`users` list)**: Non-admin `qc` or `viewer` calls `list` on `/users`. -> **Expected: PERMISSION_DENIED**
9. **Login Location Snooping**: Non-admin `qc` or `viewer` reads `/loginLogs`. -> **Expected: PERMISSION_DENIED**
10. **Forged Login Log Identity**: User creates `loginLogs/{id}` with `uid` set to another user's UID. -> **Expected: PERMISSION_DENIED**
11. **Timestamp Forgery**: User creates `reports/{id}` with backdated `createdAt` not equal to `request.time`. -> **Expected: PERMISSION_DENIED**
12. **QC Branding Hijack**: Non-admin `qc` attempts to update `/settings/appearance`. -> **Expected: PERMISSION_DENIED**
