# Reading List — Assignment 10

A full-stack reading list built with React, Express 5, and MongoDB/Mongoose. Manage books and authors, search and filter the library, track reading progress and ratings, browse tags, and view collection statistics.

## Requirements

- Node.js 20 or newer and npm.
- Docker Desktop (or another Docker Compose implementation) for MongoDB, or a MongoDB server.

## Start the application

1. Start MongoDB from the project root: `docker compose up -d mongo`. MongoDB is available on `127.0.0.1:27017`.
2. In `server`, run `npm install`, then `npm run seed` to load the sample data, and `npm start`. The API runs at `http://localhost:3000`.
3. In `client`, run `npm install` and `npm run dev`. Open the Vite URL (normally `http://localhost:5173`).

Configuration: set `MONGODB_URI` to change the database connection, `PORT` to change the API port, `CLIENT_ORIGIN` to change the allowed browser origin, and `VITE_API_URL` to change the frontend API base (defaults to `http://localhost:3000/api`).

To stop MongoDB: `docker compose down`. To remove its persisted data, use `docker compose down -v` only when you intend to delete the database volume.

## Seed data

`cd server && npm run seed` creates four authors and eight books. The seed script replaces the books and authors in the configured database; use it for a fresh/demo database.

## API reference

All routes are under `/api`. Successful resource responses are JSON with `id` fields. Errors return JSON `{ "error": "..." }`; validation errors may also include `details`.

### Books

| Method | Path | Description |
| --- | --- | --- |
| GET | `/books` | Search, filter, sort, and paginate books |
| GET | `/books/:id` | Read one book |
| POST | `/books` | Create a book |
| PUT | `/books/:id` | Replace a book |
| PATCH | `/books/:id` | Update selected fields |
| DELETE | `/books/:id` | Delete a book (204 response) |

Book body fields: `title` (1–100 chars), `author` (existing author ObjectId), `year` (1000–current year), `genre` (`fiction`, `non-fiction`, `science`, `history`, `fantasy`, `other`), optional `read` (boolean), `rating` (null or integer 1–5; allowed only when read), and `tags` (up to 20 strings, max 30 chars each).

`GET /books` query parameters: `q` searches title and author name; `genre` and `read=true|false` filter; `tag` filters by tag; `sort=title|author|year|rating`; `order=asc|desc`; `page` is a positive integer; `limit` is 1–50. Response shape: `{ "data": [...], "pagination": { "totalBooks", "totalPages", "currentPage", "limit" } }`.

### Authors

| Method | Path | Description |
| --- | --- | --- |
| GET | `/authors` | List authors |
| GET | `/authors/:id` | Get an author |
| POST | `/authors` | Create `{ "name": "...", "born": 1890 }` |
| PUT | `/authors/:id` | Update author name and/or birth year |
| DELETE | `/authors/:id` | Delete author; returns 409 while books reference them |

### Tags and statistics

| Method | Path | Description |
| --- | --- | --- |
| GET | `/tags` | List `{ "name", "count" }` tag summaries |
| GET | `/stats` | Collection totals, read/unread/rated counts, average rating, and counts by genre |

## Tests and quality checks

Run API integration tests with MongoDB running: `cd server && npm test`. The test suite contains 14 API checks and cleans up only its uniquely named test records. Run the frontend checks with `cd client && npm run lint` and `npm run build`.

## Git history

The `assignment9-final` tag identifies the completed Assignment 9 baseline. Assignment 10 work is committed after that point; no push is performed by this project workflow.
