# Sahay DPDP

A mobile-first **Digital Personal Data Protection (DPDP) Act, 2023** workflow and record-keeping kit designed for small Indian businesses, starting with small clinics.

> **Important Legal Notice:** Sahay DPDP is a workflow and record-keeping organizer only. It is **not legal advice** and **does not make a business compliant** with the DPDP Act, 2023 or its Rules. Unsettled or rule-dependent legal requirements are explicitly flagged **`LEGAL REVIEW`** inside the app. All pre-loaded clinic names, patient records, and contact details are **fake demo data**.

---

## Core Features

1. **Multi-Tenant Login & Role-Based Access Control (RBAC)**
   - Strict server-side isolation between businesses (cross-business reads and writes return `403`/`404` and are logged to the audit trail).
   - **Owner** and **Staff** roles: owners manage team roles, notice publishing, breach notifications, and audit logs; staff handle day-to-day reception and request workflows.
   - Supports Firebase Google sign-in plus instant 1-click demo workspaces for testing.

2. **Data Inventory**
   - Catalog personal data categories with plain-language purpose, storage location/medium, third-party sharing, retention period, under-18 child data flags, and `LEGAL REVIEW` notes.
   - Auto-generates internal purpose keys from plain-language names and includes 1-click clinic quick-fill templates (WhatsApp Reminders, Insurance/TPA Claims, Pharmacy Home Delivery).

3. **Plain-Language Notice Builder**
   - Generates versioned, plain-language privacy notices directly from the clinic's Data Inventory.
   - Automatically embeds links to withdraw consent, exercise Data Principal rights, and lodge a grievance/complaint.
   - English first, with multi-language translation slots ready (e.g., Hindi, Kannada, Marathi, Tamil). Published versions are immutable for historical consent traceability.

4. **Public Patient Consent & 1-Tap Withdrawal**
   - Mobile-first reception page (`/c/:businessSlug`) displaying the active published notice version.
   - Records notice version, per-purpose choice (`GIVEN` / `REFUSED` / `WITHDRAWN`), timestamp, and generates a shareable receipt code.
   - Includes **Give All** / **Refuse All** quick controls and makes **Consent Withdrawal** equally prominent and effortless via receipt code or contact lookup.

5. **Data Principal Request Tracker**
   - Tracks **Access**, **Correction**, **Erasure**, **Nomination**, and **Grievance** requests submitted via the public portal (`/r/:businessSlug`) or logged at the desk.
   - Enforces an identity verification gate before fulfilling sensitive requests and calculates due dates with a hard **90-day maximum cap for grievances** (`LEGAL REVIEW` noted for shorter internal SLAs).

6. **Personal Data Breach Log**
   - Guided incident workflow prompting clinics to notify affected Data Principals and the Data Protection Board of India without delay.
   - Tracks a live **72-hour countdown timer** for the detailed Board report (`LEGAL REVIEW` markers on reporting thresholds and formats).

7. **Under-18 Children's Data Gate**
   - Flags under-18 records via age declaration or date of birth.
   - Blocks consent submission until a verifiable parent/lawful guardian consent step is completed, clearly labeled as a **placeholder verification step (`LEGAL REVIEW`)** pending final statutory verification mechanisms.

---

## Pre-Loaded Demo Workspaces (Fake Data Only)

Two isolated demo clinics are seeded automatically for testing multi-tenant boundaries and role permissions:

- **Arogya Family Clinic (Demo)** — Bengaluru (`arogya-family-clinic`)
  - Owner: Dr. Meera Kulkarni
  - Staff: Rohan Nair
- **Narmada Dental Care (Demo)** — Pune (`narmada-dental-care`)
  - Owner: Dr. Siddharth Joshi
  - Staff: Ananya Deshmukh

### Public Patient Routes
- Patient Consent & Withdrawal: `/c/arogya-family-clinic`
- Rights & Grievance Portal: `/r/arogya-family-clinic`

---

## Security & Privacy Architecture

- **Field-Level Encryption at Rest:** Patient names, phone numbers/emails, and parent/guardian details are encrypted using **AES-256-GCM** before storage in PostgreSQL, paired with keyed **HMAC-SHA256** blind indexes for safe lookup without storing plaintext PII.
- **Strict Tenant Isolation:** Every authenticated API route scopes queries to the signed-in session's active `businessId`. Cross-tenant attempts are rejected server-side and recorded as security events.
- **Zero-PII Application Logs:** A structured redacting logger strips emails, phone numbers, and sensitive fields before emitting stdout logs.
- **Audit Trail (≥1 Year Retention):** Sensitive actions (logins, role changes, notice publishing, consent/withdrawal events, request updates, breach filings, and denied cross-tenant attempts) are written to an append-only `audit_logs` table tagged with a minimum 1-year `retain_until` timestamp.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend:** Node.js, Express, TypeScript (`tsx`), Zod validation
- **Database:** PostgreSQL (Cloud SQL) with Drizzle ORM
- **Authentication:** Firebase Authentication (Google Sign-In) + HTTP-only signed session cookies

---

## Getting Started

### 1. Environment Variables
Copy `.env.example` and configure your environment:

```env
DATABASE_URL="postgresql://..."
ENCRYPTION_KEY="<32-byte base64 or hex key for AES-256-GCM>"
APP_URL="http://localhost:3000"
