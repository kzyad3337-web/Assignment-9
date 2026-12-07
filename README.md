# Assignment 11 — Reading List with Authentication

A real-database reading list using React, Express 5, MongoDB, and Mongoose. Users register and log in with bcrypt-protected passwords and short-lived JWTs. Each book belongs to its authenticated owner; authors are shared resources with admin-only edits. The client uses the API modules in `client/src/api` for all network requests.

## 1. Setup

### Requirements

- Node.js current LTS and npm.
- Docker Desktop with Docker Compose, or a MongoDB server.

### Start MongoDB

From the repository root:

```sh
docker compose up -d mongo
```

Compose runs the pinned MongoDB major version `mongo:8`, binds the host port only to `127.0.0.1:27017`, and stores database files in the named `mongo-data` volume.

### Install and seed

```sh
cd server
npm install
npm run seed
npm start
```

Before running the seed, copy `server/.env.example` to `server/.env`, set the required values, and replace the JWT placeholder with a private random secret.

The API listens on `http://localhost:3000`. `npm run seed` clears the configured `books`, `authors`, and `users` collections, creates two demo users, four authors, and eight owner-scoped books, then calls the admin provisioning script. It requires `SEED_PASSWORD`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `server/.env`. **This command deletes all documents from those three collections. Run it only when replacing the database contents is intended.** `npm run seed:admin` creates or replaces only the admin account and does not clear the other collections.

In a second terminal:

```sh
cd client
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`.

### Configuration

| Variable | Used by | Default | Purpose |
| --- | --- | --- | --- |
| `MONGODB_URI` | Server | `mongodb://127.0.0.1:27017/reading-list` | MongoDB connection string |
| `PORT` | Server | `3000` | API listen port |
| `CLIENT_ORIGIN` | Server | `http://localhost:5173` | The single browser origin allowed by CORS |
| `VITE_API_URL` | Client | `http://localhost:3000/api` | API base URL used by the shared request helper |
| `JWT_SECRET` | Server | — | Private random secret of at least 32 characters; required before startup |
| `JWT_EXPIRES_IN` | Server | `1h` | JWT expiration duration accepted by `jsonwebtoken` |
| `SEED_PASSWORD` | Seed | — | Password used for the two demo user accounts |
| `ADMIN_EMAIL` | Seed | — | Email address for the admin account |
| `ADMIN_PASSWORD` | Seed | — | Password for the admin account; use a strong, private value |

The server's start, development, and test scripts use Node's `--env-file-if-exists=.env`; both seed scripts require the file with `--env-file=.env`. To generate a 32-byte random secret, run `node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('hex'))"` and place its output in the ignored `server/.env`. The checked-in example and `server/config/database.js` contain only the local, credential-free fallback URI. A hosted deployment can set `MONGODB_URI` in its process environment instead, without changing application code. Never commit a connection string or JWT secret containing credentials.

To stop MongoDB while preserving its named volume, run `docker compose down`. `docker compose down -v` removes the named volume and its data; it is intentionally not used on the project database in this audit.

## 2. File organization

```text
compose.yaml
server/
  .env.example             Local, credential-free server settings
  config/database.js       MongoDB connection from MONGODB_URI
  models/Author.js         Author schema and case-insensitive unique index
  models/Book.js           Book schema, validation, transform, unique index
  models/User.js           User schema, password exclusion, role, unique email index
  models/transform.js      Shared id / _id / __v JSON conversion
  middleware/auth.js       JWT authentication, role and ID middleware
  server.js                Authentication, author, owner-scoped book, tag, and stats routes
  seed.js                  Demo data reset and loader (clears three collections)
  seed-admin.js            Admin-only provisioning without clearing collections
  tests/api.test.js        MongoDB-backed API integration tests
  tests/auth-routes.test.js Authentication route tests
  tests/middleware.test.js Authentication and authorization middleware tests
  tests/book-ownership.test.js Per-user book isolation tests
  tests/seed.test.js       Mocked seed behavior tests (no database connection)
  tests/seed-admin.test.js Mocked admin provisioning tests (no database connection)
client/src/
  api/request.js           Shared fetch, JSON error, and response-header helper
  api/books.js             Book, tag, and statistics API methods
  api/authors.js           Author API methods
  api/auth.js              Registration, login, and current-user API methods
  AuthContext.jsx          Session lifecycle and authentication state
  LoginPage.jsx            Login form
  RegisterPage.jsx         Registration form
  ProtectedRoute.jsx       Login gate for the reading list
  App.jsx                  Authenticated Books, Authors, Tags, filters, and pagination UI
```

The previous in-memory `booksStore.js` and standalone `validate.js` have been removed. Persistence and resource validation now live in Mongoose models and the API routes.

### Middleware order

The server registers middleware in this order:

