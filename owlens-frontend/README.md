# Owlens – Frontend (HTML + CSS + vanilla JavaScript)

Plain HTML, CSS and JavaScript. No build step, no dependencies.

## Run
Do not open `index.html` directly from the file system. The app calls the API on the same origin, so run it through the backend server:

```
cd owlens-backend
npm install
npm start
```

Then open http://localhost:5000 (the URL the console prints). See `owlens-backend/README.md` for the one-time setup (MongoDB Atlas, `.env`, plans, admin account).

Internet is needed for the Manrope font and the Unsplash background images.

## Structure
- `index.html` – entry point
- `css/reset.css` – replaces Tailwind's preflight reset
- `css/styles.css` – the original design styles
- `js/data.js` – sample content (papers, citations, FAQs, ...) used by screens that are not built yet
- `js/api.js` – configuration and API layer
- `js/app.js` – router, theme, and all screens (loading, landing, login/signup, dashboard, analysis tabs, plans, help, admin, denied)

## Configuration (`js/api.js`)
- `USE_MOCK` – `false`: sign-up, login, and papers call the real API. `true`: everything uses sample data and no backend is needed.
- `API_BASE` – `'/api'` (the same server that serves this folder).
- `SHOW_PREVIEW_CONTROLS` – `false` (default). `true` shows the prototype screen switcher and the "Preview empty state" button. Keep it `false` for demos and production. The theme toggle is always shown.
- `MAX_UPLOAD_MB` (20) and `CURRENCY` (৳).

## Which endpoints are live
`LIVE` in `js/api.js` lists the endpoint groups the server has. Auth, papers, analysis (summaries, gaps, citations, accuracy, elements) and chat are live. Billing and admin still return sample data until the backend routes exist. To wire one: add the function in `api.js`, set its flag in `LIVE` to `true`, and replace the matching mock in `app.js`.

Endpoints used by `js/api.js`: `POST /auth/login`, `POST /auth/signup`, `GET /auth/me`, `GET /papers`, `POST /papers` (multipart field `file`), `GET /papers/:id`, `GET /papers/:id/analysis`, `POST /papers/:id/chat`, `DELETE /papers/:id`, `POST /papers/:id/retry`. Still sample data: `GET /billing/invoices`, `POST /billing/checkout`, `GET /admin/users`, `PATCH /admin/users/:email`.

## Notes
- The JWT is stored in `localStorage` (`owlens_token`) and sent as a Bearer token.
- Routes use hash URLs (`#/dashboard`, `#/analysis`, ...), so no catch-all server route is needed.
