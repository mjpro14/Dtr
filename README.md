# DTR Static Web App (Vercel + Google Sheets)

## Folder structure
- `index.html` - Main UI
- `styles.css` - Responsive styling
- `app.js` - Browser-side logic; calls the same-origin `/api/dtr` endpoint
- `api/dtr.js` - Vercel serverless proxy to Google Apps Script (prevents browser-to-GAS CORS/redirect problems)
- `Code.gs` - Google Apps Script backend; paste this into the Apps Script editor
- `vercel.json` - Vercel function configuration

## 1. Set up Google Sheets / Apps Script
1. Open the Google Sheet configured in `Code.gs` (`SPREADSHEET_ID`).
2. Open **Extensions -> Apps Script** and paste the contents of `Code.gs`.
3. Save, select `setupDatabase`, and click **Run**. Authorize the script.
4. Choose **Deploy -> New deployment -> Web app**.
5. Set **Execute as: Me** and **Who has access: Anyone**.
6. Deploy and copy the URL ending in `/exec`.
7. If you edit `Code.gs` later, use **Deploy -> Manage deployments -> Edit -> New version -> Deploy**.

## 2. Deploy to Vercel
1. Push this folder to a GitHub repository, or import the project into Vercel.
2. In Vercel open **Project -> Settings -> Environment Variables**.
3. Add:
   - Name: `GAS_WEB_APP_URL`
   - Value: your deployed Google Apps Script URL ending in `/exec`
   - Environment: Production (also add Preview if you test Preview deployments)
4. Save, then **Redeploy** the project so the function receives the environment variable.
5. Open `https://YOUR-PROJECT.vercel.app/api/dtr` in a browser. It should return JSON with `success: true` and the spreadsheet name.
6. Open the main Vercel URL. The browser now calls `/api/dtr` on the same Vercel domain; Vercel calls Google Apps Script server-side.

## 3. Important checks
- Do not put the Apps Script URL in `app.js`; it belongs in the Vercel environment variable.
- Do not use `mode: "no-cors"`; that creates an unreadable opaque response and the app cannot inspect success/errors.
- The Apps Script deployment must be accessible to Anyone, and it must point to the intended spreadsheet.
- If `/api/dtr` reports a missing environment variable, add it in Vercel and redeploy.
- If it reports a non-JSON response, check Apps Script deployment permissions and redeploy the Apps Script Web App.
- GPS requires HTTPS and user permission. GPS/IP lookup failures should not prevent a punch from being submitted when `REQUIRE_GPS` is `false`.

## 4. Default access
- Default Admin PIN: `1234` (change it in the Settings sheet after setup).
- Sample employee: `EMP-001` (created by `setupDatabase()` if the Employees sheet is empty).

## 5. Security note
This is a starter DTR. Before using it for real employee records, change the default Admin PIN, add stronger authentication/rate limiting, and review employee PIN handling and access controls.
