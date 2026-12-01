const SHEET_LOGS = "Logs";
const SHEET_EMPLOYEES = "Employees";
const SHEET_SETTINGS = "Settings";
const DEFAULT_ADMIN_PIN = "1234";
const SPREADSHEET_ID = "1YHTg0anCqxFAfsPD8iDneYFY56Y_NyH5pg2NRN048c0";

function getTargetSpreadsheet() {
  if (SPREADSHEET_ID && String(SPREADSHEET_ID).trim() !== "") {
    return SpreadsheetApp.openById(String(SPREADSHEET_ID).trim());
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error("Walang naka-set na SPREADSHEET_ID para sa standalone script.");
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function setupDatabase() {
  const ss = getTargetSpreadsheet();

  let logSheet = ss.getSheetByName(SHEET_LOGS);
  if (!logSheet) {
    logSheet = ss.insertSheet(SHEET_LOGS);
  }
  const logHeaders = [
    "TimestampISO",
    "Date",
    "Time",
    "EmployeeID",
    "EmployeeName",
    "PunchType",
    "WorkMode",
    "GPS_Coords",
    "GPS_Address",
    "IP_Address",
    "IP_Location",
    "Remarks"
  ];
  if (logSheet.getLastRow() === 0) {
    logSheet.appendRow(logHeaders);
  } else {
    logSheet.getRange(1, 1, 1, logHeaders.length).setValues([logHeaders]);
  }
  logSheet.setFrozenRows(1);

  let empSheet = ss.getSheetByName(SHEET_EMPLOYEES);
  if (!empSheet) {
    empSheet = ss.insertSheet(SHEET_EMPLOYEES);
  }
  const empHeaders = ["EmployeeID", "FullName", "Department", "PIN", "Status"];
  if (empSheet.getLastRow() === 0) {
    empSheet.appendRow(empHeaders);
  } else {
    empSheet.getRange(1, 1, 1, empHeaders.length).setValues([empHeaders]);
  }
  empSheet.setFrozenRows(1);

  if (empSheet.getLastRow() < 2) {
    empSheet.appendRow(["EMP-001", "Juan Dela Cruz", "Operations", "", "ACTIVE"]);
  }

  let settingsSheet = ss.getSheetByName(SHEET_SETTINGS);
  if (!settingsSheet) {
    settingsSheet = ss.insertSheet(SHEET_SETTINGS);
  }
  const settingsHeaders = ["Key", "Value"];
  if (settingsSheet.getLastRow() === 0) {
    settingsSheet.appendRow(settingsHeaders);
  } else {
    settingsSheet.getRange(1, 1, 1, settingsHeaders.length).setValues([settingsHeaders]);
  }
  settingsSheet.setFrozenRows(1);

  const settingsData = settingsSheet.getDataRange().getValues();
  let hasAdminPin = false;
  for (let i = 1; i < settingsData.length; i++) {
    if (String(settingsData[i][0]).trim() === "admin_pin") {
      hasAdminPin = true;
      break;
    }
  }
  if (!hasAdminPin) {
    settingsSheet.appendRow(["admin_pin", DEFAULT_ADMIN_PIN]);
  }

  const sheet1 = ss.getSheetByName("Sheet1");
  if (sheet1 && ss.getSheets().length > 1) {
    ss.deleteSheet(sheet1);
  }

  return { success: true, message: "Database setup completed." };
}

function getAdminPin(ss) {
  const settingsSheet = ss.getSheetByName(SHEET_SETTINGS);
  if (!settingsSheet) return DEFAULT_ADMIN_PIN;
  const rows = settingsSheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === "admin_pin") {
      const val = String(rows[i][1]).trim();
      if (val !== "") return val;
    }
  }
  return DEFAULT_ADMIN_PIN;
}

function findEmployee(ss, empId) {
  const empSheet = ss.getSheetByName(SHEET_EMPLOYEES);
  if (!empSheet) return null;
  const rows = empSheet.getDataRange().getValues();
  const targetId = String(empId || "").trim().toUpperCase();
  for (let i = 1; i < rows.length; i++) {
    const id = String(rows[i][0] || "").trim().toUpperCase();
    if (id === targetId) {
      return {
        rowIndex: i + 1,
        empId: id,
        fullName: String(rows[i][1] || "").trim(),
        department: String(rows[i][2] || "").trim(),
        pin: String(rows[i][3] || "").trim(),
        status: String(rows[i][4] || "ACTIVE").trim().toUpperCase()
      };
    }
  }
  return null;
}

