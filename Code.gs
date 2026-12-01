/**
 * DTR System - Google Apps Script Backend
 * Sheets Auto-Created:
 *  1. Logs      (Attendance records with GPS + IP data)
 *  2. Employees (Employee directory & optional PINs)
 *  3. Settings  (Default Admin configuration)
 */

const SHEET_LOGS = "Logs";
const SHEET_EMPLOYEES = "Employees";
const SHEET_SETTINGS = "Settings";
const DEFAULT_ADMIN_PIN = "1234"; // Change in the "Settings" tab after first run

/**
 * Run this once manually in Apps Script Editor to initialize sheets & default admin
 */
function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Logs Sheet
  let logSheet = ss.getSheetByName(SHEET_LOGS);
  if (!logSheet) {
    logSheet = ss.insertSheet(SHEET_LOGS);
    logSheet.appendRow([
      "TimestampISO",
      "Date",
      "Time",
      "EmployeeID",
      "EmployeeName",
      "PunchType",
      "WorkMode",
      "GPS_Coordinates",
      "GPS_Address",
      "IP_Address",
      "IP_Location",
      "Remarks"
    ]);
    logSheet.setFrozenRows(1);
  }

  // 2. Employees Sheet
  let empSheet = ss.getSheetByName(SHEET_EMPLOYEES);
  if (!empSheet) {
    empSheet = ss.insertSheet(SHEET_EMPLOYEES);
    empSheet.appendRow(["EmployeeID", "FullName", "Department", "PIN", "Status"]);
    empSheet.appendRow(["EMP-001", "Juan Dela Cruz", "Operations", "", "ACTIVE"]);
    empSheet.setFrozenRows(1);
  }

  // 3. Settings Sheet (Default Admin Setup)
  let setSheet = ss.getSheetByName(SHEET_SETTINGS);
  if (!setSheet) {
    setSheet = ss.insertSheet(SHEET_SETTINGS);
    setSheet.appendRow(["Key", "Value", "Description"]);
    setSheet.appendRow(["ADMIN_PIN", DEFAULT_ADMIN_PIN, "PIN required to access Admin Dashboard"]);
    setSheet.appendRow(["TIMEZONE", Session.getScriptTimeZone(), "Timezone for DTR timestamps"]);
    setSheet.appendRow(["ALLOW_UNREGISTERED_IDS", "TRUE", "TRUE = auto-accept new IDs; FALSE = require Employees sheet entry"]);
    setSheet.setFrozenRows(1);
  }
}

