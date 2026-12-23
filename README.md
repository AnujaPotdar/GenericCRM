# GenericCRM

Initial monorepo foundation for the universal white-label business management platform.

## Application entry flow

- `/` is the public landing page. Get Started offers Sign In and Register Business.
- `/register-business` collects business and owner details, requested modules, and branding, then shows a review before submitting a registration request.
- Registration creates a disabled Firebase Authentication account through the backend. The password is never written to Firestore; the request metadata is stored in `platformRegistrationRequests` with `pending` status.
- If an email already belongs to an account with no workspace, the registrant must prove ownership by signing in with its current password. The pending request is linked to that Firebase UID, and the new workspace is still unavailable until administrator approval.
- Administrators use `/admin/login` for the protected platform dashboard. Registration requests can be reviewed, approved, or rejected with a stored reason under Registration Requests.
- The Workspaces section shows each business owner's name and email. Platform administrators can permanently delete a workspace after confirmation; this removes its tenant data, invitations, memberships and linked registration records. The owner's Firebase Authentication account is removed only when it has no other workspace memberships, invitations or platform-admin privileges; if account cleanup fails, the workspace is still deleted and the API reports that the account remains.
- Approval provisions a unique tenant, its profile, branding, enabled modules, owner membership and role, then enables Firebase sign-in. Rejected and pending accounts remain disabled and have no tenant membership.
- A platform administrator configures each client workspace in `/platform/admin`: business details, category, plan, modules, branding and owner email.
- Workspace creation returns a seven-day invitation link. Email delivery is not configured, so the developer must share that link with the client.
- The client opens the invitation, registers or signs in using the invited email, and accepts access to the already-configured workspace. Email verification is not required.
- Regular user sign-in and workspace access do not require a verified email. The verified-email requirement for platform-admin email allowlisting remains as an administrative security check; a trusted `platformAdmin: true` custom claim is also supported.
- Business branding offers preset color palettes and custom primary/secondary colors, applied to the workspace navigation, actions, and previews. Existing workspaces can update branding and modules from Settings.
- The workspace Reports sidebar icon expands to the financial overview and reports for enabled core modules: sales, inventory, payments, purchases and expenses. Each report can be printed or saved as PDF; list-based reports show the latest records returned by their module APIs.
- Sign-in and the home route resolve the authenticated user's role through `GET /api/v1/auth/me`. Platform administrators go to `/platform/admin`; client users go to their workspace or select one.
- Invitation-based account registration remains available only through a valid workspace invitation. Workspace creation and approval actions are restricted to platform administrators.
- `/preview` remains available for local UI preview without Firebase configuration.

Set `PLATFORM_ADMIN_EMAILS` in `backend/.env` to a comma-separated list of verified developer/admin emails, or assign the `platformAdmin: true` Firebase custom claim. Set `APP_BASE_URL` to the hosted frontend origin before provisioning production client invitations.

## Structure

- `frontend/`: React, Vite, JavaScript and Tailwind CSS application shell.
- `backend/`: Express API with Firebase Admin initialization and tenant-aware middleware.
- `firebase.json`, `firestore.rules`, `firestore.indexes.json`: Firebase emulator/rules foundation.

## Install