function formatDateYmd(dateObj, tz) {
  return Utilities.formatDate(dateObj, tz, "yyyy-MM-dd");
}

function formatTime12h(dateObj, tz) {
  return Utilities.formatDate(dateObj, tz, "hh:mm:ss a");
}

function doGet(e) {
  try {
    const ss = getTargetSpreadsheet();
    return jsonResponse({
      success: true,
      message: "DTR Apps Script API is active.",
      spreadsheetName: ss.getName()
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      message: err && err.message ? err.message : "Error in doGet"
    });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ success: false, message: "Empty request body." });
    }

    const payload = JSON.parse(e.postData.contents);
    const action = String(payload.action || "").trim();
    const ss = getTargetSpreadsheet();
    const tz = ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone() || "Asia/Manila";

    if (action === "getTodayLogs") {
      return handleGetTodayLogs(ss, tz);
    }

    if (action === "recordPunch") {
      return handleRecordPunch(ss, tz, payload);
    }

    if (action === "adminGetLogs") {
      return handleAdminGetLogs(ss, tz, payload);
    }

    if (action === "adminSaveEmployee") {
      return handleAdminSaveEmployee(ss, payload);
    }

    return jsonResponse({ success: false, message: "Unknown action: " + action });
  } catch (err) {
    return jsonResponse({
      success: false,
      message: err && err.message ? err.message : "Unexpected server error."
    });
  }
}

function handleGetTodayLogs(ss, tz) {
  const logSheet = ss.getSheetByName(SHEET_LOGS);
  if (!logSheet || logSheet.getLastRow() < 2) {
    return jsonResponse({ success: true, logs: [] });
  }

  const now = new Date();
  const todayStr = formatDateYmd(now, tz);
  const rows = logSheet.getDataRange().getValues();
  const logs = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    let rowDateStr = "";
    if (r[1] instanceof Date) {
      rowDateStr = formatDateYmd(r[1], tz);
    } else {
      rowDateStr = String(r[1] || "").trim();
    }

    if (rowDateStr === todayStr) {
      let timeStr = r[2] instanceof Date ? formatTime12h(r[2], tz) : String(r[2] || "");
      logs.push({
        time: timeStr,
        empId: String(r[3] || ""),
        name: String(r[4] || ""),
        punchType: String(r[5] || ""),
        workMode: String(r[6] || ""),
        gpsCoords: String(r[7] || ""),
        gpsAddress: String(r[8] || "")
      });
    }
  }

  logs.reverse();
  return jsonResponse({ success: true, logs: logs });
}

function handleRecordPunch(ss, tz, payload) {
  const empId = String(payload.empId || "").trim().toUpperCase();
  const empPin = String(payload.empPin || "").trim();
  const punchType = String(payload.punchType || "").trim().toUpperCase();
  const workMode = String(payload.workMode || "On-Site / Office").trim();
  const remarks = String(payload.remarks || "").trim();

  if (!empId) {
    return jsonResponse({ success: false, message: "Employee ID is required." });
  }
  if (!punchType) {
    return jsonResponse({ success: false, message: "Punch type is required." });
  }

  const loc = payload.location || {};
  const gps = loc.gps || {};

  if (!gps.available || gps.lat == null || gps.lng == null) {
    return jsonResponse({
      success: false,
      message: "Device GPS location is required. Please turn on GPS and allow browser location."
    });
  }

  const emp = findEmployee(ss, empId);
  if (!emp) {
    return jsonResponse({ success: false, message: "Employee ID '" + empId + "' not found." });
  }
  if (emp.status !== "ACTIVE") {
    return jsonResponse({ success: false, message: "Employee '" + empId + "' is not ACTIVE." });
  }
  if (emp.pin !== "" && emp.pin !== empPin) {
    return jsonResponse({ success: false, message: "Invalid 4-digit PIN for " + empId + "." });
  }

  let logSheet = ss.getSheetByName(SHEET_LOGS);
  if (!logSheet) {
    setupDatabase();
    logSheet = ss.getSheetByName(SHEET_LOGS);
  }

  const now = new Date();
  const isoStr = now.toISOString();
  const dateStr = formatDateYmd(now, tz);
  const timeStr = formatTime12h(now, tz);

  const accSuffix = gps.accuracy != null ? " (±" + Math.round(Number(gps.accuracy)) + "m)" : "";
  const gpsCoords = Number(gps.lat).toFixed(6) + ", " + Number(gps.lng).toFixed(6) + accSuffix;
  const gpsAddress = String(gps.address || gpsCoords);

  logSheet.appendRow([
    isoStr,
    dateStr,
    timeStr,
    emp.empId,
    emp.fullName,
    punchType,
    workMode,
    gpsCoords,
    gpsAddress,
    "Device GPS Only",
    "Device GPS Only",
    remarks
  ]);

  return jsonResponse({
    success: true,
    employeeName: emp.fullName,
    date: dateStr,
    time: timeStr,
    punchType: punchType
  });
}