1. `requestLogger` attaches a finish listener first, so it records method, URL, status, and duration without inspecting request contents.
2. `cors` runs before authentication, so browser `OPTIONS` preflight requests receive the allowed-origin and allowed-header response without a bearer token.
3. `express.json()` parses request bodies before route handlers; its malformed-JSON errors continue to the JSON error handler.
4. Public registration and login routes are registered before protected routes.
5. `requireAuth` protects `/api/books` as a path prefix; `/api/me`, author routes, tags, and stats apply authentication explicitly. Author creation is available to authenticated users, while `requireRole("admin")` protects author edits and deletion.
6. The `/api` JSON 404 fallback runs before the four-argument error handler, which formats parser, database, and unexpected errors as JSON.

## 3. Resources and validation

User documents expose `id` in JSON and contain a normalized unique `email`, `passwordHash` (excluded from queries and JSON), `role` (`user` by default or `admin`), and timestamps. There is no stored plaintext password. Registration accepts only email and password, validates a password of 8–72 UTF-8 bytes, and hashes it with bcrypt cost 12. Duplicate email is reported as `409` from the unique index. Role fields supplied during registration are ignored.

Author documents expose `id` in JSON and contain `name` (trimmed, 1–100 characters), optional `born` (integer from 1000 through the current year), and Mongoose-managed timestamps. Two authors cannot have the same name, ignoring case.

Book documents expose `id` in JSON and contain a required `owner` reference set from the authenticated account, `title` (trimmed, 1–100 characters), required `author` reference, required integer `year` (1000 through current year), `genre` (one of `fiction`, `non-fiction`, `science`, `history`, `fantasy`, `other`, default `other`), `read` (boolean, default `false`), `rating` (integer 1–5 or `null`, default `null`, only permitted when `read` is true), and up to five embedded tags (each trimmed, lower-case, and 1–20 characters). `createdAt` and `updatedAt` are maintained by Mongoose. Unknown body fields are ignored by Mongoose strict mode.

The database enforces a case-insensitive unique index on `(owner, title, author)`, so users may keep the same title and author independently. Mongoose schema validators are the source of truth for field validation; book PUT replaces all editable fields while preserving the owner, and PATCH merges the submitted fields with the stored document. Both paths validate the complete resulting document before saving.

## 4. API routes

All endpoints are prefixed with `/api`. Every error response is JSON with an `error` string; field-validation failures also include `details`, an array of Mongoose field messages. Invalid ObjectId syntax returns `400`; a well-formed ID that has no matching resource returns `404`. Duplicate keys from MongoDB (error code `11000`) return `409`.

### Authentication

| Method and path | Access | Success | Errors and behavior |
| --- | --- | --- | --- |
| `POST /auth/register` | Public | `201`, safe user fields | `400` invalid fields/password; `409` duplicate email |
| `POST /auth/login` | Public | `200`, `{ token, user }` | `400` missing/non-string fields; generic `401` for unknown email or wrong password, with `WWW-Authenticate: Bearer` |
| `GET /me` | Bearer token | `200`, current safe user | Generic `401` for absent, invalid, expired, or no-longer-valid user token |

JWTs use `HS256`, include only the user ID in `sub` and the role, and expire after `JWT_EXPIRES_IN` (default one hour). The server requires `JWT_SECRET` to be at least 32 characters before it listens.

### Authors

| Method and path | Success | Errors and behavior |
| --- | --- | --- |
| `GET /authors` | `200`, authors sorted by name | — |
| `GET /authors/:id` | `200`, author | `400` invalid ID; `404` no match |
| `POST /authors` | `201`, author and `Location` header | `400` validation; `409` duplicate name |
| `PUT /authors/:id` | `200`, updated fields | `400` invalid ID/body; `404` no match; `409` duplicate name |
| `DELETE /authors/:id` | `204` | `400` invalid ID; `404` no match; `409` while books reference the author |

### Books

| Method and path | Success | Errors and behavior |
| --- | --- | --- |
| `GET /books` | `200`, array of populated books; `X-Total-Count` header | `400` invalid or duplicate query parameter |
| `GET /books/:id` | `200`, populated book | `400` invalid ID; `404` no match |
| `POST /books` | `201`, populated book and `Location` header | `400` invalid body/author ID; `404` author ID does not exist; `409` duplicate book |
| `PUT /books/:id` | `200`, replaced populated book | `400` invalid body/author ID; `404` book/author not found; `409` duplicate book |
| `PATCH /books/:id` | `200`, updated populated book | `400` invalid body/state/author ID; `404` book/author not found; `409` duplicate book |
| `DELETE /books/:id` | `204` | `400` invalid ID; `404` no match |

`GET /books` accepts these combinable query parameters:

