# Ruchiloka Café — Multi-Branch Architecture, RBAC Matrix & Isolation Model

## 1. Branch Topology
Ruchiloka Café operates on a multi-branch operations architecture (`branches` table in `apps/api/prisma/schema.prisma`):
- **Kukatpally** (`id: 00000000-0000-4000-8000-000000000101`, `slug: kukatpally`, Flagship / Default)
- **Miyapur** (`id: 00000000-0000-4000-8000-000000000102`, `slug: miyapur`)
- New branches can be added from `/admin/branches` (restricted strictly to Super Admin).

All operational data — `staff_members`, `staff_invitations`, `inventory_suppliers`, `inventory_products`, `inventory_batches`, `inventory_purchases`, `inventory_uploads`, `inventory_stock_movements`, `inventory_alerts`, `workshops`, `workshop_registrations`, `workshop_passes`, and `audit_logs` — carry a `branch_id` foreign key.

## 2. Server-Side & Database Branch Isolation
1. **Trusted Session Derivation (`apps/api/src/lib/branchScope.ts`)**:
   - `resolveAuthorizedBranchScope(actor, requestedBranchId)` derives branch scope exclusively from the authenticated server session (`req.currentUser`).
   - **Super Admin** (`isSuperAdmin === true`): can query `All Branches` (`branchId = null`) or filter cleanly to a specific branch.
   - **Non-Super-Admin Branch Staff**: locked unconditionally to `actor.staff.branchId`. Any explicit `?branchId=ALL` or mismatched `?branchId=<other-branch-id>` is rejected immediately with HTTP `403 BRANCH_ACCESS_DENIED`.
2. **Anti-IDOR Single-Record Enforcement**:
   - Single-record endpoints (product detail/edit/adjust/archive, purchase order, supplier, alert, upload, staff update, workshop edit/cancel, registration review/proof) verify `assertRecordBranchAccess(actor, record.branchId)`. Cross-branch ID lookups return generic HTTP `404 NOT_FOUND` so staff cannot probe or infer records in the other branch.
3. **PostgreSQL Row-Level Security (`apps/api/prisma/migrations/20261209000000_multi_branch_workshops_gallery/migration.sql`)**:
   - `runWithRbacContext(actor, fn, branchOverride)` sets `app.actor_role`, `app.is_super_admin`, and `app.branch_id` Postgres session GUCs per transaction.
   - Database RLS policies use `app_branch_matches(branch_id)` to enforce branch isolation even at the SQL layer.

## 3. RBAC Roles & Permissions Matrix
| Role | Slug | Branch Scope | Core Capabilities | Restricted From |
| --- | --- | --- | --- | --- |
| **Owner / Super Admin** | `owner` | All Branches + Switcher | Full access across inventory, branches, staff, roles, workshops, gallery, reports | N/A |
| **Branch Admin** | `admin` | Single Assigned Branch | Manage branch inventory, suppliers, purchases, bulk uploads, alerts, workshops/passes, gallery, branch staff invites | Other branch data, `branches.*`, creating Super Admin, editing `roles.*` |
| **Manager** | `manager` | Single Assigned Branch | Daily inventory stock control, purchases, bulk uploads, alerts, reports, workshops review, customer/menu ops | `branches.*`, `roles.manage`, other branch data |
| **Inventory Staff** | `inventory_staff` | Single Assigned Branch | View inventory, adjust stock (`+`/`-`/count), Excel uploads, purchase receipts (with cost fields hidden unless granted) | Admin settings, branches, staff/roles, financial valuation |
| **Waiter** | `waiter` | Single Assigned Branch | Read-only `/admin/products` ("Menu Availability") + Inventory PDF export (`inventory.view` ONLY) | Edit, delete, add, stock `+`/`-`, purchase orders, alerts, other branch |

## 4. Inventory Exact Search, Starts-With & Category Naming
- Category Group `"Non-Food"` is renamed everywhere to **`Cleaning & Housekeeping`** (`slug: non-food` preserved safely for zero link breakage).
- Product search defaults to **`searchMode=exact`** (`normalizeProductExactMatchKey`: trimmed, collapsed internal whitespace, case-insensitive). Searching `"Milk"` returns ONLY `"Milk"` and excludes `"Cow Milk"`, `"Milkshake"`, `"Milk Powder"`, and `"Almond Milk"`.
- Optional **`Starts With`** toggle + **`A–Z`** alphabet filter strip + **Download Inventory PDF** (`/api/v1/admin/inventory/products/pdf`).

## 5. Pending Client Information Checklist
To enable optional external integrations on live deployment, collect from Ruchiloka management:
1. Official Google Form URL + Google Sheet ID for each published workshop.
2. Google Apps Script deployment using `GOOGLE_FORMS_WEBHOOK_SECRET` (see `GOOGLE_FORMS_INTEGRATION_GUIDE.md`).
3. Live Postmark or Resend sender credentials (`POSTMARK_SERVER_TOKEN` / `RESEND_API_KEY`) for automated PDF Pass emails.
4. *(Optional)* Meta WhatsApp Business Cloud API credentials (`WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, approved `WHATSAPP_PASS_TEMPLATE_NAME`) if automated WhatsApp pass notices are desired instead of the built-in admin click-to-share `wa.me` link.
5. Miyapur outlet full street address, Google Maps pin, and opening phone number (confirm default placeholder before opening day).
6. Cloudflare R2 bucket credentials (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`) if storing >100 MB gallery photos & private workshop payment proofs off serverless.
