/**
 * CONFIGURATION
 */
const CONFIG = {
  API_URL: "/api/dtr",
  GOOGLE_SHEET_URL: "https://docs.google.com/spreadsheets/d/1YHTg0anCqxFAfsPD8iDneYFY56Y_NyH5pg2NRN048c0/edit?usp=drivesdk",
  GOOGLE_SHEET_ID: "1YHTg0anCqxFAfsPD8iDneYFY56Y_NyH5pg2NRN048c0",
  REQUIRE_GPS: false
};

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

document.addEventListener("DOMContentLoaded", function () {
  startLiveClock();
  initTabs();
  bindEvents();
  detectBothLocations();
  loadTodayLogs();
});

function startLiveClock() {
  const timeEl = document.getElementById("live-time");
  const dateEl = document.getElementById("live-date");

  function updateClock() {
    try {
      const now = new Date();
      if (timeEl) {
        timeEl.textContent = now.toLocaleTimeString("en-US", { hour12: true });
      }
      if (dateEl) {
        dateEl.textContent = now.toLocaleDateString("en-US", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric"
        });
      }
    } catch (e) {}
  }

  updateClock();
  setInterval(updateClock, 1000);
}

function initTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const views = document.querySelectorAll(".view");

  buttons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      buttons.forEach(function (b) { b.classList.remove("active"); });
      views.forEach(function (v) { v.classList.remove("active"); });
      btn.classList.add("active");
      const target = document.getElementById(btn.dataset.target);
      if (target) target.classList.add("active");
    });
  });
}

async function detectBothLocations() {
  const dot = document.getElementById("loc-dot");
  const text = document.getElementById("loc-text");

  if (dot) dot.className = "status-indicator pending";
  if (text) text.textContent = "Acquiring GPS coordinates & IP network info...";

  try {
    await Promise.allSettled([fetchIpLocation(), fetchGpsLocation()]);
  } catch (e) {}

  const gpsSummary = locationState.gps.available
    ? "GPS: " + Number(locationState.gps.lat).toFixed(5) + ", " + Number(locationState.gps.lng).toFixed(5)
    : "GPS: Denied/Unavailable";

  const cityPart = locationState.ip.city ? " (" + locationState.ip.city + ")" : "";
  const ipSummary = "IP: " + locationState.ip.address + cityPart;

  if (text) {
    text.textContent = gpsSummary + " | " + ipSummary;
  }

  if (dot) {
    const hasAny = locationState.gps.available || (locationState.ip.address && locationState.ip.address !== "Unknown" && locationState.ip.address !== "Unavailable");
    dot.className = hasAny ? "status-indicator ready" : "status-indicator error";
  }
}

async function fetchIpLocation() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 5000);
    const res = await fetch("https://ipapi.co/json/", { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error("ipapi failed");
    const data = await res.json();
    locationState.ip = {
      address: data.ip || "Unknown",
      city: data.city || "",
      region: data.region || "",
      country: data.country_name || "",
      isp: data.org || ""
    };
  } catch (err) {
    try {
      const res2 = await fetch("https://api.ipify.org?format=json");
      const data2 = await res2.json();
      locationState.ip.address = data2.ip || "Unavailable";
    } catch (_) {
      locationState.ip.address = "Unavailable";
    }
  }
}

function fetchGpsLocation() {
  return new Promise(function (resolve) {
    if (!("geolocation" in navigator)) {
      locationState.gps.available = false;
      locationState.gps.address = "Geolocation not supported";
      return resolve();
    }

    const fallbackTimer = setTimeout(function () {
      resolve();
    }, 8000);

    navigator.geolocation.getCurrentPosition(
      async function (pos) {
        clearTimeout(fallbackTimer);
        const latitude = pos.coords.latitude;
        const longitude = pos.coords.longitude;
        const accuracy = pos.coords.accuracy;

        locationState.gps.available = true;
        locationState.gps.lat = latitude;
        locationState.gps.lng = longitude;
        locationState.gps.accuracy = Math.round(accuracy || 0);

        try {
          const url = "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" + latitude + "&lon=" + longitude;
          const res = await fetch(url, { headers: { "Accept-Language": "en" } });
          const geo = await res.json();
          locationState.gps.address = geo.display_name || (latitude.toFixed(6) + ", " + longitude.toFixed(6));
        } catch (_) {
          locationState.gps.address = latitude.toFixed(6) + ", " + longitude.toFixed(6);
        }
        resolve();
      },
      function (err) {
        clearTimeout(fallbackTimer);
        locationState.gps.available = false;
        locationState.gps.address = "GPS Error: " + (err && err.message ? err.message : "Permission denied");
        resolve();
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 0 }
    );
  });
}

async function callAppsScript(payload) {
  let response;
  try {
    response = await fetch(CONFIG.API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store"
    });
  } catch (err) {
    throw new Error("Hindi ma-contact ang DTR API. I-check kung deployed ang Vercel project at may /api/dtr function.");
  }

  const responseText = await response.text();
  let data;
  try {
    data = JSON.parse(responseText);
  } catch (err) {
    throw new Error("Invalid API response (HTTP " + response.status + "). I-check ang Vercel Function Logs at GAS deployment.");
  }

  if (!response.ok) {
    throw new Error(data.message || ("DTR API error: HTTP " + response.status));
  }
  if (!data.success) {
    throw new Error(data.message || "Server returned an error.");
  }
  return data;
}