| Parameter | Meaning |
| --- | --- |
| `genre` | Exact genre from the allowed genre list |
| `read` | `true` or `false` |
| `author` | One author’s 24-character ObjectId |
| `tag` | Books containing this tag (case-insensitive through tag normalization) |
| `q` | Case-insensitive literal substring in the book title; regex metacharacters are escaped |
| `sort` | `title`, `year`, `rating`, or `createdAt` (default `createdAt`) |
| `order` | `asc` (default) or `desc` |
| `limit` | 1–50 books (default 10) |
| `page` | Positive page number (default 1) |

The body remains an array of book documents. `X-Total-Count` is the number of matching documents before pagination; CORS exposes this header to the configured client origin.

### Tags and statistics

| Method and path | Success | Description |
| --- | --- | --- |
| `GET /tags` | `200` | Aggregated tag list with `{ "name", "count" }` entries |
| `GET /stats` | `200` | `{ "total", "read", "unread", "averageRating", "byGenre" }` |

Statistics are calculated from MongoDB on every request. `averageRating` is `null` when there are no rated books. `byGenre` contains the count for each genre present in the collection.

Unknown paths under `/api` return `404` with `{ "error": "Not found" }`.

## 5. Client behavior

The React client has separate `books.js` and `authors.js` modules that use the shared `request.js` helper. It supports book and author forms, author filtering and populated author names, tag display and filtering, all query options, and pagination derived from `X-Total-Count`. It has loading, error, validation-detail, and empty states. Mutations await server success before updating or refreshing displayed data; form submit buttons and pending book actions are disabled while their requests are in progress. When deletion removes the last item on a page, the list moves back to the last available page.

## 5.1 Assignment 11: accounts, roles, and ownership

Register with `POST /api/auth/register` using `{ "email": "reader@example.test", "password": "a-strong-password" }`; the response contains the safe user fields and never the password hash. Log in with `POST /api/auth/login`; the response contains a bearer token and safe user information. Send that token in `Authorization: Bearer <token>` for protected endpoints. `GET /api/me` returns the authenticated account. The client provides `/register` and `/login`, stores the token and safe user session in browser local storage, restores the session through `/api/me`, and returns to `/login` after an expired session. Book reads and writes are scoped to the authenticated owner. Authenticated users may add authors; only admins see or can use author edit/delete actions. Registration always creates a regular user. The admin can be provisioned with `npm run seed:admin`, which requires `ADMIN_EMAIL` and `ADMIN_PASSWORD` and does not clear books, authors, or users.

## 6. Checks

With MongoDB running, run the database-backed checks only when it is acceptable for the tests to create and remove their own uniquely named records:

```sh
cd server && npm test
cd client && npm run lint
cd client && npm run build
```

The API tests create uniquely named records and clean up only those test records. They do not run the seed command or clear the sample collections. The seed-specific unit tests use mocked models and do not connect to MongoDB.

## Assignment 10 historical testing evidence

The following are complete stdout captures from 16 real `curl.exe --include` requests against the Assignment 10 API on 2026-11-29. They are retained as historical evidence; Assignment 11's authenticated API needs separate evidence because protected routes now require bearer tokens.

### 1. Filtered list: combined query parameters and total header

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/books?genre=fiction&read=true&author=6b0c50d7f5f9cdfc52bcc299&tag=classic&q=Gatsby&sort=title&order=asc&limit=1&page=1'
```

```http
HTTP/1.1 200 OK
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
X-Total-Count: 1
Content-Type: application/json; charset=utf-8
Content-Length: 307
ETag: W/"133-xlEKGbSuQpG8QSd0sF8eBQ67aDo"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

[{"title":"The Great Gatsby","author":{"name":"F. Scott Fitzgerald","born":1896,"id":"6b0c50d7f5f9cdfc52bcc299"},"year":1925,"genre":"fiction","read":true,"rating":5,"tags":["classic","american"],"createdAt":"2026-11-29T16:20:39.315Z","updatedAt":"2026-11-29T16:20:39.315Z","id":"6b0c50d7f5f9cdfc52bcc29d"}]
```

### 2. One book with populated author

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/books/6b0c50d7f5f9cdfc52bcc29d'
```

```http
HTTP/1.1 200 OK
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 305
ETag: W/"131-5h5KSYiX1A7d3iSqaFO9wh6ehAc"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"title":"The Great Gatsby","author":{"name":"F. Scott Fitzgerald","born":1896,"id":"6b0c50d7f5f9cdfc52bcc299"},"year":1925,"genre":"fiction","read":true,"rating":5,"tags":["classic","american"],"createdAt":"2026-11-29T16:20:39.315Z","updatedAt":"2026-11-29T16:20:39.315Z","id":"6b0c50d7f5f9cdfc52bcc29d"}
```

### 3. Create a book (including Location)

```sh
curl.exe --include --silent --show-error '-X' 'POST' 'http://localhost:3000/api/books' '-H' 'Content-Type: application/json' '--data-raw' '{"title":"Assignment 10 curl evidence 20261129234428","genre":"science","year":2024,"tags":["evidence"],"author":"6b0c50d7f5f9cdfc52bcc299"}'
```

