/**
 * Dual-Port Linking Server (Zero external dependencies — pure Node.js)
 *
 * - Student Website (port 4173): public site only. Zero admin routes or links.
 * - Private Manager App (port 4174): separate app, password-locked with salted
 *   scrypt hashing and HttpOnly session cookies.
 *
 * Data is stored locally in ./data/store.json and ./data/auth.json (gitignored).
 */

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT_DIR = __dirname;
const MANAGER_DIR = path.join(ROOT_DIR, "private-app");
const DATA_DIR = path.join(ROOT_DIR, "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");
const AUTH_PATH = path.join(DATA_DIR, "auth.json");

const STUDENT_PORT = Number(process.env.STUDENT_PORT || 4173);
const MANAGER_PORT = Number(process.env.MANAGER_PORT || 4174);
const BIND_HOST = process.env.HOST || "127.0.0.1";

const SESSION_COOKIE_NAME = "ss_mgr_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

// In-memory sessions (token -> { createdAt, expiresAt })
const sessions = new Map();

// Known offer catalog (mirrors student site prices)
const OFFER_CATALOG = {
  "physics-maths": {
    id: "physics-maths",
    title: "Physics + Maths E-book",
    price: 3000,
    type: "ebook",
    tutorialSlots: 0,
  },
  "bio-chem": {
    id: "bio-chem",
    title: "Biology + Chemistry E-book",
    price: 3000,
    type: "ebook",
    tutorialSlots: 0,
  },
  "both-ebooks": {
    id: "both-ebooks",
    title: "Both E-books (All 4 Subjects)",
    price: 6000,
    type: "bundle",
    tutorialSlots: 0,
  },
  "tutorial-pm": {
    id: "tutorial-pm",
    title: "Physics + Maths Tutorial",
    price: 10000,
    type: "tutorial",
    tutorialSlots: 1,
  },
  "tutorial-bc": {
    id: "tutorial-bc",
    title: "Biology + Chemistry Tutorial",
    price: 10000,
    type: "tutorial",
    tutorialSlots: 1,
  },
  "tutorial-both": {
    id: "tutorial-both",
    title: "Both Tutorials (All 4 Subjects)",
    price: 20000,
    type: "tutorial",
    tutorialSlots: 1,
  },
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

// Strictly allowlisted public student files (never expose server.js, data/, private-app/)
const PUBLIC_STUDENT_FILES = new Set([
  "/index.html",
  "/styles.css",
  "/modern-app.css",
  "/config.js",
  "/app.js",
]);

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function defaultStore() {
  return {
    settings: {
      tutorialLimit: 5,
      manualSoldOut: false,
      spotsOffset: 0, // optional manual adjustment if spots were filled before using the app
    },
    students: [],
    orders: [],
    notifications: [],
  };
}

function atomicWriteJson(filePath, obj) {
  ensureDataDir();
  const tmp = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function readStore() {
  ensureDataDir();
  if (!fs.existsSync(STORE_PATH)) {
    const fresh = defaultStore();
    atomicWriteJson(STORE_PATH, fresh);
    return fresh;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
    return {
      settings: { ...defaultStore().settings, ...(parsed.settings || {}) },
      students: Array.isArray(parsed.students) ? parsed.students : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    };
  } catch (_) {
    return defaultStore();
  }
}

function writeStore(store) {
  atomicWriteJson(STORE_PATH, store);
}

function readAuth() {
  ensureDataDir();
  if (!fs.existsSync(AUTH_PATH)) {
    return null;
  }
  try {
    const data = JSON.parse(fs.readFileSync(AUTH_PATH, "utf8"));
    if (data && data.salt && data.hash) return data;
    return null;
  } catch (_) {
    return null;
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password, authRecord) {
  if (!authRecord || !authRecord.salt || !authRecord.hash) return false;
  const derived = Buffer.from(hashPassword(password, authRecord.salt), "hex");
  const stored = Buffer.from(authRecord.hash, "hex");
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function computeTutorialStatus(store) {
  const limit = Math.max(1, Number(store.settings.tutorialLimit) || 5);
  const offset = Math.max(0, Number(store.settings.spotsOffset) || 0);
  const paidTutorialCount = store.orders.reduce((sum, o) => {
    if (o.status === "cancelled") return sum;
    return sum + (Number(o.tutorialSlots) || 0);
  }, 0);
  const taken = Math.min(limit, offset + paidTutorialCount);
  const manualSoldOut = Boolean(store.settings.manualSoldOut);
  const isSoldOut = manualSoldOut || taken >= limit;
  return {
    tutorialLimit: limit,
    tutorialSpotsTaken: taken,
    spotsLeft: isSoldOut ? 0 : Math.max(0, limit - taken),
    manualSoldOut,
    isSoldOut,
  };
}

function parseCookies(req) {
  const raw = req.headers.cookie || "";
  const out = {};
  raw.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  });
  return out;
}

function getValidSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  const sess = sessions.get(token);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return { token, ...sess };
}

function createSession() {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  sessions.set(token, { createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}

function sendJson(res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(extraHeaders || {}),
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function serveFile(res, absPath) {
  if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const ext = path.extname(absPath).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const cacheHeader =
    ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp"
      ? "public, max-age=3600"
      : "no-cache";
  res.writeHead(200, {
    "Content-Type": mime,
    "Cache-Control": cacheHeader,
    "X-Content-Type-Options": "nosniff",
  });
  fs.createReadStream(absPath).pipe(res);
}

function sanitizeStr(val, maxLen = 120) {
  return String(val || "").trim().slice(0, maxLen);
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
}

function pushNotification(store, title, message, type) {
  store.notifications.unshift({
    id: makeId("ntf"),
    title: sanitizeStr(title, 90),
    message: sanitizeStr(message, 220),
    type: type || "info",
    read: false,
    createdAt: new Date().toISOString(),
  });
  if (store.notifications.length > 60) {
    store.notifications = store.notifications.slice(0, 60);
  }
}

// ==================== STUDENT SERVER (PORT 4173) ====================

const studentServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${STUDENT_PORT}`);
  const pathname = url.pathname;

  // Public API 1: Live tutorial count & Sold Out flag
  if (pathname === "/api/public/status" && req.method === "GET") {
    const store = readStore();
    return sendJson(res, 200, computeTutorialStatus(store));
  }

  // Public API 2: Quietly register/update a 100-level student profile
  if (pathname === "/api/public/students" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const name = sanitizeStr(body.name, 80);
      const gender = body.gender === "Male" || body.gender === "Female" ? body.gender : "";
      const level = sanitizeStr(body.level, 10);
      const subjects = sanitizeStr(body.subjects, 60);
      const ebookKey = sanitizeStr(body.ebookKey, 30);
      const email = sanitizeStr(body.email, 120).toLowerCase();

      if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return sendJson(res, 400, { error: "Missing required student details." });
      }

      const store = readStore();
      const now = new Date().toISOString();
      const existing = store.students.find((s) => s.email === email);

      if (existing) {
        const changed =
          existing.name !== name ||
          existing.gender !== gender ||
          existing.subjects !== subjects ||
          existing.level !== level;
        existing.name = name;
        existing.gender = gender;
        existing.level = level;
        existing.subjects = subjects;
        existing.ebookKey = ebookKey;
        existing.updatedAt = now;
        if (changed) {
          pushNotification(
            store,
            "Student updated details",
            `${name} (${gender || "—"}, ${subjects || "100 Level"}) updated their profile.`,
            "student"
          );
        }
      } else {
        store.students.unshift({
          id: makeId("stu"),
          name,
          gender,
          level,
          subjects,
          ebookKey,
          email,
          createdAt: now,
          updatedAt: now,
        });
        pushNotification(
          store,
          "New student registered",
          `${name} (${gender || "—"} · ${subjects || "100 Level"}) signed up.`,
          "student"
        );
      }

      writeStore(store);
      return sendJson(res, 200, { ok: true });
    } catch (_) {
      return sendJson(res, 400, { error: "Invalid request." });
    }
  }

  // Never expose any manager/admin routes on the student port
  if (pathname.startsWith("/api/")) {
    return sendJson(res, 404, { error: "Not found" });
  }

  // Serve strictly allowlisted student static assets
  if (pathname === "/" || pathname === "/index.html") {
    return serveFile(res, path.join(ROOT_DIR, "index.html"));
  }

  if (PUBLIC_STUDENT_FILES.has(pathname)) {
    return serveFile(res, path.join(ROOT_DIR, pathname.slice(1)));
  }

  if (pathname.startsWith("/assets/")) {
    const safeName = path.basename(pathname);
    return serveFile(res, path.join(ROOT_DIR, "assets", safeName));
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});

// ==================== PRIVATE MANAGER SERVER (PORT 4174) ====================

function buildDashboardPayload(store) {
  const status = computeTutorialStatus(store);
  const activeOrders = store.orders.filter((o) => o.status !== "cancelled");
  const totalRevenue = activeOrders.reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
  const pendingDriveCount = activeOrders.filter((o) => !o.driveShared).length;
  const maleCount = store.students.filter((s) => s.gender === "Male").length;
  const femaleCount = store.students.filter((s) => s.gender === "Female").length;
  const unreadNotifications = store.notifications.filter((n) => !n.read).length;

  return {
    stats: {
      totalStudents: store.students.length,
      maleCount,
      femaleCount,
      totalPaidOrders: activeOrders.length,
      totalRevenue,
      pendingDriveCount,
      unreadNotifications,
      ...status,
    },
    settings: {
      tutorialLimit: status.tutorialLimit,
      manualSoldOut: status.manualSoldOut,
      spotsOffset: Number(store.settings.spotsOffset) || 0,
    },
    offerCatalog: Object.values(OFFER_CATALOG),
    students: store.students,
    orders: store.orders,
    notifications: store.notifications,
  };
}

const managerServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${MANAGER_PORT}`);
  const pathname = url.pathname;

  // Auth status (safe to call before login)
  if (pathname === "/api/manager/auth/status" && req.method === "GET") {
    const auth = readAuth();
    const sess = getValidSession(req);
    return sendJson(res, 200, {
      needsSetup: !auth,
      authenticated: Boolean(auth && sess),
    });
  }

  // First-time password setup (allowed ONLY when no password exists yet)
  if (pathname === "/api/manager/auth/setup" && req.method === "POST") {
    if (readAuth()) {
      return sendJson(res, 409, { error: "Password is already set up." });
    }
    try {
      const body = await readJsonBody(req);
      const pw = String(body.password || "");
      if (pw.length < 6) {
        return sendJson(res, 400, { error: "Please choose a password with at least 6 characters." });
      }
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = hashPassword(pw, salt);
      atomicWriteJson(AUTH_PATH, { salt, hash, createdAt: new Date().toISOString() });
      const token = createSession();
      return sendJson(
        res,
        200,
        { ok: true },
        {
          "Set-Cookie": `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(
            SESSION_TTL_MS / 1000
          )}`,
        }
      );
    } catch (_) {
      return sendJson(res, 400, { error: "Could not save password." });
    }
  }

  // Login
  if (pathname === "/api/manager/auth/login" && req.method === "POST") {
    const auth = readAuth();
    if (!auth) {
      return sendJson(res, 400, { error: "Please set up your password first." });
    }
    try {
      const body = await readJsonBody(req);
      const pw = String(body.password || "");
      if (!verifyPassword(pw, auth)) {
        return sendJson(res, 401, { error: "Wrong password. Please try again." });
      }
      const token = createSession();
      return sendJson(
        res,
        200,
        { ok: true },
        {
          "Set-Cookie": `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(
            SESSION_TTL_MS / 1000
          )}`,
        }
      );
    } catch (_) {
      return sendJson(res, 400, { error: "Invalid request." });
    }
  }

  // Logout
  if (pathname === "/api/manager/auth/logout" && req.method === "POST") {
    const sess = getValidSession(req);
    if (sess) sessions.delete(sess.token);
    return sendJson(
      res,
      200,
      { ok: true },
      {
        "Set-Cookie": `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
      }
    );
  }

  // All remaining /api/manager/* routes strictly require authentication
  if (pathname.startsWith("/api/manager/")) {
    const sess = getValidSession(req);
    if (!sess) {
      return sendJson(res, 401, { error: "Please sign in first." });
    }

    if (pathname === "/api/manager/dashboard" && req.method === "GET") {
      return sendJson(res, 200, buildDashboardPayload(readStore()));
    }

    // Log a paid order (from existing student or manual WhatsApp buyer)
    if (pathname === "/api/manager/orders" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const offer = OFFER_CATALOG[body.offerId];
        if (!offer) {
          return sendJson(res, 400, { error: "Please pick a valid offer." });
        }

        const studentName = sanitizeStr(body.studentName, 80);
        const gender = body.gender === "Male" || body.gender === "Female" ? body.gender : "";
        const email = sanitizeStr(body.email, 120).toLowerCase();
        const subjects = sanitizeStr(body.subjects, 60);
        const notes = sanitizeStr(body.notes, 240);
        const driveShared = Boolean(body.driveShared);

        if (!studentName || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          return sendJson(res, 400, { error: "Please enter the student's name and valid Gmail." });
        }

        const store = readStore();
        const now = new Date().toISOString();

        // Also ensure student appears in the registered students list
        let student = store.students.find((s) => s.email === email);
        if (!student) {
          student = {
            id: makeId("stu"),
            name: studentName,
            gender,
            level: "100",
            subjects: subjects || (offer.id.includes("bc") ? "Biology + Chemistry" : offer.id.includes("both") ? "Both" : "Physics + Maths"),
            ebookKey: offer.id.includes("both") ? "both" : offer.id.includes("bc") ? "bio-chem" : "physics-maths",
            email,
            createdAt: now,
            updatedAt: now,
          };
          store.students.unshift(student);
        }

        const order = {
          id: makeId("ord"),
          ref: `SS-${String(Math.floor(100000 + Math.random() * 900000))}`,
          studentId: student.id,
          studentName,
          gender: gender || student.gender || "",
          email,
          offerId: offer.id,
          offerTitle: offer.title,
          offerType: offer.type,
          amount: offer.price,
          tutorialSlots: offer.tutorialSlots,
          driveShared,
          notes,
          status: "paid",
          createdAt: now,
        };
        store.orders.unshift(order);

        const tutorialStatus = computeTutorialStatus(store);
        if (offer.tutorialSlots > 0) {
          pushNotification(
            store,
            tutorialStatus.isSoldOut ? "Tutorials are now Sold Out!" : "Tutorial spot reserved",
            `${studentName} paid ₦${offer.price.toLocaleString("en-NG")} — ${tutorialStatus.tutorialSpotsTaken} of ${tutorialStatus.tutorialLimit} spots filled.`,
            tutorialStatus.isSoldOut ? "soldout" : "payment"
          );
        } else {
          pushNotification(
            store,
            "Payment logged",
            `${studentName} paid ₦${offer.price.toLocaleString("en-NG")} for ${offer.title}.`,
            "payment"
          );
        }

        writeStore(store);
        return sendJson(res, 201, { order, dashboard: buildDashboardPayload(store) });
      } catch (_) {
        return sendJson(res, 400, { error: "Could not save order." });
      }
    }

    // Update order (toggle Drive Shared, cancel/restore, edit note)
    const orderMatch = pathname.match(/^\/api\/manager\/orders\/([a-zA-Z0-9_-]+)$/);
    if (orderMatch && req.method === "PATCH") {
      try {
        const orderId = orderMatch[1];
        const body = await readJsonBody(req);
        const store = readStore();
        const order = store.orders.find((o) => o.id === orderId);
        if (!order) return sendJson(res, 404, { error: "Order not found." });

        if (typeof body.driveShared === "boolean") order.driveShared = body.driveShared;
        if (body.status === "paid" || body.status === "cancelled") order.status = body.status;
        if (typeof body.notes === "string") order.notes = sanitizeStr(body.notes, 240);

        writeStore(store);
        return sendJson(res, 200, { order, dashboard: buildDashboardPayload(store) });
      } catch (_) {
        return sendJson(res, 400, { error: "Invalid update." });
      }
    }

    if (orderMatch && req.method === "DELETE") {
      const orderId = orderMatch[1];
      const store = readStore();
      store.orders = store.orders.filter((o) => o.id !== orderId);
      writeStore(store);
      return sendJson(res, 200, { dashboard: buildDashboardPayload(store) });
    }

    // Delete student
    const studentMatch = pathname.match(/^\/api\/manager\/students\/([a-zA-Z0-9_-]+)$/);
    if (studentMatch && req.method === "DELETE") {
      const studentId = studentMatch[1];
      const store = readStore();
      store.students = store.students.filter((s) => s.id !== studentId);
      writeStore(store);
      return sendJson(res, 200, { dashboard: buildDashboardPayload(store) });
    }

    // Settings (tutorial limit, manual Sold Out, spots offset)
    if (pathname === "/api/manager/settings" && req.method === "PATCH") {
      try {
        const body = await readJsonBody(req);
        const store = readStore();
        if (body.tutorialLimit !== undefined) {
          store.settings.tutorialLimit = Math.max(1, Math.min(100, Math.floor(Number(body.tutorialLimit) || 5)));
        }
        if (typeof body.manualSoldOut === "boolean") {
          store.settings.manualSoldOut = body.manualSoldOut;
        }
        if (body.spotsOffset !== undefined) {
          store.settings.spotsOffset = Math.max(0, Math.min(100, Math.floor(Number(body.spotsOffset) || 0)));
        }
        writeStore(store);
        return sendJson(res, 200, { dashboard: buildDashboardPayload(store) });
      } catch (_) {
        return sendJson(res, 400, { error: "Invalid settings." });
      }
    }

    // Mark all notifications read
    if (pathname === "/api/manager/notifications/read" && req.method === "POST") {
      const store = readStore();
      store.notifications.forEach((n) => {
        n.read = true;
      });
      writeStore(store);
      return sendJson(res, 200, { dashboard: buildDashboardPayload(store) });
    }

    // Change password
    if (pathname === "/api/manager/auth/password" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const currentPw = String(body.currentPassword || "");
        const newPw = String(body.newPassword || "");
        const auth = readAuth();
        if (!verifyPassword(currentPw, auth)) {
          return sendJson(res, 401, { error: "Current password is wrong." });
        }
        if (newPw.length < 6) {
          return sendJson(res, 400, { error: "New password must be at least 6 characters." });
        }
        const salt = crypto.randomBytes(16).toString("hex");
        atomicWriteJson(AUTH_PATH, {
          salt,
          hash: hashPassword(newPw, salt),
          updatedAt: new Date().toISOString(),
        });
        return sendJson(res, 200, { ok: true });
      } catch (_) {
        return sendJson(res, 400, { error: "Could not change password." });
      }
    }

    return sendJson(res, 404, { error: "Not found" });
  }

  // Serve Private App static files from ./private-app/
  const rel = pathname === "/" ? "/index.html" : pathname;
  const resolved = path.normalize(path.join(MANAGER_DIR, rel));
  if (!resolved.startsWith(MANAGER_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  serveFile(res, resolved);
});

studentServer.listen(STUDENT_PORT, BIND_HOST, () => {
  console.log(`Student site running at http://${BIND_HOST}:${STUDENT_PORT}`);
});

managerServer.listen(MANAGER_PORT, BIND_HOST, () => {
  console.log(`Private manager app running at http://${BIND_HOST}:${MANAGER_PORT}`);
});
