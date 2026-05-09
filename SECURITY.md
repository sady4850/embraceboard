# Security Policy

## Reporting a Vulnerability

If you find a security issue in EmbraceBoard, please **do not open a public GitHub issue**.

Instead, report it privately by emailing **sady4850@googlemail.com** with:

- A description of the issue and its impact
- Steps to reproduce
- Affected versions or commit SHA
- Optional: a suggested fix

We will acknowledge receipt within a few days and keep you updated as we
investigate. Once a fix is released, we'll credit you in the release notes
unless you'd prefer to remain anonymous.

## Scope

EmbraceBoard ships **without** a built-in auth layer — every request runs
as a single `local-user`. Public deployments are expected to put a reverse
proxy with auth (Cloudflare Access, Authelia, oauth2-proxy, your own
Clerk integration, etc.) in front of the services.

Issues in the unauthenticated single-user mode that depend on attacker
access to localhost or the same network as the services are generally
out of scope. Issues that allow privilege escalation, data leakage
between users in a multi-user deployment, or remote code execution are
in scope.
