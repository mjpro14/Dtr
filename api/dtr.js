// Vercel Serverless Function: same-origin proxy to Google Apps Script.
// Set GAS_WEB_APP_URL in Vercel Project Settings -> Environment Variables.

const GAS_WEB_APP_URL = process.env.GAS_WEB_APP_URL;

function sendJson(res, status, payload) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.json(payload);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { success: false, message: "Method not allowed." });
  }

  if (!GAS_WEB_APP_URL || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(GAS_WEB_APP_URL)) {
    return sendJson(res, 500, {
      success: false,
      message: "Missing or invalid GAS_WEB_APP_URL environment variable in Vercel."
    });
  }

  try {
    const upstream = await fetch(GAS_WEB_APP_URL, {
      method: req.method,
      headers: req.method === "POST" ? { "Content-Type": "text/plain;charset=utf-8" } : undefined,
      body: req.method === "POST" ? JSON.stringify(req.body || {}) : undefined,
      redirect: "follow",
      cache: "no-store"
    });

    const raw = await upstream.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch (_) {
      return sendJson(res, 502, {
        success: false,
        message: "Google Apps Script returned a non-JSON response. Confirm Web App access is Anyone and redeploy the latest version.",
        upstreamStatus: upstream.status,
        responsePreview: raw.slice(0, 250)
      });
    }

    return sendJson(res, upstream.ok ? 200 : 502, data);
  } catch (err) {
    return sendJson(res, 502, {
      success: false,
      message: "Cannot reach Google Apps Script: " + (err && err.message ? err.message : "upstream request failed")
    });
  }
};