```http
HTTP/1.1 201 Created
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Location: /api/books/6b0c8eadc33e81c518881b9e
Content-Type: application/json; charset=utf-8
Content-Length: 325
ETag: W/"145-E/Wc76DmARG9Qe9jeRiNOrw6A30"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"title":"Assignment 10 curl evidence 20261129234428","author":{"name":"F. Scott Fitzgerald","born":1896,"id":"6b0c50d7f5f9cdfc52bcc299"},"year":2024,"genre":"science","read":false,"rating":null,"tags":["evidence"],"createdAt":"2026-11-29T20:44:29.137Z","updatedAt":"2026-11-29T20:44:29.137Z","id":"6b0c8eadc33e81c518881b9e"}
```

### 4. Invalid book body with per-field details

```sh
curl.exe --include --silent --show-error '-X' 'POST' 'http://localhost:3000/api/books' '-H' 'Content-Type: application/json' '--data-raw' '{"title":"","author":"bad","year":3000,"genre":"wrong"}'
```

```http
HTTP/1.1 400 Bad Request
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 283
ETag: W/"11b-0DX9VBAwbaDO7z3TnSvJWquGkqM"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":"Validation failed","details":["Cast to ObjectId failed for value \"bad\" (type string) at path \"author\" for model \"Book\"","Path `title` is required.","Path `year` (3000) is more than maximum allowed value (2026).","`wrong` is not a valid enum value for path `genre`."]}
```

### 5. Statistics before PATCH

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/stats'
```

```http
HTTP/1.1 200 OK
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 115
ETag: W/"73-Wg1ceKQiqDOSKovyuCBfkDzIKDw"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"total":9,"read":5,"unread":4,"averageRating":4.6,"byGenre":{"fantasy":2,"fiction":2,"science":3,"non-fiction":2}}
```

### 6. PATCH marks the temporary book as read

```sh
curl.exe --include --silent --show-error '-X' 'PATCH' 'http://localhost:3000/api/books/6b0c8eadc33e81c518881b9e' '-H' 'Content-Type: application/json' '--data-raw' '{"read":true,"rating":4}'
```

```http
HTTP/1.1 200 OK
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 321
ETag: W/"141-3vhr6FEuZClVyKNIkgoBC+reocc"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"title":"Assignment 10 curl evidence 20261129234428","author":{"name":"F. Scott Fitzgerald","born":1896,"id":"6b0c50d7f5f9cdfc52bcc299"},"year":2024,"genre":"science","read":true,"rating":4,"tags":["evidence"],"createdAt":"2026-11-29T20:44:29.137Z","updatedAt":"2026-11-29T20:44:29.407Z","id":"6b0c8eadc33e81c518881b9e"}
```

### 7. Statistics after PATCH

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/stats'
```

```http
HTTP/1.1 200 OK
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 115
ETag: W/"73-/bXTFKMFcM+vAQAsio9sKIjQS44"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"total":9,"read":6,"unread":3,"averageRating":4.5,"byGenre":{"fantasy":2,"fiction":2,"science":3,"non-fiction":2}}
```

### 8. PUT replaces the full book

```sh
curl.exe --include --silent --show-error '-X' 'PUT' 'http://localhost:3000/api/books/6b0c8eadc33e81c518881b9e' '-H' 'Content-Type: application/json' '--data-raw' '{"tags":["final"],"year":2025,"read":true,"title":"Assignment 10 curl evidence 20261129234428","rating":3,"author":"6b0c50d7f5f9cdfc52bcc299","genre":"science"}'
```

```http
HTTP/1.1 200 OK
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 318
ETag: W/"13e-VohXWOYUULtmhEGtfDNdsNWibgc"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"title":"Assignment 10 curl evidence 20261129234428","author":{"name":"F. Scott Fitzgerald","born":1896,"id":"6b0c50d7f5f9cdfc52bcc299"},"year":2025,"genre":"science","read":true,"rating":3,"tags":["final"],"createdAt":"2026-11-29T20:44:29.137Z","updatedAt":"2026-11-29T20:44:29.483Z","id":"6b0c8eadc33e81c518881b9e"}
```

### 9. Malformed book ID

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/books/not-an-id'
```

```http
HTTP/1.1 400 Bad Request
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 27
ETag: W/"1b-b8Y5Y6vo6qbQane07iHn5KJzZdY"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":"Invalid book ID"}
```

### 10. Well-formed book ID with no match

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/books/a89b42ecdcde400e8f00bbc5'
```

```http
HTTP/1.1 404 Not Found
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 26
ETag: W/"1a-9K7Ys+5Z9m3qczPTmMk82VGBL7g"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":"Book not found"}
```

### 11. Well-formed author ID with no match

