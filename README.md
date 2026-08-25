# Salesforce CRUD Web Application

Full-stack web app that performs standard CRUD operations on Salesforce standard objects (Account, Opportunity, Lead, Contact, Case) using OAuth 2.0 via an External Client App.

## Features
- Login with Salesforce (OAuth 2.0 Web Server Flow)
- Dropdown to select object: Account / Opportunity / Lead / Contact / Case
- Dynamically shows 5–10 fields per object
- Infinite scroll pagination (20 records at a time)
- View / Create / Edit / Delete records
- Clean modern UI

## Tech Stack
- **Frontend**: React + Vite
- **Backend**: Node.js + Express + jsforce
- **Auth**: OAuth 2.0 Authorization Code flow

---

## Step 1: Create Salesforce Developer Org (YOU must do this)

1. Go to https://developer.salesforce.com/signup
2. Sign up for a free Developer Edition org.
3. Verify your email and log in.

---

## Step 2: Create External Client App (YOU must do this)

1. In Salesforce Setup → Quick Find → **External Client App Manager**
2. Click **New External Client App**
3. Fill Basic Information:
   - External Client App Name: `CRUD Web App`
   - Contact Email: your email
   - Distribution State: **Local**
4. Expand **API (Enable OAuth Settings)** → check **Enable OAuth**
5. Callback URL (add both for local + production):
   ```
   http://localhost:3001/auth/callback
   https://YOUR-BACKEND-URL/auth/callback
   ```
6. OAuth Scopes (Selected):
   - Manage user data via APIs (api)
   - Perform requests at any time (refresh_token, offline_access)
   - Manage user data via Web browsers (web)  (optional but useful)
7. Under Flow Enablement / Security:
   - Enable **Authorization Code and Credentials Flow** (or Web Server Flow)
   - **Require Secret for the Web Server Flow** → keep checked (recommended)
   - You can deselect PKCE if you face issues during testing
8. Click **Create**
9. Go to the app → **Policies** tab → Edit
   - Permitted Users: **All users may self-authorize** (easiest for demo)
   - Or Admin approved + assign your profile
10. Save → Go back to the app → **Settings** or **Manage Consumer Details**
11. Copy **Consumer Key** (Client ID) and **Consumer Secret**

> Note: Sometimes Consumer Secret is revealed only after clicking "Manage Consumer Details" and verifying via email.

---

## Step 3: Local Setup

### Backend
```bash
cd server
cp .env.example .env
# Edit .env and paste your Client ID, Secret, etc.
npm install
npm run dev
```

### Frontend
```bash
cd client
npm install
npm run dev
```

Open http://localhost:5173

Click **Login with Salesforce** → authorize → you should see the objects.

---

## Environment Variables (server/.env)

```
SF_CLIENT_ID=3MVG9...your_consumer_key
SF_CLIENT_SECRET=your_consumer_secret
SF_LOGIN_URL=https://login.salesforce.com
SF_CALLBACK_URL=http://localhost:3001/auth/callback
SESSION_SECRET=any-long-random-string-here
FRONTEND_URL=http://localhost:5173
PORT=3001
```

For production, update `SF_CALLBACK_URL` and `FRONTEND_URL` to your deployed URLs.

---

## Deployment (Free options)

### Recommended: Render.com
1. Push this repo to GitHub
2. Create a **Web Service** for the backend (`server` folder)
   - Build: `npm install`
   - Start: `npm start`
   - Add environment variables
3. Create a **Static Site** for the frontend (`client` folder)
   - Build: `npm install && npm run build`
   - Publish directory: `dist`
   - Add env `VITE_API_URL=https://your-backend.onrender.com`
4. Update the External Client App Callback URL with the production backend URL.

### Alternative free hosts
- Backend: Railway, Fly.io, Cyclic
- Frontend: Vercel, Netlify, Cloudflare Pages

---

## Git Repository

```bash
git init
git add .
git commit -m "Salesforce CRUD app - complete"
# create repo on GitHub and push
```

Share the GitHub link + deployed frontend URL + your updated resume to **careers@cloudvandana.com**.

---

## Notes for Reviewers
- Uses External Client App (modern replacement for Connected App)
- OAuth 2.0 tokens used for all API calls via jsforce
- Pagination: 20 records, infinite scroll via IntersectionObserver
- Fields are dynamically loaded from Salesforce describe + curated list (5–10)
- All 5 standard objects supported

