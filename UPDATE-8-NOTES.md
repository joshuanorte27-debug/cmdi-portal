# Update 8

## What changed
- Staff dashboard: Activity Log (audit trail) at the bottom, with a filter and "Show older activity".
- Announcements: start and end date/time (no past dates), optional image, Live / Scheduled / Ended filters.
  Students are notified when an announcement goes live, and it disappears after the end date.
- Student home: live school announcements appear at the top right after sign-in.
- Reports: students and teachers can edit their own report while it is open; staff can correct the type and title.
- Super admin: new "Data Mining" panel (k-means clustering of the enrollment-burden answers; upload the Google Forms CSV).

## Files
New:      supabase/schema_patch_08_audit_announcements_reports.sql
          src/components/AuditTrail.tsx
          src/lib/mining.ts
          src/pages/DataMiningAdmin.tsx
Changed:  src/App.tsx
          src/lib/reports.ts
          src/pages/Announcements.tsx
          src/pages/MyReports.tsx
          src/pages/StaffDashboard.tsx
          src/pages/StaffReports.tsx

## Order
1. Run supabase/schema_patch_08_audit_announcements_reports.sql in the Supabase SQL Editor (once).
2. Then deploy the code (push to GitHub, or `npx vercel --prod`).