```sh
curl.exe --include --silent --show-error '-X' 'POST' 'http://localhost:3000/api/books' '-H' 'Content-Type: application/json' '--data-raw' '{"title":"Nonexistent author example","year":2020,"author":"e621db90204e4b03b774f4a7"}'
```

```http
HTTP/1.1 404 Not Found
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 28
ETag: W/"1c-yu4/yZKworHlrVJwu+gPo/DHiG4"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":"Author not found"}
```

### 12. Duplicate book rejected by MongoDB unique index

```sh
curl.exe --include --silent --show-error '-X' 'POST' 'http://localhost:3000/api/books' '-H' 'Content-Type: application/json' '--data-raw' '{"title":"ASSIGNMENT 10 CURL EVIDENCE 20261129234428","genre":"science","year":2024,"author":"6b0c50d7f5f9cdfc52bcc299"}'
```

```http
HTTP/1.1 409 Conflict
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 54
ETag: W/"36-aYkkVQJhSCKKctDPFuM/5WxrrGE"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":"A record with these details already exists"}
```

### 13. Author deletion rejected while books reference the author

```sh
curl.exe --include --silent --show-error '-X' 'DELETE' 'http://localhost:3000/api/authors/6b0c50d7f5f9cdfc52bcc299'
```

```http
HTTP/1.1 409 Conflict
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 49
ETag: W/"31-FpMRCQXCtdZb55WYkRs0W17wb+o"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":"Cannot delete an author who has books"}
```

### 14. Delete the temporary book

```sh
curl.exe --include --silent --show-error '-X' 'DELETE' 'http://localhost:3000/api/books/6b0c8eadc33e81c518881b9e'
```

```http
HTTP/1.1 204 No Content
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

```

### 15. Request the deleted book ID

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/books/6b0c8eadc33e81c518881b9e'
```

```http
HTTP/1.1 404 Not Found
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 26
ETag: W/"1a-9K7Ys+5Z9m3qczPTmMk82VGBL7g"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":"Book not found"}
```

### 16. Aggregated tags

```sh
curl.exe --include --silent --show-error 'http://localhost:3000/api/tags'
```

```http
HTTP/1.1 200 OK
X-Powered-By: Express
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
Access-Control-Expose-Headers: X-Total-Count
Content-Type: application/json; charset=utf-8
Content-Length: 324
ETag: W/"144-/z4DDZ9m2snIvZVkRvva5AdTUO8"
Date: Sun, 29 Nov 2026 20:44:29 GMT
Connection: keep-alive
Keep-Alive: timeout=5

