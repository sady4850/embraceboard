# Premium Mode Flag Plan

## Background
- Today `isExcalidrawPlusSignedUser` mirrors Excalidraw's cookie name. For Embraceboard we want to distinguish the premium canvas by the presence of our own auth marker cookie (`embplus-auth`).
- `ChatPanel` currently assumes premium access: it always pings the LLM health endpoint and wires up the AI bot invite flow on mount.

## Goals
- Export a dedicated `isPremiumSignedUser` boolean sourced from the `embplus-auth` cookie so free vs. premium behavior lives behind one flag.
- Keep existing UI surfaces consuming a single flag (menu, footer, welcome screen) while allowing us to trim premium-only hooks in free mode.
- Teach `ChatPanel` to short-circuit premium-only side effects (AI invite, health probe) when the cookie is absent.

## Implementation Steps
1. **Flag Definition**
   - In `src/frontend/canvas-chat/excalidraw-app/app_constants.ts` add a new cookie constant for `embplus-auth` and export `isPremiumSignedUser` (reuse `document.cookie.includes` pattern).
   - Leave `isExcalidrawPlusSignedUser` temporarily (if still referenced) but plan to migrate imports to the new flag.

2. **UI Consumers Update**
   - Swap imports in `AppMainMenu.tsx`, `AppFooter.tsx`, `AppWelcomeScreen.tsx`, and any other consumer to use `isPremiumSignedUser`.
   - Keep the existing logic: when `false`, render the “Sign up” CTA linking to the auth SPA; when `true`, hide/replace it.

3. **ChatPanel Guardrails**
   - Import `isPremiumSignedUser` into `components/ChatPanel.tsx`.
   - Wrap health-check effect: only run `checkServiceHealth()` if `isPremiumSignedUser` is truthy.
   - Ensure the AI invite hook does not fire in free mode. Options:
     - Pass a flag into `useInviteAI` so it becomes a no-op when `isPremiumSignedUser` is false, or stub the callback inside `ChatPanel` before invoking `inviteAI`.
   - Gate any other premium-only requests (history clear, chat streaming) behind the same flag so free mode stays inert.

4. **Cookie Handling**
   - Confirm the backend/auth SPA sets `embplus-auth` (non-HttpOnly marker) alongside the secure session cookie after successful sign-in and removes it on sign-out.
   - Document the cookie behavior in auth/back-end configuration notes.

5. **Validation**
   - Manual test matrix:
     - Free mode (no cookie): hamburger shows “Sign up”, ChatPanel loads without hitting `/api/health`, AI invite button is disabled/no-op.
     - Premium mode (cookie present): existing behavior unchanged, LLM health check and invite flow work.
   - Optional follow-up: add a lightweight unit/regression test around the helper that parses `document.cookie`.

## Open Questions / Follow-Ups
- Do we need to expose a runtime toggle (e.g., env override) for local testing without editing cookies?
- Should free mode hide the ChatPanel entirely, or merely disable interactions?
