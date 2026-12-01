# Daily Time Record (DTR) Static Web App

## Folder Structure
- `index.html` - Main UI (Employee Punch Clock + Admin Dashboard)
- `styles.css` - Responsive modern styling
- `app.js` - Frontend logic, Location capture (GPS + IP), API calls
- `backend/Code.gs` - Google Apps Script backend

## Setup Instructions
1. Create a new Google Sheet and go to **Extensions -> Apps Script**.
2. Paste `backend/Code.gs` into the editor, save, and run `setupDatabase()`.
3. Deploy as a **Web app** (`Execute as: Me`, `Who has access: Anyone`) and copy the Web App URL.
4. Paste your Web App URL into `CONFIG.GAS_WEB_APP_URL` inside `app.js`.
5. Host `index.html`, `styles.css`, and `app.js` on any HTTPS static host (GitHub Pages, Netlify, Vercel, etc.).
6. Default Admin PIN is `1234` (configurable in the `Settings` sheet).