[{"count":2,"name":"adventure"},{"count":1,"name":"american"},{"count":2,"name":"classic"},{"count":2,"name":"fantasy"},{"count":1,"name":"future"},{"count":1,"name":"history"},{"count":1,"name":"humanity"},{"count":1,"name":"physics"},{"count":1,"name":"science"},{"count":1,"name":"space"},{"count":1,"name":"technology"}]
```


### Required read-only mongosh evidence

These commands ran inside the Compose MongoDB container. They only read documents and index metadata; they did not write to or delete anything.

```sh
docker compose exec -T mongo mongosh reading-list --quiet --eval 'printjson(db.books.findOne({}, {title:1, author:1, year:1, genre:1, _id:0})); printjson(db.authors.findOne({}, {name:1, born:1, _id:0})); printjson(db.books.getIndexes())'
```

```text
{
  title: 'The Great Gatsby',
  author: ObjectId('6b0c50d7f5f9cdfc52bcc299'),
  year: 1925,
  genre: 'fiction'
}
{
  name: 'F. Scott Fitzgerald',
  born: 1896
}
[
  { v: 2, key: { _id: 1 }, name: '_id_' },
  {
    v: 2,
    key: { title: 1, author: 1 },
    name: 'title_1_author_1',
    unique: true,
    collation: {
      locale: 'en',
      caseLevel: false,
      caseFirst: 'off',
      strength: 2,
      numericOrdering: false,
      alternate: 'non-ignorable',
      maxVariable: 'punct',
      normalization: false,
      backwards: false,
      version: '57.1'
    }
  }
]
```

The book stores the author's ObjectId, rather than a copied author name. The compound index is unique and uses collation strength 2, so MongoDB compares title/author values without case differences.

## Assignment 10 reasoning questions (historical)

Answer in your own words; each answer is 2–4 sentences. Where the prompt asks for an experiment, the observations below come from the running API or a disposable test record/project.

1. **Persistence. Experiment:** restart the server, then run `docker compose down` followed by `docker compose up -d`, and finally `docker compose down -v` followed by `docker compose up -d` (do not seed). What happened to the data each time, and which part of `compose.yaml` explains it?

   **Answer:** Restarting the API left the seeded eight books and four authors available, and a separate disposable Compose project kept its probe document through plain `down`/`up` (count stayed 1). In that disposable project, `down -v` followed by `up` removed the probe (count became 0); `compose.yaml` maps the named `mongo-data` volume to `/data/db`, which survives ordinary `down` but is removed by `down -v`. I did not run `down -v` against the assignment database.

2. **Unique. Experiment:** create the same book twice. Which error did MongoDB give you (name and code)? Why is `unique` not a validator, and how does your code turn it into a `409`?

   **Answer:** Creating a second copy with the same author and a case-changed title raised `MongoServerError` with code `11000`, and the API returned `409 Conflict`. `unique` creates a MongoDB index constraint, not a Mongoose field validator, so it also protects against two concurrent inserts racing past application-level checks. The Express error handler recognizes `error.code === 11000` and returns the consistent JSON error object.

3. **Update validators. Experiment:** in a scratch script, update a book’s `year` to a future value with `findByIdAndUpdate` and no options, then with `runValidators: true`. What did you observe each time, and why does this assignment ask you to use find → change → `save()` for PATCH and PUT?

   **Answer:** On a temporary record, `findByIdAndUpdate` without `runValidators` accepted year 3000; with `runValidators: true`, year 3001 raised a Mongoose `ValidationError`. The API’s PUT and PATCH handlers instead load the document, apply the replacement or merge, validate the resulting document, and save it. That path applies schema rules to the whole new state, including the cross-field rule that a rated book must be marked read.

4. **Not found vs invalid.** What is the difference between a malformed ID and a well-formed ID that matches nothing? What does Mongoose do in each case, and what does your API answer?

   **Answer:** `mongoose.isObjectIdOrHexString()` rejects malformed IDs before a database lookup, so the API returns `400` with an invalid-ID error. A valid 24-character ObjectId reaches `findById`; if no document matches, Mongoose returns `null` and the API answers `404`. The integration tests exercise both cases and assert their distinct JSON responses.

5. **Embedding vs referencing.** Why are tags embedded and the author referenced? Describe one change to the application that would make you choose differently for one of them.

   **Answer:** Tags are short, bounded values used with one book, so embedding them makes the common book read self-contained and avoids a separate lookup. An author can be shared by many books and has its own identity and birth year, so each book stores an author ObjectId and `populate()` fetches the shared author record. If tags became shared entities with descriptions, independent CRUD, or relationships across many books, I would store tags as referenced documents instead.

6. **Integrity and populate. Experiment:** temporarily remove the author check and delete an author who has books, then request one of those books. What do you see? Also explain what `populate` does for a list of ten books (how many queries are sent).

   **Answer:** I used a disposable author/book pair and bypassed the route guard only for that fixture; after deleting the author directly, `GET /api/books/:id` returned `200` with `author: null`, while the real delete route still protects referenced authors with `409`. With Mongoose debug logging enabled, populating ten book documents made two collection operations for this single reference path: `books.find` and one `authors.find` for the referenced IDs, rather than one author query per book. The temporary documents were removed after the experiment.

7. **Secrets and configuration.** Which of your files contain the connection string, which of them are committed, and how does a dotenv file (or a hosted database) change it without editing code?

   **Answer:** `server/config/database.js` reads `MONGODB_URI` and contains only the non-secret local fallback; `compose.yaml` configures MongoDB’s port and volume but has no credential string. `server/.env.example` is committed with local, credential-free values, while `server/.env` is ignored and no credentials are committed. The server npm scripts load that file using Node’s `--env-file-if-exists` option, and a hosted environment can set `MONGODB_URI` directly to connect the same code to a remote database.

## Assignment 10 self-study notes (historical)

I read the official documentation for the following techniques and applied them in this project:

- **Case-insensitive unique indexes:** MongoDB collation strength 2 makes title/author comparisons case-insensitive; the API duplicate test confirmed that a title with changed letter case is rejected. See [MongoDB case-insensitive indexes](https://www.mongodb.com/docs/manual/core/index-case-insensitive/) and [Mongoose validation and indexes](https://mongoosejs.com/docs/validation.html).
- **Aggregation:** `$group` computes per-genre statistics and tag counts in MongoDB, so the server does not load every book into JavaScript to calculate those summaries. See the [MongoDB `$group` stage reference](https://www.mongodb.com/docs/manual/reference/operator/aggregation/group/).
- **ObjectId construction and validation:** `new mongoose.Types.ObjectId()` creates an ID, while `mongoose.isObjectIdOrHexString()` strictly checks a route/query string before lookup; I used the strict predicate to keep malformed IDs at `400`. See [Mongoose ObjectId APIs](https://mongoosejs.com/docs/api.html).
- **Query debugging and `populate()`:** `mongoose.set("debug", callback)` records collection methods; I used it to observe one books query and one authors query for the ten-book populate experiment. Population replaces the reference ID with the matching author document, and Mongoose performs a separate query for that populated path. See [Mongoose query population](https://mongoosejs.com/docs/populate.html) and the [Mongoose debug option](https://mongoosejs.com/docs/api/mongoose.html).
- **`lean()` and JSON transforms:** `lean()` returns plain objects instead of hydrated Mongoose documents; this API keeps normal documents so the shared `toJSON` transform consistently exposes `id` and removes `_id`/`__v`. See [Mongoose lean queries](https://mongoosejs.com/docs/tutorials/lean.html).
- **Container logs:** `docker compose logs mongo` reads the database container’s output and is useful for startup and connection troubleshooting. See the [Docker Compose logs reference](https://docs.docker.com/reference/cli/docker/compose/logs/).

### Challenges encountered

- The inherited server mixed MongoDB GET requests with an in-memory store for writes. I moved all resource validation into Mongoose schemas and all book/author operations onto MongoDB, then removed the stale store and validator files.
- The browser originally sent an author name while the Book schema needs an ObjectId reference. The book form now submits the selected author ID, while populated API responses supply the author name for display.
- `findByIdAndUpdate` without validators accepted a future year in the scratch experiment, and partial updates can create invalid rating/read combinations if only changed fields are checked. PUT/PATCH now validate a hydrated document before saving.
- Browsers cannot read a custom response header unless CORS exposes it. The server exposes `X-Total-Count`, and the shared client request helper uses it to calculate pagination.

## 7. Assignment 11 test evidence

The following checks were run on 2026-12-07 against a disposable MongoDB container bound to `127.0.0.1:27018`, using the separate `assignment11-preview` database. No project database or real account was used. The preview database was seeded only after explicit approval; the normal `npm run seed` command was not run.

### Automated checks

| Command/check | Result |
| --- | --- |
| `npm test` in `server` | 95 passed, 0 failed. The run used the disposable database; its seeded counts remained 3 users, 4 authors, and 8 books before and after. |
| `npm run lint` in `client` | Passed with no lint errors. |
| `npm run build` in `client` | Passed; Vite produced the production build. |
| Login page in browser | `http://localhost:5173/login` loaded with HTTP 200; browser console showed no errors or warnings. |
| Register page in browser | `http://localhost:5173/register` loaded with HTTP 200. |

