# Deployment

## Required environment

Backend:

- `FIREBASE_PROJECT_ID`
- `ALLOWED_ORIGINS`
- Firebase Admin credentials from the deployment environment or Application Default Credentials. For Vercel, use `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`.
- `FIRESTORE_EMULATOR_HOST` only for local emulator use.

Frontend:

- Firebase web configuration variables.
- `VITE_API_URL`.
- `VITE_USE_AUTH_EMULATOR=true` only for local emulator use.

Never put a Firebase service-account private key in frontend environment variables or source control.

## Verify

From the repository root:

```text
npm run install:all
npm run verify
```

`npm run verify` runs backend tests and the frontend production build. Command execution in the current Copilot session was unavailable, so these commands have not been executed here.

## Firebase emulator

From the repository root:

```text
firebase emulators:start
```

Run the API and frontend separately or use the root `npm run dev` script.

## Containers

Build images:

```text
docker build -t genericcrm-api ./backend
docker build -t genericcrm-web ./frontend
```

Configure HTTPS termination, CORS origins and Firebase credentials in the hosting platform. The frontend container serves the SPA; API traffic must use `VITE_API_URL`.

## Backup and recovery

Configure scheduled Firestore exports to a protected regional/object-storage bucket. Record project ID, database location, export schedule, retention period and restore procedure per environment.

Before restoring:

1. Confirm the target environment and database.
2. Prevent application writes.
3. Restore to an isolated target.
4. Validate tenant counts and recent transaction records.
5. Point one application instance at the restored environment.
6. Run smoke tests and monitoring checks.
7. Re-enable writes.

This repository is a foundation; production deployment requires a reviewed Firebase IAM configuration, deployed Security Rules, indexes, secrets, monitoring and backup jobs.

## Vercel

Deploy the frontend and API as two Vercel projects connected to the same repository. The frontend is a Vite SPA; the API is the existing Express server. The frontend's `vercel.json` supplies the SPA fallback for routes such as `/login` and `/admin/login`.

### API project

1. Import the repository as a Vercel project and set **Root Directory** to `backend`.
2. Keep the Express framework preset and default build settings. Vercel detects the Express app in `src/server.js`.
3. Add these environment variables in the Vercel project settings:
   - `FIREBASE_PROJECT_ID`: your production Firebase project ID.
   - `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`: from a service account with the required Firebase Admin/Firestore permissions. Store the private key only in Vercel's encrypted environment variables; never commit it.
   - `ALLOWED_ORIGINS`: the frontend's exact production URL, for example `https://your-web-project.vercel.app`. Add custom domains as comma-separated origins.
   - `APP_BASE_URL`: the frontend's production URL.
   - `PLATFORM_ADMIN_EMAILS`: comma-separated administrator email addresses.
4. Do not configure Firebase emulator variables in Vercel.

### Frontend project

1. Import the same repository again as a separate Vercel project and set **Root Directory** to `frontend`.
2. Use the Vite preset, build command `npm run build`, and output directory `dist`.
3. Add the Firebase web app values as `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, and `VITE_FIREBASE_APP_ID`.
4. Set `VITE_API_URL` to the API deployment URL ending in `/api/v1`, for example `https://your-api-project.vercel.app/api/v1`.
5. Do not set `VITE_USE_AUTH_EMULATOR=true` in Vercel.
6. Add the frontend Vercel domain to Firebase Authentication's authorized domains.

Deploy the API first, then set its deployment URL in the frontend's `VITE_API_URL`. Ensure the API's `ALLOWED_ORIGINS` exactly matches the deployed frontend origin, including any custom domain, and redeploy after changing environment variables. The app persists business data in Firestore; do not rely on the Vercel function filesystem for data storage.

Before enabling production traffic, select the production Firebase project and deploy its Firestore rules and indexes from the repository root:

```text
firebase deploy --only firestore:rules,firestore:indexes
```
