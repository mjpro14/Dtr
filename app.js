/**
 * CONFIGURATION
 * Replace GAS_WEB_APP_URL with your deployed Google Apps Script Web App URL.
 */
const CONFIG = {
  GAS_WEB_APP_URL: "https://script.google.com/macros/s/AKfycbxPBJKn51tXjXtjobURjHfvq5T0vQN7YQqt1Vqk8WKXjv1iUlp8bVubxUl1jZEEnuSyaw/exec",
  REQUIRE_GPS: false // Set true to block punches if browser GPS is denied
};

// Global Location State ("Both" = GPS + IP)
const locationState = {
  gps: {
    available: false,
    lat: null,
    lng: null,
    accuracy: null,
    address: "GPS unavailable"
  },
  ip: {
    address: "Unknown",
    city: "",
    region: "",
    country: "",
    isp: ""
  }
};

let adminPinSession = null;
let cachedAdminLogs = [];

/* ==========================================================================
   1. INITIALIZATION & CLOCK
   ========================================================================== */
document.addEventListener("DOMContentLoaded", () => {
  startLiveClock();
  initTabs();
  detectBothLocations();
  bindEvents();
  loadTodayLogs();
});

function startLiveClock() {
  const timeEl = document.getElementById("live-time");
  const dateEl = document.getElementById("live-date");

  const update = () => {
    const now = new Date();
    timeEl.textContent = now.toLocaleTimeString("en-US", { hour12: true });
    dateEl.textContent = now.toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric"
    });
  };
  update();
  setInterval(update, 1000);
}

function initTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const views = document.querySelectorAll(".view");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("active"));
      views.forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.target).classList.add("active");
    });
  });
}

/* ==========================================================================
   2. LOCATION CAPTURE (BOTH GPS + IP GEOLOCATION)
   ========================================================================== */
async function detectBothLocations() {
  const dot = document.getElementById("loc-dot");
  const text = document.getElementById("loc-text");
  dot.className = "status-indicator pending";
  text.textContent = "Acquiring GPS coordinates & IP network info...";

  await Promise.allSettled([fetchIpLocation(), fetchGpsLocation()]);

  const gpsSummary = locationState.gps.available
    ? `GPS: ${locationState.gps.lat.toFixed(5)}, ${locationState.gps.lng.toFixed(5)}`
    : "GPS: Denied/Unavailable";
  const ipSummary = `IP: ${locationState.ip.address}${locationState.ip.city ? ` (${locationState.ip.city})` : ""}`;

  text.textContent = `${gpsSummary} | ${ipSummary}`;
  dot.className =
    locationState.gps.available || locationState.ip.address !== "Unknown"
      ? "status-indicator ready"
      : "status-indicator error";
}

async function fetchIpLocation() {
  try {
    const res = await fetch("https://ipapi.co/json/");
    if (!res.ok) throw new Error("IP lookup failed");
    const data = await res.json();
    locationState.ip = {
      address: data.ip || "Unknown",
      city: data.city || "",
      region: data.region || "",
      country: data.country_name || "",
      isp: data.org || ""
    };
  } catch (err) {
    // Fallback IP lookup
    try {
      const res2 = await fetch("https://api.ipify.org?format=json");
      const data2 = await res2.json();
      locationState.ip.address = data2.ip || "Unknown";
    } catch (_) {
      locationState.ip.address = "Unavailable";
    }
  }
}