```powershell
npm install
npm run install:all
```

Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env.local`.

For local Firebase emulator authentication/data:

```powershell
npx firebase-tools emulators:start
```

Run the applications in separate terminals:

```powershell
npm run dev --prefix backend
npm run dev --prefix frontend
```

Or run both with the root development script after installing the root dependency:

```powershell
npm run dev
```

## Phase 2 API

The backend foundation now includes Firebase ID-token authentication and tenant membership checks.

- `GET /api/v1/auth/me`
- `POST /api/v1/platform/tenants` (platform administrator; provisions modules, profile, branding, plan and owner invitation)
- `POST /api/v1/invitations/accept` (client accepts their invitation)
- `POST /api/v1/tenants` (platform administrator only)
- `GET /api/v1/tenants`
- `GET /api/v1/tenants/:tenantId`

Tenant-scoped requests require an active Firebase ID token. Tenant routes using `:tenantId` derive tenant context from the route; header-based tenant requests use `X-Tenant-ID`.

Platform provisioning creates the workspace, its configuration, enabled-module records, and a pending owner invitation in a Firestore transaction. Accepting that invitation creates the client owner's tenant and user memberships transactionally. Tenant detail access revalidates both active tenant status and active membership server-side.

## Phase 3 API

The business onboarding and white-label foundation includes:

- `GET /api/v1/tenants/:tenantId/onboarding`
- `PUT /api/v1/tenants/:tenantId/profile`
- `PUT /api/v1/tenants/:tenantId/category`
- `PUT /api/v1/tenants/:tenantId/branding`
- `GET /api/v1/tenants/:tenantId/modules`
- `PUT /api/v1/tenants/:tenantId/modules/:moduleId`
- `POST /api/v1/tenants/:tenantId/onboarding/complete`

Open the frontend setup flow at `/onboarding/:tenantId` after an authenticated tenant owner/member has been provisioned.

## Phase 4 API

The dynamic module foundation includes:

- `GET /api/v1/modules`
- `GET /api/v1/tenants/:tenantId/modules/effective`
- `PUT /api/v1/tenants/:tenantId/modules/:moduleId/status`

Module activation validates catalog membership and dependencies server-side. The frontend registry provides manifest-style module metadata and lazy-loaded module pages.

## Phase 5 API

Phase 5 adds tenant user, invitation and role management:

- `GET /api/v1/tenants/:tenantId/users/me`
- `GET /api/v1/tenants/:tenantId/users`
- `POST /api/v1/tenants/:tenantId/invitations`
- `PATCH /api/v1/tenants/:tenantId/users/:uid`
- `GET /api/v1/tenants/:tenantId/roles`
- `PUT /api/v1/tenants/:tenantId/roles/:roleId`

Authorization is resolved from trusted tenant memberships and Firestore roles. Frontend routes are `/tenants/:tenantId/users`.

## Phase 6 API

The initial universal core-module foundation includes:

- `GET/POST /api/v1/tenants/:tenantId/customers`
- `GET/POST /api/v1/tenants/:tenantId/products`
- `GET /api/v1/tenants/:tenantId/inventory`
- `PUT /api/v1/tenants/:tenantId/inventory/:productId`

These endpoints enforce tenant membership and module permissions. Stock updates use a Firestore transaction and create an inventory movement; full billing, purchasing and accounting workflows remain later phases.

## Phase 7 API

The financial-management foundation includes:

- `GET/POST /api/v1/tenants/:tenantId/accounts`
- `GET/POST /api/v1/tenants/:tenantId/journal-entries`
- `POST /api/v1/tenants/:tenantId/journal-entries/:entryId/reverse`
- `GET /api/v1/tenants/:tenantId/reports/summary`

Journal posting validates balanced debit/credit lines and updates account balances transactionally. Reversal creates a separate reversing entry and marks the source reversed. Frontend review route: `/tenants/:tenantId/financial`.

## Phase 8 API

Industry-specific extensions are manifest/configuration driven:

- `GET /api/v1/industries`
- `GET /api/v1/tenants/:tenantId/industry`
- `PUT /api/v1/tenants/:tenantId/industry/configuration`

The catalog covers jewellery, clothing/fashion, hotel/resort, restaurant/cafe, grocery, electronics, medical and general business. Configuration fields are allowlisted per industry. Frontend route: `/tenants/:tenantId/industry`.

## Phase 9 API

Super-admin and subscription foundations require a platform administrator identity:

- `GET /api/v1/platform/subscriptions`
- `GET /api/v1/platform/tenants`
- `DELETE /api/v1/platform/tenants/:tenantId` (platform administrator; permanently removes the workspace, tenant data, invitations, memberships and linked registration records; best-effort removal of an unshared non-admin owner account)
- `PATCH /api/v1/platform/tenants/:tenantId/status`
- `PUT /api/v1/platform/tenants/:tenantId/subscription`
- `GET /api/v1/platform/audit`
- `GET /api/v1/platform/registration-requests`
- `PATCH /api/v1/platform/registration-requests/:requestId/approve`
- `PATCH /api/v1/platform/registration-requests/:requestId/reject`

Public business registration is submitted to `POST /api/v1/business-registration-requests`. The backend expects `platformAdmin === true` or `role === platform_admin` in trusted Firebase token claims. Admin sign-in: `/admin/login`; protected dashboard: `/platform/admin`.

## Phase 10

Phase 10 adds:

- GitHub Actions CI for backend tests and frontend build.
- Backend/frontend Dockerfiles.
- SPA nginx configuration.
- Protected-route security test.
- Deployment and backup/recovery runbook.
- Explicit deny-all Firestore client rules pending a tenant-aware direct-client rule design.

See [DEPLOYMENT.md](/C:/Users/SHREE/OneDrive/New%20folder/Desktop/Internship2k26/GenericCRM/DEPLOYMENT.md).

## Phase 11 API

The tenant CRM workflow includes:

- `GET/POST /api/v1/tenants/:tenantId/deals`
- `PATCH /api/v1/tenants/:tenantId/deals/:dealId/stage`
- `GET/POST /api/v1/tenants/:tenantId/tasks`
- `PATCH /api/v1/tenants/:tenantId/tasks/:taskId/status`

Deals support customer links, pipeline stages, values and expected close dates. Tasks support optional customer/deal links, due dates, priorities and status tracking. Access is tenant-scoped and controlled by `deals.view`, `deals.manage`, `tasks.view` and `tasks.manage`.

Run `npm run verify` to execute the backend test suite and build the frontend.

## Phase 12 API

The tenant reporting workspace includes:

- `GET /api/v1/tenants/:tenantId/reports/activity?from=YYYY-MM-DD&to=YYYY-MM-DD`

The date-bounded report summarizes posted sales, sales returns, cost of goods sold, expenses and net income, with an expense-category breakdown. The frontend provides CSV export.

## Phase 13 API

Generic tenant sales tax configuration includes:

- `GET /api/v1/tenants/:tenantId/tax-settings`
- `PUT /api/v1/tenants/:tenantId/tax-settings`

Tax rates are configurable per tenant, with exclusive pricing by default and an optional inclusive mode. Invoice drafts snapshot the selected rates; posting records collected tax as a liability, and returns reverse the corresponding tax amount.

Invoice preview supports browser printing and Save as PDF, including tenant branding, customer, line items, tax and balances.

## Phase 14 API

Customer profiles and activity history include:

- `PATCH /api/v1/tenants/:tenantId/customers/:customerId`
- `GET /api/v1/tenants/:tenantId/customers/:customerId/activities`
- `POST /api/v1/tenants/:tenantId/customers/:customerId/activities`

Activity entries support notes, calls, emails and meetings. Customer profile updates and activity writes require `customers.manage`; reads require `customers.view`.

## Phase 15 API

Receivables reporting includes:

- `GET /api/v1/tenants/:tenantId/reports/receivables-aging?asOf=YYYY-MM-DD`

New invoice drafts store a due date (defaulting to 30 days from creation). The aging report groups posted open balances by due date and reports legacy or invalid/missing due dates separately as undated. It uses each invoice's current balance, so payments and returns are reflected, and excludes drafts and fully paid invoices.

## Phase 16 API

Restaurant and cafe kitchen workflows include:

- `GET/POST /api/v1/tenants/:tenantId/restaurant/orders`
- `PATCH /api/v1/tenants/:tenantId/restaurant/orders/:orderId/status`
- `POST /api/v1/tenants/:tenantId/restaurant/orders/:orderId/invoice`

Orders are available only to restaurant-category tenants and move through queued, preparing, ready, served or cancelled states. Served orders can create an invoice draft using the tenant's configured tax rates. Inventory and the ledger are updated only when that invoice draft is posted through the existing billing workflow. Restaurant staff permissions allow kitchen work without granting invoice-posting privileges.

## Phase 17 UI

The overview search now searches tenant customers, deals, tasks, suppliers, products and invoices, and result links open the corresponding tenant module. The notifications menu surfaces due/overdue tasks and low-stock products, while the account menu provides workspace switching and sign-out.

Global Customers, Deals, Tasks, Reports and Settings links now route signed-in users through workspace selection and then open that module for the chosen tenant instead of showing placeholder content.

## Phase 18 API

Inventory cycle counts include:

- `GET /api/v1/tenants/:tenantId/stock-counts`
- `POST /api/v1/tenants/:tenantId/stock-counts`

A posted count records expected and counted quantities, variance, reason and cost valuation. Stock-level updates, inventory movement records and any required balanced ledger entry are committed in the same Firestore transaction. Products with existing stock but no cost basis cannot post a valued variance.

## Phase 19 API

Purchase-order and receiving workflows include:

- `GET/POST /api/v1/tenants/:tenantId/purchase-orders`
- `POST /api/v1/tenants/:tenantId/purchase-orders/:purchaseOrderId/receive`
- `POST /api/v1/tenants/:tenantId/purchase-orders/:purchaseOrderId/cancel`

Orders can be received in partial quantities. Each receipt creates a posted purchase, updates weighted-average costs and stock, and posts inventory/accounts payable in the same transaction. The order tracks received quantities and cannot be over-received; remaining quantities can be cancelled after a partial delivery. Direct purchase posting remains available for unplanned purchases.

## Phase 20 API

Supplier payable aging is available at:

- `GET /api/v1/tenants/:tenantId/reports/payables-aging?asOf=YYYY-MM-DD`

New purchases record a due date (30 days by default, configurable when posting a direct purchase or receipt). The report groups open posted purchase balances into aging buckets and lists legacy purchases without due dates separately.
