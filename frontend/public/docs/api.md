# {{SITE}} API

Version {{VERSION}}. Everything the web app does goes through this API, at `{{BASE}}/api`. Requests and responses are JSON.
A machine-readable description is at [`{{BASE}}/api/openapi.json`]({{BASE}}/api/openapi.json).

## Authentication

Sign in to get a token, then send it with every request:

```
Authorization: Bearer <token>
```

Tokens last 30 days. "Sign out everywhere" ends every token of the account.

## Errors

Errors use the HTTP status and a JSON body with a `message` a person can act on:

```json
{ "statusCode": 401, "message": "Wrong username or password" }
```

| Status | Meaning |
| --- | --- |
| 400 | Something in the request is wrong (the message says what) |
| 401 | Not signed in, or the token expired |
| 403 | Signed in, but not allowed |
| 404 | No such thing |

## Account

#### `GET /api/auth/status`

No token needed. The version, the site name, whether the first account still has to be made, and who is signed in (when a token is sent).

```bash
curl {{BASE}}/api/auth/status
```

```json
{ "version": "{{VERSION}}", "site": "{{SITE}}", "setup": false, "signup": false, "user": null }
```

#### `POST /api/auth/login`

```bash
curl -X POST {{BASE}}/api/auth/login -H "content-type: application/json" -d '{"username":"alex","password":"…"}'
```

```json
{ "token": "eyJ…", "user": { "id": 1, "username": "alex", "displayName": "alex", "role": "admin", "createdAt": "2026-01-01T00:00:00.000Z" } }
```

#### `GET /api/auth/me`

The signed-in account (the `user` object above).