function fetchGpsLocation() {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      locationState.gps.address = "Geolocation not supported";
      return resolve();
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        locationState.gps.available = true;
        locationState.gps.lat = latitude;
        locationState.gps.lng = longitude;
        locationState.gps.accuracy = Math.round(accuracy);

        // Reverse geocode via OpenStreetMap Nominatim
        try {
          const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`;
          const res = await fetch(url, { headers: { "Accept-Language": "en" } });
          const geo = await res.json();
          locationState.gps.address = geo.display_name || `${latitude}, ${longitude}`;
        } catch (_) {
          locationState.gps.address = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
        }
        resolve();
      },
      (err) => {
        locationState.gps.available = false;
        locationState.gps.address = `GPS Error: ${err.message}`;
        resolve();
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

/* ==========================================================================
   3. GOOGLE APPS SCRIPT API CLIENT (CORS-SAFE POST & GET)
   ========================================================================== */
async function callAppsScript(payload) {
  if (CONFIG.GAS_WEB_APP_URL.includes("YOUR_DEPLOYMENT_ID")) {
    throw new Error("Please configure your Google Apps Script URL in app.js.");
  }

  // Using text/plain avoids CORS preflight OPTIONS requests on Google Apps Script
  const response = await fetch(CONFIG.GAS_WEB_APP_URL, {
    method: "POST",
    redirect: "follow",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json();
  if (!data.success) {
    throw new Error(data.message || "Server returned an error.");
  }
  return data;
}

/* ==========================================================================
   4. EVENT HANDLERS & PUNCH SUBMISSION
   ========================================================================== */
function bindEvents() {
  document.getElementById("btn-refresh-loc").addEventListener("click", detectBothLocations);
  document.getElementById("btn-reload-today").addEventListener("click", loadTodayLogs);

  // Punch buttons
  document.querySelectorAll(".punch-grid .btn").forEach((btn) => {
    btn.addEventListener("click", () => handlePunch(btn.dataset.action));
  });

  // Admin Login
  document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = document.getElementById("admin-pin-input").value.trim();
    const errEl = document.getElementById("admin-login-error");
    errEl.classList.add("hidden");

    try {
      const res = await callAppsScript({ action: "adminGetLogs", adminPin: pin });
      adminPinSession = pin;
      document.getElementById("admin-login-box").classList.add("hidden");
      document.getElementById("admin-dashboard").classList.remove("hidden");
      cachedAdminLogs = res.logs || [];
      renderAdminLogs(cachedAdminLogs);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    }
  });

  // Admin Toolbar Actions
  document.getElementById("btn-admin-refresh").addEventListener("click", fetchAdminLogs);
  document.getElementById("btn-export-csv").addEventListener("click", exportAdminCsv);
  document.getElementById("btn-admin-logout").addEventListener("click", () => {
    adminPinSession = null;
    document.getElementById("admin-pin-input").value = "";
    document.getElementById("admin-dashboard").classList.add("hidden");
    document.getElementById("admin-login-box").classList.remove("hidden");
  });

  // Add Employee Form
  document.getElementById("add-emp-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      action: "adminSaveEmployee",
      adminPin: adminPinSession,
      empId: document.getElementById("new-emp-id").value.trim().toUpperCase(),
      name: document.getElementById("new-emp-name").value.trim(),
      department: document.getElementById("new-emp-dept").value.trim(),
      pin: document.getElementById("new-emp-pin").value.trim()
    };

    try {
      const res = await callAppsScript(payload);
      alert(res.message);
      e.target.reset();
    } catch (err) {
      alert("Error: " + err.message);
    }
  });
}

async function handlePunch(punchType) {
  const empId = document.getElementById("emp-id").value.trim().toUpperCase();
  const empPin = document.getElementById("emp-pin").value.trim();
  const workMode = document.getElementById("work-mode").value;
  const remarks = document.getElementById("remarks").value.trim();

  if (!empId) {
    return showToast("Please enter your Employee ID.", "error");
  }

  if (CONFIG.REQUIRE_GPS && !locationState.gps.available) {
    return showToast("GPS location is required. Please enable location permissions.", "error");
  }

  const buttons = document.querySelectorAll(".punch-grid .btn");
  buttons.forEach((b) => (b.disabled = true));

  try {
    // Refresh location right before logging
    await detectBothLocations();

    const payload = {
      action: "recordPunch",
      empId,
      empPin,
      punchType,
      workMode,
      remarks,
      clientTimestamp: new Date().toISOString(),
      location: locationState
    };

    const res = await callAppsScript(payload);
    showToast(`${punchType} recorded for ${res.employeeName || empId} at ${res.time}`, "success");
    document.getElementById("remarks").value = "";
    loadTodayLogs();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

function showToast(message, type) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = `toast ${type}`;
  setTimeout(() => toast.classList.add("hidden"), 6000);
}

/* ==========================================================================
   5. TABLE RENDERING & CSV EXPORT
   ========================================================================== */
async function loadTodayLogs() {
  const tbody = document.getElementById("today-logs-body");
  try {
    const res = await callAppsScript({ action: "getTodayLogs" });
    const logs = res.logs || [];
    if (!logs.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted center">No punches recorded today.</td></tr>`;
      return;
    }
    tbody.innerHTML = logs
      .map(
        (row) => `
      <tr>
        <td><strong>${escapeHtml(row.time)}</strong></td>
        <td>${escapeHtml(row.empId)} - ${escapeHtml(row.name)}</td>
        <td>${formatActionTag(row.punchType)}</td>
        <td>${escapeHtml(row.workMode)}</td>
        <td>
          <div><small><strong>GPS:</strong> ${escapeHtml(row.gpsCoords)}</small></div>
          <div><small><strong>IP:</strong> ${escapeHtml(row.ipAddress)}</small></div>
        </td>
      </tr>`
      )
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" class="error-text center">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function fetchAdminLogs() {
  if (!adminPinSession) return;
  const dateFilter = document.getElementById("filter-date").value;
  const empFilter = document.getElementById("filter-emp").value.trim();

  try {
    const res = await callAppsScript({
      action: "adminGetLogs",
      adminPin: adminPinSession,
      date: dateFilter,
      query: empFilter
    });
    cachedAdminLogs = res.logs || [];
    renderAdminLogs(cachedAdminLogs);
  } catch (err) {
    alert("Failed to load logs: " + err.message);
  }
}

