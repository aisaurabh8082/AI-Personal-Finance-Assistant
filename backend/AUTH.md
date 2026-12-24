# Cookie authentication

Use http://localhost:5000/api/auth locally. Keep the same hostname for frontend and API.
Set FRONTEND_ORIGIN to the exact browser origin, including the port and no trailing slash.
Production needs HTTPS and NODE_ENV=production. Use a separate JWT_SECRET per environment.
JWT_ISSUER and JWT_AUDIENCE are optional. Setting either enforces its value on newly
signed and incoming tokens. Older tokens missing the configured claim require a new login.

## Postman and browser requests

For all API writes send Origin matching FRONTEND_ORIGIN (default http://localhost:5173)
and Content-Type application/json with a JSON body. Postman needs both headers manually.
Keep the Postman cookie jar enabled. Browsers supply Origin automatically. Use
credentials: 'include' on login, me and logout and set Content-Type on writes.
Let the browser manage the HttpOnly cookie. Never copy it into browser storage.

| Request | JSON body | Expected result |
| --- | --- | --- |
| POST /api/auth/register | Existing registration fields | 201 |
| POST /api/auth/login | Email and password under email and password | 200 and accessToken cookie |
| GET /api/auth/me | None | 200 with id, fullName and email |
| POST /api/auth/logout | {} | 200 and expired cookie, even when already signed out |
| GET /api/auth/me after logout | None | 401 |

The server checks the exact Origin before processing writes, including anonymous login
and logout. Missing, null or untrusted origins get 403. Non-JSON writes get 415.
JSON prevents ordinary form submissions and triggers a browser preflight across origins.
CORS allows credentials for the configured origin. Keep GET and HEAD read-only.

Login signs the user UUID as sub in a 15-minute HS256 JWT. The host-only cookie
uses Path=/, HttpOnly, SameSite=Lax and Secure in production. On protected routes
authenticate checks the signature, algorithm, expiration, UUID and configured claims
before attaching request.userId. The me handler queries only public fields and returns
401 for missing users or unusable cookies. Logout expires the same cookie without
requiring authentication. A copied stateless JWT can still be replayed until expiry.