The test command printed `.env not found. Continuing without it.` because no `server/.env` was created. The required values were provided only to the temporary processes. This is an informational startup message; the API connected to the isolated database and the checks completed successfully.

### Live HTTP checks

These outcomes were captured with `curl.exe` against the API, with the seed demo accounts and additional temporary records in the disposable database. A login token was redacted from saved output.

| # | Request | Observed result |
| --- | --- | --- |
| 1 | `POST /api/auth/register` with valid fields | `201`; safe user fields returned; no password hash returned. |
| 2 | Registration including `role: "admin"` | `201`; account role remained `user`. |
| 3 | Register duplicate email | `409 Conflict`. |
| 4 | Register invalid email | `400 Bad Request`. |
| 5 | Register password shorter than policy | `400 Bad Request`. |
| 6 | `POST /api/auth/login` with valid credentials | `200`; token and safe user returned (token redacted in documentation). |
| 7 | Login with incorrect password | `401`; generic `Invalid email or password`; `WWW-Authenticate: Bearer`. |
| 8 | Login with unknown email | `401`; same generic body and authentication challenge as the incorrect-password case. |
| 9 | `GET /api/me` with valid bearer token | `200`; current safe account returned. |
| 10 | `GET /api/me` without a token | `401`; bearer authentication challenge returned. |
| 11 | `GET /api/me` with a token whose role claim was tampered with | `401`; signature validation rejected it. |
| 12 | `GET /api/me` with a correctly signed but expired token | `401`. |
| 13 | Fetch another user's book by its ID | `404`; ownership is concealed. |
| 14 | Create a book while submitting another user's `owner` ID | `201`; returned owner was set to the authenticated account, not the submitted ID. |
| 15 | `GET /api/stats` for reader one after its extra book was created | `200`; `total: 5`, `read: 3`, `unread: 2`, `averageRating: 4.67`. |
| 16 | `GET /api/stats` for reader two | `200`; `total: 4`, `read: 2`, `unread: 2`, `averageRating: 4.5`. |

An `OPTIONS /api/me` preflight from `http://localhost:5173` returned `204` and included `Access-Control-Allow-Origin`, `Access-Control-Allow-Headers: Authorization`, and the allowed methods. A deliberately incorrect Express ordering with authentication before CORS was also exercised in an isolated middleware test: preflight returned `401` without `Access-Control-Allow-Origin`, confirming why CORS must be registered first. The automated suite includes two order checks.

The temporary HTTP experiment added two synthetic accounts and one synthetic book, in addition to a failed-attempt pair of synthetic accounts. These evidence-only records were deleted afterward. The disposable database was then checked to retain the intended seeded baseline of 3 users, 4 authors, and 8 books.