function renderAdminLogs(logs) {
  const tbody = document.getElementById("admin-logs-body");
  document.getElementById("record-count").textContent = `${logs.length} records`;

  if (!logs.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="muted center">No matching records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = logs
    .map(
      (r) => `
    <tr>
      <td>${escapeHtml(r.date)}</td>
      <td><strong>${escapeHtml(r.time)}</strong></td>
      <td>${escapeHtml(r.empId)}</td>
      <td>${escapeHtml(r.name)}</td>
      <td>${formatActionTag(r.punchType)}</td>
      <td>${escapeHtml(r.workMode)}</td>
      <td>
        <div><strong>${escapeHtml(r.gpsCoords)}</strong></div>
        <small class="muted">${escapeHtml(r.gpsAddress)}</small>
      </td>
      <td>
        <div><strong>${escapeHtml(r.ipAddress)}</strong></div>
        <small class="muted">${escapeHtml(r.ipLocation)}</small>
      </td>
      <td>${escapeHtml(r.remarks)}</td>
    </tr>`
    )
    .join("");
}

function exportAdminCsv() {
  if (!cachedAdminLogs.length) return alert("No records to export.");

  const headers = [
    "Date",
    "Time",
    "Employee ID",
    "Name",
    "Action",
    "Work Mode",
    "GPS Coordinates",
    "GPS Address",
    "IP Address",
    "IP Location",
    "Remarks"
  ];

  const rows = cachedAdminLogs.map((r) => [
    r.date,
    r.time,
    r.empId,
    r.name,
    r.punchType,
    r.workMode,
    r.gpsCoords,
    r.gpsAddress,
    r.ipAddress,
    r.ipLocation,
    r.remarks
  ]);

  const csvContent =
    "data:text/csv;charset=utf-8," +
    [headers, ...rows]
      .map((e) => e.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(","))
      .join("
");

  const link = document.createElement("a");
  link.setAttribute("href", encodeURI(csvContent));
  link.setAttribute("download", `DTR_Export_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function formatActionTag(type) {
  const t = String(type || "").toUpperCase();
  if (t.includes("IN") && !t.includes("BREAK")) return `<span class="tag tag-in">${escapeHtml(t)}</span>`;
  if (t.includes("OUT") && !t.includes("BREAK")) return `<span class="tag tag-out">${escapeHtml(t)}</span>`;
  return `<span class="tag tag-break">${escapeHtml(t)}</span>`;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
