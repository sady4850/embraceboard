# Frontend Surfaces Plan

## Overview
This plan introduces Clerk-hosted authentication while maintaining three distinct frontend surfaces similar to Excalidraw's setup: a marketing landing site, a free anonymous drawing experience, and a premium canvas+chat application behind authentication. We will build a dedicated auth SPA that integrates the Clerk React SDK, expose Clerk session data to the premium app, and prepare backend services to trust Clerk-issued tokens.

## Goals
- Maintain a free, no-auth canvas experience with a prominent link to the premium application.
- Offer a marketing/landing surface that explains premium benefits and funnels users into sign-up.
- Keep the premium canvas+chat app Clerk-agnostic, relying on backend session endpoints for auth-aware behavior.
- Delegate authentication UI, onboarding, and subscription flows to a dedicated Clerk-backed SPA.
- Guarantee that all authenticated services can validate Clerk sessions consistently across environments.

## Current State Analysis
- Application uses hash-based routing for collaboration features.
- No authentication system currently implemented.
- Main app runs on Vite with React and Excalidraw.
- Architecture inspired by Excalidraw's split between marketing and editor apps (`excalidraw.com` + `app.excalidraw.com`).

## Target Architecture
```
embraceboard/
├── src/frontend/landing/            # Marketing + upgrade funnel (static, port 4173)
├── src/frontend/app/                # Free anonymous canvas (port 5172)
├── src/frontend/canvas-chat/        # Premium canvas + chat (port 5173)
├── src/frontend/auth/               # Clerk-powered auth SPA (port 3001)
└── src/backend/app-api/             # HTTP API for session, LLM, subscriptions, and future business logic
```
- Landing site highlights premium features, can be a fully static build, and links to the auth SPA and premium app.
- Free canvas mirrors today's anonymous experience (no auth, no chat) and links users to the premium app for advanced features.
- Premium canvas app consumes session data from the app API to unlock chat/LLM features.
- Auth SPA loads the Clerk publishable key and renders Clerk-hosted widgets.
- Application backend (app-api) validates Clerk sessions, issues internal access tokens, fronts collaboration/LLM/subscription HTTP APIs, and keeps canvas-server focused on WebSocket room management.
- Clerk manages user accounts, sessions, and multifactor requirements.

## Phase 0 – Clerk Tenant Setup
1. Create a Clerk application in the Clerk dashboard (one per environment).
2. Capture keys:
   - Publishable key for frontend (`CLERK_PUBLISHABLE_KEY` / `VITE_CLERK_PUBLISHABLE_KEY`).
   - Secret key for backend verification (`CLERK_SECRET_KEY`).
3. Configure allowed origins and redirect URLs:
   - Local: `http://app.localhost:5173`, `http://draw.localhost:5172`, `http://plus.localhost:4173`, `http://auth.localhost:3001`, `http://api.localhost:8787`.
   - Production: the final domains for all sites plus the app API (e.g., `https://app.embraceboard.com`, `https://draw.embraceboard.com`, `https://plus.embraceboard.com`, `https://auth.embraceboard.com`, `https://api.embraceboard.com`).
4. Enable standard session tokens and create any required Clerk webhooks (user creation, session end) for backend sync.

## Phase 1 – Auth SPA Scaffolding with Clerk
1. Scaffold the auth app:
   ```bash
   mkdir -p src/frontend/auth
   cd src/frontend/auth
   npm create vite@latest . -- --template react-ts
   npm install @clerk/clerk-react react-router-dom
   ```
2. Configure `src/main.tsx` to load Clerk:
   ```tsx
   import { ClerkProvider } from '@clerk/clerk-react';

   const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY!;

   ReactDOM.createRoot(document.getElementById('root')!).render(
     <ClerkProvider publishableKey={clerkPubKey} afterSignInUrl={import.meta.env.VITE_CANVAS_APP_URL} afterSignUpUrl={import.meta.env.VITE_CANVAS_APP_URL}>
       <App />
     </ClerkProvider>
   );
   ```
   - Fail fast if the key is missing to avoid misconfigured environments.