function doGet(e) {
  return jsonResponse({
    success: true,
    message: "DTR Apps Script API is active. Use POST requests to interact."
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);

  try {
    setupDatabase(); // Ensures sheets exist
    const body = JSON.parse(e.postData.contents || "{}");
    const action = body.action;

    switch (action) {
      case "recordPunch":
        return handleRecordPunch(body);
      case "getTodayLogs":
        return handleGetTodayLogs();
      case "adminGetLogs":
        return handleAdminGetLogs(body);
      case "adminSaveEmployee":
        return handleAdminSaveEmployee(body);
      default:
        return jsonResponse({ success: false, message: "Unknown action: " + action });
    }
  } catch (err) {
    return jsonResponse({ success: false, message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

/* ==========================================================================
   ACTION HANDLERS
   ========================================================================== */
function handleRecordPunch(body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(SHEET_LOGS);
  const empSheet = ss.getSheetByName(SHEET_EMPLOYEES);
  const settings = getSettingsMap();

  const empId = String(body.empId || "").trim().toUpperCase();
  const empPin = String(body.empPin || "").trim();
  const punchType = String(body.punchType || "").trim().toUpperCase();
  const workMode = String(body.workMode || "On-Site").trim();
  const remarks = String(body.remarks || "").trim();

  if (!empId || !punchType) {
    return jsonResponse({ success: false, message: "Employee ID and Punch Type are required." });
  }

  // Validate employee against Employees sheet
  const employee = findEmployee(empSheet, empId);
  if (!employee && settings.ALLOW_UNREGISTERED_IDS !== "TRUE") {
    return jsonResponse({ success: false, message: `Employee ID ${empId} is not registered.` });
  }
  if (employee) {
    if (employee.status !== "ACTIVE") {
      return jsonResponse({ success: false, message: `Employee ${empId} is inactive.` });
    }
    if (employee.pin && employee.pin !== empPin) {
      return jsonResponse({ success: false, message: "Invalid Employee PIN." });
    }
  }

  const tz = settings.TIMEZONE || Session.getScriptTimeZone();
  const now = new Date();
  const dateStr = Utilities.formatDate(now, tz, "yyyy-MM-dd");
  const timeStr = Utilities.formatDate(now, tz, "hh:mm:ss a");
  const isoStr = now.toISOString();

  // Extract Both GPS & IP Location Details
  const loc = body.location || {};
  const gps = loc.gps || {};
  const ip = loc.ip || {};

  const gpsCoords = gps.available && gps.lat != null
    ? `${Number(gps.lat).toFixed(6)}, ${Number(gps.lng).toFixed(6)} (±${gps.accuracy || 0}m)`
    : "Unavailable";
  const gpsAddress = gps.address || "N/A";
  const ipAddress = ip.address || "Unknown";
  const ipLocation = [ip.city, ip.region, ip.country, ip.isp].filter(Boolean).join(", ") || "N/A";

  const empName = employee ? employee.name : "Unregistered User";

  logSheet.appendRow([
    isoStr,
    dateStr,
    timeStr,
    empId,
    empName,
    punchType,
    workMode,
    gpsCoords,
    gpsAddress,
    ipAddress,
    ipLocation,
    remarks
  ]);

  return jsonResponse({
    success: true,
    message: "Punch recorded successfully.",
    employeeName: empName,
    date: dateStr,
    time: timeStr
  });
}

function handleGetTodayLogs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(SHEET_LOGS);
  const settings = getSettingsMap();
  const tz = settings.TIMEZONE || Session.getScriptTimeZone();
  const todayStr = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");

  const data = logSheet.getDataRange().getValues();
  const logs = [];

  for (let i = data.length - 1; i >= 1; i--) {
    const rowDate = formatCellDate(data[i][1], tz);
    if (rowDate === todayStr) {
      logs.push(mapRowToLogObject(data[i], tz));
    }
    if (logs.length >= 25) break; // Limit public feed to latest 25
  }

  return jsonResponse({ success: true, logs });
}

function handleAdminGetLogs(body) {
  if (!verifyAdminPin(body.adminPin)) {
    return jsonResponse({ success: false, message: "Invalid Admin PIN." });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(SHEET_LOGS);
  const settings = getSettingsMap();
  const tz = settings.TIMEZONE || Session.getScriptTimeZone();

  const filterDate = String(body.date || "").trim();
  const query = String(body.query || "").trim().toLowerCase();

  const data = logSheet.getDataRange().getValues();
  const logs = [];

  for (let i = data.length - 1; i >= 1; i--) {
    const item = mapRowToLogObject(data[i], tz);
    if (filterDate && item.date !== filterDate) continue;
    if (
      query &&
      !item.empId.toLowerCase().includes(query) &&
      !item.name.toLowerCase().includes(query)
    ) {
      continue;
    }
    logs.push(item);
  }

  return jsonResponse({ success: true, logs });
}

function handleAdminSaveEmployee(body) {
  if (!verifyAdminPin(body.adminPin)) {
    return jsonResponse({ success: false, message: "Invalid Admin PIN." });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const empSheet = ss.getSheetByName(SHEET_EMPLOYEES);
  const empId = String(body.empId || "").trim().toUpperCase();
  const name = String(body.name || "").trim();
  const dept = String(body.department || "").trim();
  const pin = String(body.pin || "").trim();

  if (!empId || !name) {
    return jsonResponse({ success: false, message: "Employee ID and Full Name are required." });
  }

  const rows = empSheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === empId) {
      empSheet.getRange(i + 1, 2, 1, 4).setValues([[name, dept, pin, "ACTIVE"]]);
      return jsonResponse({ success: true, message: `Updated employee ${empId}.` });
    }
  }

  empSheet.appendRow([empId, name, dept, pin, "ACTIVE"]);
  return jsonResponse({ success: true, message: `Added employee ${empId}.` });
}

/* ==========================================================================
   HELPERS
   ========================================================================== */
function verifyAdminPin(pin) {
  const settings = getSettingsMap();
  const expected = String(settings.ADMIN_PIN || DEFAULT_ADMIN_PIN).trim();
  return String(pin || "").trim() === expected;
}

function getSettingsMap() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const setSheet = ss.getSheetByName(SHEET_SETTINGS);
  const rows = setSheet.getDataRange().getValues();
  const map = {};
  for (let i = 1; i < rows.length; i++) {
    map[String(rows[i][0]).trim()] = String(rows[i][1]).trim();
  }
  return map;
}

function findEmployee(empSheet, empId) {
  const rows = empSheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === empId) {
      return {
        empId: String(rows[i][0]).trim(),
        name: String(rows[i][1]).trim(),
        department: String(rows[i][2]).trim(),
        pin: String(rows[i][3]).trim(),
        status: String(rows[i][4]).trim().toUpperCase()
      };
    }
  }
  return null;
}

function mapRowToLogObject(row, tz) {
  return {
    timestampIso: row[0],
    date: formatCellDate(row[1], tz),
    time: String(row[2]),
    empId: String(row[3]),
    name: String(row[4]),
    punchType: String(row[5]),
    workMode: String(row[6]),
    gpsCoords: String(row[7]),
    gpsAddress: String(row[8]),
    ipAddress: String(row[9]),
    ipLocation: String(row[10]),
    remarks: String(row[11] || "")
  };
}

function formatCellDate(val, tz) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, tz, "yyyy-MM-dd");
  }
  return String(val);
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