function handleAdminGetLogs(ss, tz, payload) {
  const adminPin = String(payload.adminPin || "").trim();
  const expectedPin = getAdminPin(ss);

  if (!adminPin || adminPin !== expectedPin) {
    return jsonResponse({ success: false, message: "Invalid Admin PIN." });
  }

  const logSheet = ss.getSheetByName(SHEET_LOGS);
  if (!logSheet || logSheet.getLastRow() < 2) {
    return jsonResponse({ success: true, logs: [] });
  }

  let dateFrom = String(payload.dateFrom || payload.date || "").trim();
  let dateTo = String(payload.dateTo || payload.date || "").trim();

  if (dateFrom && !payload.dateTo && !payload.date) {
    dateTo = "";
  }

  if (dateFrom && dateTo && dateFrom > dateTo) {
    const tmp = dateFrom;
    dateFrom = dateTo;
    dateTo = tmp;
  }

  const userScope = String(payload.userScope || "ALL").trim().toUpperCase();
  const filterQuery = userScope === "ALL" ? "" : String(payload.query || "").trim().toLowerCase();

  const rows = logSheet.getDataRange().getValues();
  const logs = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const dateStr = r[1] instanceof Date ? formatDateYmd(r[1], tz) : String(r[1] || "").trim();
    const timeStr = r[2] instanceof Date ? formatTime12h(r[2], tz) : String(r[2] || "").trim();
    const empId = String(r[3] || "").trim();
    const name = String(r[4] || "").trim();

    if (dateFrom && dateStr < dateFrom) continue;
    if (dateTo && dateStr > dateTo) continue;

    if (filterQuery) {
      const hay = (empId + " " + name + " " + String(r[5] || "") + " " + String(r[6] || "")).toLowerCase();
      if (hay.indexOf(filterQuery) === -1) continue;
    }

    logs.push({
      date: dateStr,
      time: timeStr,
      empId: empId,
      name: name,
      punchType: String(r[5] || ""),
      workMode: String(r[6] || ""),
      gpsCoords: String(r[7] || ""),
      gpsAddress: String(r[8] || ""),
      remarks: String(r[11] || "")
    });
  }

  logs.reverse();
  return jsonResponse({ success: true, logs: logs });
}

function handleAdminSaveEmployee(ss, payload) {
  const adminPin = String(payload.adminPin || "").trim();
  const expectedPin = getAdminPin(ss);

  if (!adminPin || adminPin !== expectedPin) {
    return jsonResponse({ success: false, message: "Unauthorized: Invalid Admin PIN." });
  }

  const empId = String(payload.empId || "").trim().toUpperCase();
  const fullName = String(payload.name || "").trim();
  const department = String(payload.department || "").trim();
  const pin = String(payload.pin || "").trim();

  if (!empId || !fullName) {
    return jsonResponse({ success: false, message: "Employee ID and Full Name are required." });
  }

  let empSheet = ss.getSheetByName(SHEET_EMPLOYEES);
  if (!empSheet) {
    setupDatabase();
    empSheet = ss.getSheetByName(SHEET_EMPLOYEES);
  }

  const existing = findEmployee(ss, empId);
  if (existing) {
    empSheet.getRange(existing.rowIndex, 1, 1, 5).setValues([
      [empId, fullName, department, pin, "ACTIVE"]
    ]);
    return jsonResponse({ success: true, message: "Updated employee " + empId + " (" + fullName + ")." });
  } else {
    empSheet.appendRow([empId, fullName, department, pin, "ACTIVE"]);
    return jsonResponse({ success: true, message: "Added new employee " + empId + " (" + fullName + ")." });
  }
}