3. Provide Clerk sign-in/up routes:
   ```tsx
   import { SignIn, SignUp } from '@clerk/clerk-react';

   <Routes>
     <Route path="/sign-in" element={<SignIn routing="path" path="/sign-in" redirectUrl={import.meta.env.VITE_CANVAS_APP_URL} />} />
     <Route path="/sign-up" element={<SignUp routing="path" path="/sign-up" redirectUrl={import.meta.env.VITE_CANVAS_APP_URL} />} />
     <Route path="/" element={<Navigate to="/sign-in" replace />} />
   </Routes>
   ```
4. Match UI/branding to the premium app using Clerk's appearance customization or wrapping layouts.
5. Expose links for password reset, organization creation, and other flows if Clerk configuration requires them.

## Phase 1b – Application Backend (App API) Setup
1. Scaffold a new API service (e.g., `src/backend/app-api`) with Express or the chosen framework.
   ```bash
   mkdir -p src/backend/app-api
   cd src/backend/app-api
   npm init -y
   npm install express cors dotenv @clerk/clerk-sdk-node jsonwebtoken
   npm install -D typescript ts-node nodemon @types/express @types/node
   ```
2. Configure server entry (e.g., `src/index.ts`) to:
   - Load environment variables (Clerk secret key, internal JWT secret, LLM base URL).
   - Register Clerk middleware (`ClerkExpressRequireAuth`) for protected routes.
   - Implement `GET /session` returning normalized Clerk user data and minting a short-lived internal JWT.
3. Add `POST /llm/query` (placeholder implementation) that expects `Authorization: Bearer` with the internal JWT, validates it, and proxies requests to the chosen LLM provider.
4. Set up development scripts (`npm run dev`) and TypeScript config mirroring existing repo conventions.
5. Document required environment variables:
   - `CLERK_SECRET_KEY`
   - `INTERNAL_JWT_SECRET`
   - `LLM_BASE_URL` / provider-specific keys
   - `FRONTEND_ORIGINS` for CORS.

## Phase 1c – Landing Site (Marketing Funnel)
1. Scaffold a lightweight static site in `src/frontend/landing` (Astro, Remix in static export mode, plain HTML, etc.).
2. Create pricing/features content that positions the premium canvas+chat experience.
3. Add prominent CTAs pointing to `${VITE_AUTH_SERVICE_URL}/sign-up` and deep links into the premium app (e.g., `${VITE_PREMIUM_APP_URL}/?ref=landing`).
4. Include state for users who already have accounts (“Already a member? Sign in”) linking to the auth SPA.
5. Configure deployment to host the landing site at `plus.embraceboard.com` (or preferred domain) with analytics and SEO metadata.

## Phase 1d – Free Canvas Experience (Anonymous)
1. Duplicate or refactor the existing canvas build into `src/frontend/app` focused on anonymous drawing and collaboration (no chat/LLM UI).
2. Remove any references to authenticated-only features and ensure all collaboration flows stay guest-friendly.
3. Add a persistent banner or menu link pointing to the premium app URL (e.g., `${VITE_PREMIUM_APP_URL}`) labeled “Upgrade for AI Chat” or similar.
4. Reuse the same collaboration backend (`canvas-server`) for real-time features, gated only by room access rules.
5. Ensure the free app ships without dependencies on the app API or Clerk to keep load time minimal.

## Phase 2 – Premium Canvas App Session Awareness (Clerk-Agnostic)
1. Keep the premium canvas+chat app free of direct Clerk dependencies; it should not import `@clerk/clerk-react`.
2. Expose a lightweight session endpoint from the general-purpose application backend (`src/backend/app-api/`) at `/session` that:
   - Reads Clerk session cookies or verifies Clerk JWTs server-side.
   - Returns `{ userId, email, displayName, organizations }` or `null` for anonymous users.
