# AGENTS.md

## Project Structure
- **Client**: `client/` — React 19 + Vite + Tailwind CSS 4
- **Server**: `server/` — Node.js + Express + MySQL2

## Common Task Commands

### Client
```bash
cd client
npm run dev          # Vite dev server (port 5173, proxies to backend :5000)
npm run build        # Production build
npm run lint         # ESLint on client/src
npm run check        # Runs check_loading.js utility (verifies setLoading pairing)
```

### Server
```bash
cd server
node server.js                   # Start Express server (port 5000)
node --test server/src/validation.test.js server/src/controller-error.test.js
node check_loading.js            # Verify all client pages have matching setLoading(true)/setLoading(false)
npx eslint server/               # Lint server source
```

## Key Patterns
- JWT auth: token stored in `localStorage.authToken`; role stored in `localStorage.authUser`
- Owner-only routes guarded by `RequireOwner` in App.jsx
- Role-based access on backend via `authenticate` + `allowRoles` middleware
- API client: `apiRequest()` prepends `/api` base URL with Bearer auth
- Shared components exported from `client/src/components/index.js`