function bindEvents() {
  const refreshLocBtn = document.getElementById("btn-refresh-loc");
  if (refreshLocBtn) {
    refreshLocBtn.addEventListener("click", detectBothLocations);
  }

  const reloadTodayBtn = document.getElementById("btn-reload-today");
  if (reloadTodayBtn) {
    reloadTodayBtn.addEventListener("click", loadTodayLogs);
  }

  document.querySelectorAll(".punch-grid .btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      handlePunch(btn.dataset.action);
    });
  });

  const adminLoginForm = document.getElementById("admin-login-form");
  if (adminLoginForm) {
    adminLoginForm.addEventListener("submit", async function (e) {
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
  }

  const adminRefreshBtn = document.getElementById("btn-admin-refresh");
  if (adminRefreshBtn) adminRefreshBtn.addEventListener("click", fetchAdminLogs);

  const exportCsvBtn = document.getElementById("btn-export-csv");
  if (exportCsvBtn) exportCsvBtn.addEventListener("click", exportAdminCsv);

  const adminLogoutBtn = document.getElementById("btn-admin-logout");
  if (adminLogoutBtn) {
    adminLogoutBtn.addEventListener("click", function () {
      adminPinSession = null;
      document.getElementById("admin-pin-input").value = "";
      document.getElementById("admin-dashboard").classList.add("hidden");
      document.getElementById("admin-login-box").classList.remove("hidden");
    });
  }

  const addEmpForm = document.getElementById("add-emp-form");
  if (addEmpForm) {
    addEmpForm.addEventListener("submit", async function (e) {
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
  buttons.forEach(function (b) { b.disabled = true; });

  try {
    await detectBothLocations();

    const payload = {
      action: "recordPunch",
      empId: empId,
      empPin: empPin,
      punchType: punchType,
      workMode: workMode,
      remarks: remarks,
      clientTimestamp: new Date().toISOString(),
      location: locationState
    };

    const res = await callAppsScript(payload);
    showToast(punchType + " recorded for " + (res.employeeName || empId) + " at " + res.time, "success");
    document.getElementById("remarks").value = "";
    loadTodayLogs();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    buttons.forEach(function (b) { b.disabled = false; });
  }
}

function showToast(message, type) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.className = "toast " + type;
  setTimeout(function () { toast.classList.add("hidden"); }, 6000);
}

async function loadTodayLogs() {
  const tbody = document.getElementById("today-logs-body");
  if (!tbody) return;
  try {
    const res = await callAppsScript({ action: "getTodayLogs" });
    const logs = res.logs || [];
    if (!logs.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted center">No punches recorded today.</td></tr>';
      return;
    }
    tbody.innerHTML = logs
      .map(function (row) {
        return (
          "<tr>" +
          "<td><strong>" + escapeHtml(row.time) + "</strong></td>" +
          "<td>" + escapeHtml(row.empId) + " - " + escapeHtml(row.name) + "</td>" +
          "<td>" + formatActionTag(row.punchType) + "</td>" +
          "<td>" + escapeHtml(row.workMode) + "</td>" +
          "<td><div><small><strong>GPS:</strong> " + escapeHtml(row.gpsCoords) + "</small></div>" +
          "<div><small><strong>IP:</strong> " + escapeHtml(row.ipAddress) + "</small></div></td>" +
          "</tr>"
        );
      })
      .join("");
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="5" class="muted center">Unable to load today logs yet.</td></tr>';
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
  document.getElementById("record-count").textContent = logs.length + " records";

  if (!logs.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="muted center">No matching records found.</td></tr>';
    return;
  }

  tbody.innerHTML = logs
    .map(function (r) {
      return (
        "<tr>" +
        "<td>" + escapeHtml(r.date) + "</td>" +
        "<td><strong>" + escapeHtml(r.time) + "</strong></td>" +
        "<td>" + escapeHtml(r.empId) + "</td>" +
        "<td>" + escapeHtml(r.name) + "</td>" +
        "<td>" + formatActionTag(r.punchType) + "</td>" +
        "<td>" + escapeHtml(r.workMode) + "</td>" +
        "<td><div><strong>" + escapeHtml(r.gpsCoords) + "</strong></div>" +
        '<small class="muted">' + escapeHtml(r.gpsAddress) + "</small></td>" +
        "<td><div><strong>" + escapeHtml(r.ipAddress) + "</strong></div>" +
        '<small class="muted">' + escapeHtml(r.ipLocation) + "</small></td>" +
        "<td>" + escapeHtml(r.remarks) + "</td>" +
        "</tr>"
      );
    })
    .join("");
}

function exportAdminCsv() {
  if (!cachedAdminLogs.length) return alert("No records to export.");

  const headers = [
    "Date", "Time", "Employee ID", "Name", "Action",
    "Work Mode", "GPS Coordinates", "GPS Address", "IP Address", "IP Location", "Remarks"
  ];

  const rows = cachedAdminLogs.map(function (r) {
    return [
      r.date, r.time, r.empId, r.name, r.punchType,
      r.workMode, r.gpsCoords, r.gpsAddress, r.ipAddress, r.ipLocation, r.remarks
    ];
  });

  const csvContent =
    "data:text/csv;charset=utf-8," +
    [headers].concat(rows)
      .map(function (e) {
        return e.map(function (v) { return '"' + String(v || "").replace(/"/g, '""') + '"'; }).join(",");
      })
      .join("\n");

  const link = document.createElement("a");
  link.setAttribute("href", encodeURI(csvContent));
  link.setAttribute("download", "DTR_Export_" + new Date().toISOString().slice(0, 10) + ".csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function formatActionTag(type) {
  const t = String(type || "").toUpperCase();
  if (t.indexOf("IN") !== -1 && t.indexOf("BREAK") === -1) return '<span class="tag tag-in">' + escapeHtml(t) + "</span>";
  if (t.indexOf("OUT") !== -1 && t.indexOf("BREAK") === -1) return '<span class="tag tag-out">' + escapeHtml(t) + "</span>";
  return '<span class="tag tag-break">' + escapeHtml(t) + "</span>";
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
                                                        }
                              