3. On app startup, the premium app fetches the session endpoint and stores the response in local state or context. Re-fetch after sign-out events or on 401 responses.
4. Gate collaboration and chat features based on the session response (e.g., disable share buttons when `session === null`).
5. Update the hamburger menu to show a single `Sign up` link (signed-out state) pointing to `${VITE_AUTH_SERVICE_URL}/sign-up`; Clerk's UI lets users switch to “Sign in”. When the session endpoint reports an authenticated user, replace the link with app-specific profile actions (e.g., open account settings dialog or call `/api/sign-out` which clears the Clerk session cookie).

## Phase 3 – Session Sharing & Cross-App Behavior
1. Domains:
   - Use sibling subdomains (`app.embraceboard.com`, `draw.embraceboard.com`, `auth.embraceboard.com`) so Clerk cookies share the same top-level domain.
   - For development, map `app.localhost`, `draw.localhost`, and `auth.localhost` to `127.0.0.1` in `/etc/hosts` and run dev servers with `--host` matching those names.
2. Environment variables:
   ```bash
   # src/frontend/auth/.env.local
   VITE_CLERK_PUBLISHABLE_KEY=pk_test_xxx
   VITE_CANVAS_APP_URL=http://app.localhost:5173

   # src/frontend/landing/.env.local
   VITE_PREMIUM_APP_URL=http://app.localhost:5173
   VITE_AUTH_SERVICE_URL=http://auth.localhost:3001

   # src/frontend/app/.env.local
   VITE_PREMIUM_APP_URL=http://app.localhost:5173

   # src/frontend/canvas-chat/excalidraw-app/.env.local
   VITE_AUTH_SERVICE_URL=http://auth.localhost:3001
   VITE_APP_API_URL=http://api.localhost:8787
   VITE_SESSION_ENDPOINT=/session
   VITE_LANDING_URL=http://plus.localhost:4173
   VITE_FREE_APP_URL=http://draw.localhost:5172
   ```
   - Premium app builds requests by combining `VITE_APP_API_URL` with endpoint paths (e.g., `${VITE_APP_API_URL}${VITE_SESSION_ENDPOINT}`) so it stays Clerk-agnostic.
   - Publishable keys stay in the auth SPA only; store secret keys in backend and CI secrets managers.
3. CORS/CSRF:
   - Because Clerk manages cookies, ensure the auth SPA, premium canvas app, and API backend are served over HTTPS in production; landing and free apps should also use HTTPS for consistent browser behavior.
   - If the premium canvas app calls APIs on a different origin, attach the internal access token from the session response in the `Authorization` header; refresh it when the API returns `401`.

## Phase 4 – Backend & API Validation
1. Add Clerk middleware to the general-purpose API backend (separate from `canvas-server`) for any HTTP endpoints that mutate collaboration data:
   - Node example using `@clerk/clerk-sdk-node`:
     ```ts
     import { ClerkExpressRequireAuth } from '@clerk/clerk-sdk-node';

     app.use('/api', ClerkExpressRequireAuth());
     ```
   - For non-Node stacks, use Clerk's language-specific middleware or manually verify JWTs with the secret key and Clerk's JWKS.
2. Decide whether collaboration sessions require organization membership, and if so, create webhooks or background jobs to sync Clerk organizations with in-app entities.
3. Handle Clerk webhook events for user creation/update/delete to keep internal profiles in sync and to clean up collaboration data when accounts are removed.
4. Log verification failures to detect misconfigured keys or expired sessions quickly.

## Phase 5 – Deployment & Environments
1. Build pipelines:
   - Auth SPA deploys as a static site (Netlify/Vercel/S3) with environment keys injected at build time.
   - Premium app deploys independently and relies on backend session endpoints; verify environments point to the matching Clerk tenant used by the auth service.