### Security and behavior experiments

- **Password cost:** three local bcrypt hashes measured an average of 102.0 ms at cost 10 and 1,214.6 ms at cost 14. Cost 14 took about 11.9 times as long in this small sample; cost 12 is the configured balance. Timings vary by machine.
- **Generic login error timing:** five paired requests against a mocked user lookup averaged 313.5 ms for an incorrect password and 300.2 ms for an unknown email. Both returned the same `401` body and bearer challenge. The 13.3 ms difference in a small, noisy local sample is inconclusive and does not establish timing equivalence against a production database.
- **Database cleanup check:** the isolated database had 3 users, 4 authors, and 8 books both before and after the full automated suite. Tests cleaned up their own uniquely named records.
- **MongoDB document inspection:** the seeded user record contained a `passwordHash` and no plaintext `password` field. The hash value was redacted from the captured inspection.

## 8. Assignment 11 reasoning questions

1. **CORS and middleware order.** If authentication runs before CORS, a browser's unauthenticated `OPTIONS` request can receive `401` without the CORS headers, so the browser refuses to send or expose the actual request. With CORS first, this API answers `204` and allows the `Authorization` header. See [MDN's preflight request explanation](https://developer.mozilla.org/en-US/docs/Glossary/Preflight_request).

2. **bcrypt work factor.** In this local three-hash sample, cost 10 averaged 102.0 ms and cost 14 averaged 1,214.6 ms; increasing the cost by four roughly multiplies the work by 16 in theory, while this small run measured about 11.9 times. Higher cost makes password guessing more expensive but also slows legitimate login, so this project uses cost 12 as a middle ground. See the [bcrypt package documentation](https://github.com/kelektiv/node.bcrypt.js/).

3. **JWT verification.** Changing the role claim without the signing secret caused `/api/me` to return `401`, because `jwt.verify` checks the signature and claims. `jwt.decode` only parses a token and does not prove it is authentic, so decoded claims must never authorize a request. See the [jsonwebtoken documentation](https://github.com/auth0/node-jsonwebtoken/blob/master/README.md).

4. **401, 403, and 404.** `401` means authentication is missing or invalid; `403` means an authenticated user lacks permission, such as a regular user trying to edit an author; `404` means no accessible resource was found. The ownership experiment returned `404` for another user's book to avoid revealing that the book exists.

5. **Login enumeration and timing.** Unknown email and incorrect password both returned the same generic `401` body and `WWW-Authenticate: Bearer` challenge. The local mocked timing sample was close but too small and noisy to prove timing resistance; database and network behavior can affect production timing. See the [RFC 9110 WWW-Authenticate definition](https://www.rfc-editor.org/rfc/rfc9110.html#name-www-authenticate).

6. **Logout and token revocation.** Client logout removes the stored token and user session, so that browser stops sending the token. A copied token remains cryptographically valid until expiration unless the server maintains revocation state; immediate revocation would need a denylist/session mechanism or refresh-token rotation.

7. **localStorage and cookies.** JavaScript can read a `localStorage` token, so an XSS bug can expose it. An `HttpOnly`, `Secure`, `SameSite` cookie is hidden from JavaScript and sent by the browser, but cookie authentication requires considering CSRF defenses. See [OWASP's HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).

## Assignment 11 self-study notes

- **bcrypt input limit:** bcrypt uses at most 72 UTF-8 bytes; the API checks `Buffer.byteLength(password, "utf8")`, so multibyte text is measured in bytes rather than JavaScript characters. See [node.bcrypt.js](https://github.com/kelektiv/node.bcrypt.js/).
- **Unknown-account login:** the login path compares against a precomputed dummy bcrypt hash when the email is absent, avoiding an immediate fast path that would make account discovery easier. This reduces one signal but does not prove identical timing in every environment.
- **Strong JWT secret:** Node's `crypto.randomBytes(32)` generates 256 random bits; storing its hexadecimal representation provides a suitably unguessable secret when kept private. See [Node.js crypto.randomBytes](https://nodejs.org/api/crypto.html#cryptorandombytessize-callback).
- **JWT error handling:** `jwt.verify` validates the signature and expiration; the middleware maps expired, malformed/signature-invalid, and not-yet-valid token errors to the same generic `401` response. See [jsonwebtoken errors and verification](https://github.com/auth0/node-jsonwebtoken/blob/master/README.md).
- **Authentication challenge:** failed authentication responses include `WWW-Authenticate: Bearer`, identifying the authentication scheme required by the protected resource. See [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-www-authenticate).
- **Expired-token testing:** tests create an expired signed token using `expiresIn: "-1s"`, avoiding a wait while exercising the real verification path.
- **Refresh tokens:** refresh tokens can issue short-lived access tokens without asking the user to enter credentials each time. They are not implemented here; a production design would need secure storage, rotation, reuse detection, and revocation.