2. Secrets management:
   - Store `CLERK_SECRET_KEY` in CI/CD secret manager and runtime environment variables (never in the repo).
   - For preview environments, generate Clerk staging instances or restrict usage via Clerk's instance management.
3. TLS & domains:
   - Use HTTPS everywhere so Clerk cookies (Secure, HttpOnly) propagate correctly.
   - Configure reverse proxy headers (`X-Forwarded-Proto`) if serving via nginx/CloudFront so Clerk trusts redirects.
4. Monitoring:
   - Enable Clerk audit logs and integrate with existing observability tools.
     - Add smoke tests that verify sign-in/sign-out flows during CI to detect configuration drift.

## LLM Service Request Flow
1. **User authentication**  
   - User visits `auth.embraceboard.com` and completes the Clerk sign-in/sign-up flow.  
   - Clerk sets its session cookie (containing session ID/JWT) on the shared apex domain and redirects back to `app.embraceboard.com`.
2. **Session discovery in premium app**  
   - On load, the premium canvas+chat app calls `GET ${VITE_APP_API_URL}${VITE_SESSION_ENDPOINT}`.  
   - Backend middleware validates the Clerk session cookie using the Clerk secret key and returns normalized user metadata plus a short-lived backend-issued access token (e.g., JWT) scoped for internal APIs, including LLM calls.
3. **Frontend request to LLM endpoint**  
   - When a user triggers an LLM feature, the premium app invokes `${VITE_APP_API_URL}/llm/query` (e.g., `POST http://api.localhost:8787/llm/query`) and attaches the backend access token (e.g., `Authorization: Bearer <token>`).
4. **Backend verification and request fan-out**  
   - The application backend verifies the access token, optionally re-validates the Clerk session (to catch revocations), and enforces premium feature entitlements/quotas.  
   - After passing authorization, the backend forwards the prompt to the LLM service with any necessary context, logging the user/session ID for auditing.
5. **Response handling**  
   - LLM response is returned to the frontend.  
   - If the backend detects an invalid/expired token at any step, it returns `401` prompting the premium app to refresh the session (repeat step 2) or redirect the user back to the sign-up link.

## Development Workflow
```bash
# Terminal 0: Landing site
cd src/frontend/landing
npm run dev -- --host plus.localhost --port 4173

# Terminal 1: Free canvas
cd src/frontend/app
npm run dev -- --host draw.localhost --port 5172

# Terminal 2: Premium canvas app
cd src/frontend/canvas-chat/excalidraw-app
npm run dev -- --host app.localhost --port 5173

# Terminal 3: Auth service
cd src/frontend/auth
npm run dev -- --host auth.localhost --port 3001

# Terminal 4: Application API backend
cd src/backend/app-api
npm run dev -- --host api.localhost --port 8787
```
- Update `/etc/hosts` with:
  ```
  127.0.0.1 plus.localhost
  127.0.0.1 draw.localhost
  127.0.0.1 app.localhost
  127.0.0.1 auth.localhost
  127.0.0.1 api.localhost
  ```
- Clerk dev instance should list both origins and the backend callback URL (if applicable).

## Implementation Checklist
1. Create Clerk tenant, retrieve keys, and configure allowed origins.
2. Scaffold auth SPA, add ClerkProvider, and implement sign-in/sign-up pages.
3. Scaffold the application backend (app-api), implement `/session`, `/llm/query`, and integrate Clerk middleware.
4. Wire the premium canvas app to consume the session endpoint, gate features, and surface the single `Sign up` link.
5. Stand up the landing site with CTAs pointing to the premium experience and auth flows.
6. Finalize the free canvas experience with upgrade messaging and ensure it stays anonymous.
7. Extend the application backend to mint and validate access tokens for the LLM endpoint.
8. Document environment variables, update CI/CD to supply keys, and deploy all surfaces.
9. Verify local and production flows (landing → sign-up → premium app interactions, free app upgrade link, sign-in/sign-out, token refresh, LLM request) before removing guest access.
