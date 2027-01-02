/* ============================================================
   ScholarSphere Private Manager App — Supabase Edition
   Direct zero-dependency connection to Supabase Auth + REST.
   All tables are locked with Row-Level Security so ONLY your
   signed-in manager account can read or modify records.
   ============================================================ */

(function () {
  "use strict";

  const CFG = window.MANAGER_CONFIG;
  const SESSION_KEY = "ss_manager_supabase_session_v1";

  const $ = (id) => document.getElementById(id);
  const formatNaira = (n) => "₦" + Number(n || 0).toLocaleString("en-NG");

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString("en-NG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      });
    } catch (_) {
      return "";
    }
  }

  const state = {
    session: null, // { access_token, refresh_token, expires_at, email }
    dashboard: null,
    activeTab: "orders", // "orders" | "receipts" | "students"
    orderFilter: "all", // "all" | "pending" | "shared"
    receiptFilter: "all", // "all" | "pending" | "approved" | "rejected"
    studentFilter: "all", // "all" | "Male" | "Female"
    searchQuery: "",
    lastUnreadIds: new Set(),
    signedUrlCache: new Map(), // imagePath -> { url, expiresAt }
    pollTimer: null,
  };

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
  }

  function copyGmail(email) {
    const done = () => showToast(`Copied: ${email}`);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(email).then(done).catch(done);
    } else {
      const ta = document.createElement("textarea");
      ta.value = email;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (_) {}
      document.body.removeChild(ta);
      done();
    }
  }

  // ==================== SUPABASE SESSION & API ====================

  function saveSession(sessionObj) {
    state.session = sessionObj;
    try {
      if (sessionObj) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch (_) {}
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.access_token && parsed.refresh_token) {
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  async function refreshSessionIfNeeded(force) {
    if (!state.session || !state.session.refresh_token) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!force && state.session.expires_at && state.session.expires_at - nowSec > 90) {
      return true;
    }
    try {
      const res = await fetch(`${CFG.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: {
          apikey: CFG.supabaseKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: state.session.refresh_token }),
      });
      if (!res.ok) {
        saveSession(null);
        return false;
      }
      const data = await res.json();
      saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600),
        email: (data.user && data.user.email) || state.session.email || "",
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function sbFetch(path, options, retryAuth = true) {
    const ok = await refreshSessionIfNeeded(false);
    if (!ok || !state.session) {
      const err = new Error("Please sign in again.");
      err.status = 401;
      throw err;
    }

    const opts = options || {};
    const headers = {
      apikey: CFG.supabaseKey,
      Authorization: `Bearer ${state.session.access_token}`,
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    };

    const res = await fetch(`${CFG.supabaseUrl}${path}`, { ...opts, headers });
    if (res.status === 401 && retryAuth) {
      const refreshed = await refreshSessionIfNeeded(true);
      if (refreshed) return sbFetch(path, options, false);
      saveSession(null);
      const err = new Error("Session expired. Please sign in again.");
      err.status = 401;
      throw err;
    }

    if (res.status === 204) return null;
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const msg =
        (data && (data.message || data.error_description || data.msg || data.error)) ||
        "Request failed. Make sure the SQL setup script has been run in Supabase.";
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function renderAuthScreen(errorMsg) {
    $("view-auth").classList.remove("hidden");
    $("view-app").classList.add("hidden");
    $("auth-error").textContent = errorMsg || "";
    $("input-auth-pw").value = "";
  }

  function showApp() {
    $("view-auth").classList.add("hidden");
    $("view-app").classList.remove("hidden");
    startPolling();
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(() => {
      if (state.session) loadDashboard(false);
    }, 6000);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  // ==================== DASHBOARD & NOTIFICATIONS ====================

  function buildDashboard(settingsRow, students, orders, notifications, receipts) {
    const settings = {
      tutorialLimit: Math.max(1, Number(settingsRow?.tutorial_limit) || 5),
      manualSoldOut: Boolean(settingsRow?.manual_sold_out),
      spotsOffset: Math.max(0, Number(settingsRow?.spots_offset) || 0),
    };

    const mappedStudents = (students || []).map((st) => ({
      id: st.id,
      name: st.name,
      gender: st.gender || "",
      level: st.level || "100",
      subjects: st.subjects || "",
      ebookKey: st.ebook_key || "",
      email: st.email,
      createdAt: st.created_at,
    }));

    const mappedOrders = (orders || []).map((o) => ({
      id: o.id,
      ref: o.ref,
      studentId: o.student_id,
      studentName: o.student_name,
      gender: o.gender || "",
      email: o.email,
      offerId: o.offer_id,
      offerTitle: o.offer_title,
      offerType: o.offer_type,
      amount: Number(o.amount) || 0,
      tutorialSlots: Number(o.tutorial_slots) || 0,
      driveShared: Boolean(o.drive_shared),
      notes: o.notes || "",
      status: o.status || "paid",
      createdAt: o.created_at,
    }));

    const mappedReceipts = (receipts || []).map((r) => ({
      id: r.id,
      ref: r.ref || "",
      studentName: r.student_name || "Student",
      gender: r.gender || "",
      level: r.level || "100",
      subjects: r.subjects || "",
      email: r.email || "",
      offerId: r.offer_id || "",
      offerTitle: r.offer_title || "",
      amount: Number(r.amount) || 0,
      imagePath: r.image_path || "",
      status: r.status || "pending",
      createdAt: r.created_at,
    }));

    const mappedNotifs = (notifications || []).map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message || "",
      type: n.type || "info",
      read: Boolean(n.read),
      createdAt: n.created_at,
    }));

    const activeOrders = mappedOrders.filter((o) => o.status !== "cancelled");
    const paidTutorialCount = activeOrders.reduce((s, o) => s + o.tutorialSlots, 0);
    const taken = Math.min(settings.tutorialLimit, settings.spotsOffset + paidTutorialCount);
    const isSoldOut = settings.manualSoldOut || taken >= settings.tutorialLimit;

    return {
      stats: {
        totalStudents: mappedStudents.length,
        maleCount: mappedStudents.filter((s) => s.gender === "Male").length,
        femaleCount: mappedStudents.filter((s) => s.gender === "Female").length,
        totalPaidOrders: activeOrders.length,
        totalRevenue: activeOrders.reduce((s, o) => s + o.amount, 0),
        pendingDriveCount: activeOrders.filter((o) => !o.driveShared).length,
        pendingReceiptsCount: mappedReceipts.filter((r) => r.status === "pending").length,
        unreadNotifications: mappedNotifs.filter((n) => !n.read).length,
        tutorialLimit: settings.tutorialLimit,
        tutorialSpotsTaken: taken,
        spotsLeft: isSoldOut ? 0 : Math.max(0, settings.tutorialLimit - taken),
        manualSoldOut: settings.manualSoldOut,
        isSoldOut,
      },
      settings,
      offerCatalog: CFG.offerCatalog,
      students: mappedStudents,
      orders: mappedOrders,
      receipts: mappedReceipts,
      notifications: mappedNotifs,
    };
  }

  async function loadDashboard(isInitial) {
    try {
      const [settingsRows, students, orders, notifications, receipts] = await Promise.all([
        sbFetch("/rest/v1/settings?id=eq.1&select=*"),
        sbFetch("/rest/v1/students?select=*&order=created_at.desc"),
        sbFetch("/rest/v1/orders?select=*&order=created_at.desc"),
        sbFetch("/rest/v1/notifications?select=*&order=created_at.desc&limit=50"),
        sbFetch("/rest/v1/receipts?select=*&order=created_at.desc").catch(() => []),
      ]);

      const settingsRow = Array.isArray(settingsRows) ? settingsRows[0] : null;
      const data = buildDashboard(settingsRow, students, orders, notifications, receipts);
      const prevUnreadIds = new Set(state.lastUnreadIds);
      state.dashboard = data;

      const currentUnread = data.notifications.filter((n) => !n.read);
      state.lastUnreadIds = new Set(currentUnread.map((n) => n.id));

      if (!isInitial) {
        currentUnread.forEach((n) => {
          if (!prevUnreadIds.has(n.id)) {
            showToast(n.title);
            fireBrowserNotification(n.title, n.message);
          }
        });
      }

      renderDashboard();
    } catch (err) {
      if (err.status === 401) {
        stopPolling();
        renderAuthScreen("Session expired. Please sign in again.");
      } else if (isInitial) {
        showToast(err.message);
      }
    }
  }

  function fireBrowserNotification(title, body) {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready
        .then((reg) => {
          reg.showNotification(title, { body, icon: "/icon.svg", badge: "/icon.svg" });
        })
        .catch(() => {
          try { new Notification(title, { body, icon: "/icon.svg" }); } catch (_) {}
        });
    } else {
      try { new Notification(title, { body, icon: "/icon.svg" }); } catch (_) {}
    }
  }

  function renderDashboard() {
    const d = state.dashboard;
    if (!d) return;
    const s = d.stats;

    $("stat-spots").textContent = `${s.tutorialSpotsTaken} / ${s.tutorialLimit}`;
    $("stat-spots-sub").textContent = s.isSoldOut
      ? "Student site shows Sold Out"
      : `${s.spotsLeft} spot${s.spotsLeft === 1 ? "" : "s"} left on student site`;
    const pill = $("stat-tutorial-pill");
    pill.textContent = s.isSoldOut ? "Sold Out" : "Live";
    pill.className = `pill-tag ${s.isSoldOut ? "pill-soldout" : "pill-live"}`;

    const pct = Math.min(100, (s.tutorialSpotsTaken / Math.max(1, s.tutorialLimit)) * 100);
    const bar = $("stat-spots-bar");
    bar.style.width = `${pct}%`;
    bar.classList.toggle("full", s.isSoldOut);

    $("stat-revenue").textContent = formatNaira(s.totalRevenue);
    $("stat-orders-count").textContent = `${s.totalPaidOrders} paid order${s.totalPaidOrders === 1 ? "" : "s"}`;
    $("stat-students").textContent = String(s.totalStudents);
    $("stat-gender-split").textContent = `${s.maleCount} Male · ${s.femaleCount} Female`;
    $("stat-drive-pending").textContent = String(s.pendingDriveCount);

    const badge = $("notif-badge");
    if (s.unreadNotifications > 0) {
      badge.textContent = s.unreadNotifications > 9 ? "9+" : String(s.unreadNotifications);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }

    $("tab-orders").classList.toggle("active", state.activeTab === "orders");
    $("tab-receipts")?.classList.toggle("active", state.activeTab === "receipts");
    $("tab-students").classList.toggle("active", state.activeTab === "students");

    const rBadge = $("receipts-tab-count");
    if (rBadge) {
      if (s.pendingReceiptsCount > 0) {
        rBadge.textContent = s.pendingReceiptsCount > 9 ? "9+" : String(s.pendingReceiptsCount);
        rBadge.classList.remove("hidden");
      } else {
        rBadge.classList.add("hidden");
      }
    }

    renderFilters();
    if (state.activeTab === "orders") {
      renderOrders();
    } else if (state.activeTab === "receipts") {
      renderReceipts();
    } else {
      renderStudents();
    }
    populateOfferSelect();
  }

  function renderFilters() {
    const strip = $("filter-strip");
    if (state.activeTab === "orders") {
      const filters = [
        { id: "all", label: "All orders" },
        { id: "pending", label: "Drive Pending" },
        { id: "shared", label: "Drive Shared" },
      ];
      strip.innerHTML = filters
        .map(
          (f) =>
            `<button type="button" class="filter-chip ${state.orderFilter === f.id ? "active" : ""}" data-order-filter="${f.id}">${f.label}</button>`
        )
        .join("");
      strip.querySelectorAll("[data-order-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.orderFilter = btn.dataset.orderFilter;
          renderDashboard();
        });
      });
    } else if (state.activeTab === "receipts") {
      const filters = [
        { id: "all", label: "All receipts" },
        { id: "pending", label: "Pending" },
        { id: "approved", label: "Approved" },
        { id: "rejected", label: "Rejected" },
      ];
      strip.innerHTML = filters
        .map(
          (f) =>
            `<button type="button" class="filter-chip ${state.receiptFilter === f.id ? "active" : ""}" data-receipt-filter="${f.id}">${f.label}</button>`
        )
        .join("");
      strip.querySelectorAll("[data-receipt-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.receiptFilter = btn.dataset.receiptFilter;
          renderDashboard();
        });
      });
    } else {
      const filters = [
        { id: "all", label: "All students" },
        { id: "Male", label: "Male" },
        { id: "Female", label: "Female" },
      ];
      strip.innerHTML = filters
        .map(
          (f) =>
            `<button type="button" class="filter-chip ${state.studentFilter === f.id ? "active" : ""}" data-student-filter="${f.id}">${f.label}</button>`
        )
        .join("");
      strip.querySelectorAll("[data-student-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.studentFilter = btn.dataset.studentFilter;
          renderDashboard();
        });
      });
    }
  }

  function renderOrders() {
    const container = $("list-container");
    const q = state.searchQuery.trim().toLowerCase();
    const orders = (state.dashboard.orders || []).filter((o) => {
      if (state.orderFilter === "pending" && (o.driveShared || o.status === "cancelled")) return false;
      if (state.orderFilter === "shared" && !o.driveShared) return false;
      if (q) {
        const hay = `${o.studentName} ${o.email} ${o.offerTitle} ${o.ref}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!orders.length) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>No paid orders yet</strong>
          When a student sends a receipt on WhatsApp, tap "+ Log Payment" (or "Mark Paid" on the Students tab).
        </div>
      `;
      return;
    }

    container.innerHTML = orders
      .map((o) => {
        const initial = (o.studentName || "S").trim().charAt(0).toUpperCase();
        const genderPill =
          o.gender === "Male"
            ? `<span class="pill-tag pill-male">Male</span>`
            : o.gender === "Female"
            ? `<span class="pill-tag pill-female">Female</span>`
            : "";
        const statusPill =
          o.status === "cancelled"
            ? `<span class="pill-tag pill-soldout">Cancelled</span>`
            : o.driveShared
            ? `<span class="pill-tag pill-done">Drive Shared</span>`
            : `<span class="pill-tag pill-pending">Drive Pending</span>`;
        return `
          <div class="row-card ${o.status === "cancelled" ? "is-cancelled" : ""}">
            <div class="row-main">
              <div class="avatar">${escapeHtml(initial)}</div>
              <div class="row-info">
                <div class="row-title-line">
                  <strong>${escapeHtml(o.studentName)}</strong>
                  ${genderPill}
                  ${statusPill}
                </div>
                <div class="row-meta">
                  ${escapeHtml(o.offerTitle)} · ${escapeHtml(o.email)} · ${formatTime(o.createdAt)}
                  ${o.notes ? `<br/>Note: ${escapeHtml(o.notes)}` : ""}
                </div>
              </div>
            </div>
            <div class="row-amount">${formatNaira(o.amount)}</div>
            <div class="row-actions">
              <button type="button" class="mini-btn" data-copy-email="${escapeHtml(o.email)}">Copy Gmail</button>
              ${
                o.status !== "cancelled"
                  ? `<button type="button" class="mini-btn ${o.driveShared ? "is-done" : "is-primary"}" data-toggle-drive="${escapeHtml(o.id)}" data-next-shared="${!o.driveShared}">
                      ${o.driveShared ? "Shared ✓" : "Mark Drive Shared"}
                    </button>`
                  : ""
              }
              <button type="button" class="btn btn-danger-ghost" data-delete-order="${escapeHtml(o.id)}">Remove</button>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-copy-email]").forEach((btn) => {
      btn.addEventListener("click", () => copyGmail(btn.dataset.copyEmail));
    });

    container.querySelectorAll("[data-toggle-drive]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextShared = btn.dataset.nextShared === "true";
        try {
          await sbFetch(`/rest/v1/orders?id=eq.${encodeURIComponent(btn.dataset.toggleDrive)}`, {
            method: "PATCH",
            body: JSON.stringify({ drive_shared: nextShared }),
          });
          await loadDashboard(true);
          showToast(nextShared ? "Marked as Drive Shared!" : "Moved back to Pending");
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll("[data-delete-order]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Remove this payment record? If it was a tutorial, the spot will reopen.")) return;
        try {
          await sbFetch(`/rest/v1/orders?id=eq.${encodeURIComponent(btn.dataset.deleteOrder)}`, {
            method: "DELETE",
          });
          await loadDashboard(true);
          showToast("Payment removed");
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  async function getReceiptSignedUrl(imagePath) {
    if (!imagePath) return "";
    const cached = state.signedUrlCache.get(imagePath);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.url;
    }
    const encodedPath = imagePath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    try {
      const data = await sbFetch(`/storage/v1/object/sign/receipts/${encodedPath}`, {
        method: "POST",
        body: JSON.stringify({ expiresIn: 3600 }),
      });
      const signed = data && (data.signedURL || data.signedUrl);
      if (!signed) return "";
      const fullUrl = signed.startsWith("http")
        ? signed
        : signed.startsWith("/storage/v1")
        ? `${CFG.supabaseUrl}${signed}`
        : `${CFG.supabaseUrl}/storage/v1${signed.startsWith("/") ? "" : "/"}${signed}`;
      state.signedUrlCache.set(imagePath, {
        url: fullUrl,
        expiresAt: Date.now() + 50 * 60 * 1000,
      });
      return fullUrl;
    } catch (_) {
      return "";
    }
  }

  function openReceiptLightbox(url, caption) {
    const modal = $("modal-receipt-lightbox");
    const img = $("receipt-lightbox-img");
    const cap = $("receipt-lightbox-caption");
    if (!modal || !img || !url) return;
    img.src = url;
    if (cap) cap.textContent = caption || "";
    modal.classList.remove("hidden");
  }

  function closeReceiptLightbox() {
    const modal = $("modal-receipt-lightbox");
    if (!modal) return;
    modal.classList.add("hidden");
  }

  function renderReceipts() {
    const container = $("list-container");
    const q = state.searchQuery.trim().toLowerCase();
    const receipts = (state.dashboard.receipts || []).filter((r) => {
      if (state.receiptFilter !== "all" && r.status !== state.receiptFilter) return false;
      if (q) {
        const hay = `${r.studentName} ${r.email} ${r.offerTitle} ${r.ref} ${r.subjects}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!receipts.length) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>No uploaded receipts yet</strong>
          When a student attaches their transfer screenshot before opening WhatsApp, it will appear here for you to inspect and approve.
        </div>
      `;
      return;
    }

    container.innerHTML = receipts
      .map((r) => {
        const genderPill =
          r.gender === "Male"
            ? `<span class="pill-tag pill-male">Male</span>`
            : r.gender === "Female"
            ? `<span class="pill-tag pill-female">Female</span>`
            : "";
        const statusPill =
          r.status === "approved"
            ? `<span class="pill-tag pill-done">Approved</span>`
            : r.status === "rejected"
            ? `<span class="pill-tag pill-rejected">Rejected</span>`
            : `<span class="pill-tag pill-pending">Pending Review</span>`;

        const canApprove = r.status === "pending" || r.status === "rejected";
        const canReject = r.status === "pending";

        return `
          <div class="row-card" data-receipt-row="${escapeHtml(r.id)}">
            <div class="row-main">
              <button type="button" class="receipt-thumb-btn" data-receipt-thumb="${escapeHtml(r.id)}" data-image-path="${escapeHtml(r.imagePath)}" data-caption="${escapeHtml(`${r.studentName} · ${r.offerTitle} · ${formatNaira(r.amount)}`)}" aria-label="View receipt image">
                <span>...</span>
              </button>
              <div class="row-info">
                <div class="row-title-line">
                  <strong>${escapeHtml(r.studentName)}</strong>
                  ${genderPill}
                  ${statusPill}
                </div>
                <div class="row-meta">
                  ${escapeHtml(r.offerTitle)} · ${escapeHtml(r.email)} · ${formatTime(r.createdAt)}
                  ${r.ref ? `<br/>Ref: ${escapeHtml(r.ref)}${r.subjects ? ` · ${escapeHtml(r.subjects)}` : ""}` : ""}
                </div>
              </div>
            </div>
            <div class="row-amount">${formatNaira(r.amount)}</div>
            <div class="row-actions">
              <button type="button" class="mini-btn" data-copy-email="${escapeHtml(r.email)}">Copy Gmail</button>
              ${
                canApprove
                  ? `<button type="button" class="mini-btn is-primary" data-approve-receipt="${escapeHtml(r.id)}">Approve &amp; Mark Paid</button>`
                  : ""
              }
              ${
                canReject
                  ? `<button type="button" class="mini-btn" data-reject-receipt="${escapeHtml(r.id)}">Reject</button>`
                  : ""
              }
              <button type="button" class="btn btn-danger-ghost" data-delete-receipt="${escapeHtml(r.id)}">Remove</button>
            </div>
          </div>
        `;
      })
      .join("");

    // Load authenticated signed thumbnail URLs for each receipt image
    container.querySelectorAll("[data-receipt-thumb]").forEach(async (btn) => {
      const path = btn.dataset.imagePath;
      if (!path) {
        btn.classList.add("is-missing");
        btn.textContent = "No img";
        return;
      }
      const url = await getReceiptSignedUrl(path);
      if (!url) {
        btn.classList.add("is-missing");
        btn.textContent = "Locked";
        return;
      }
      btn.innerHTML = `<img src="${escapeHtml(url)}" alt="Receipt thumbnail" loading="lazy" />`;
      btn.dataset.signedUrl = url;
      btn.addEventListener("click", () => {
        openReceiptLightbox(url, btn.dataset.caption);
      });
    });

    container.querySelectorAll("[data-copy-email]").forEach((btn) => {
      btn.addEventListener("click", () => copyGmail(btn.dataset.copyEmail));
    });

    container.querySelectorAll("[data-approve-receipt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const r = (state.dashboard.receipts || []).find((x) => x.id === btn.dataset.approveReceipt);
        if (!r) return;
        const offer = CFG.offerCatalog.find((o) => o.id === r.offerId) || {
          id: r.offerId || "physics-maths",
          title: r.offerTitle || "Offer",
          price: r.amount || 0,
          type: (r.offerId || "").startsWith("tutorial") ? "tutorial" : "ebook",
          tutorialSlots: (r.offerId || "").startsWith("tutorial") ? 1 : 0,
        };

        btn.disabled = true;
        btn.textContent = "Approving...";
        try {
          let existing = (state.dashboard.students || []).find((st) => st.email === r.email);
          let studentId = existing ? existing.id : null;
          if (!studentId && r.email) {
            const inferredKey =
              (r.subjects || "").toLowerCase().includes("both") || (r.offerId || "").includes("both")
                ? "both"
                : (r.subjects || "").toLowerCase().includes("bio") || (r.offerId || "").includes("bc")
                ? "bio-chem"
                : "physics-maths";
            const stuRows = await sbFetch("/rest/v1/students", {
              method: "POST",
              headers: { Prefer: "return=representation" },
              body: JSON.stringify({
                name: r.studentName,
                gender: r.gender,
                level: r.level || "100",
                subjects: r.subjects || "Physics + Maths",
                ebook_key: inferredKey,
                email: r.email,
              }),
            });
            if (Array.isArray(stuRows) && stuRows[0]) studentId = stuRows[0].id;
          }

          await sbFetch("/rest/v1/orders", {
            method: "POST",
            body: JSON.stringify({
              ref: r.ref || `SS-${String(Math.floor(100000 + Math.random() * 900000))}`,
              student_id: studentId,
              student_name: r.studentName,
              gender: r.gender,
              email: r.email,
              offer_id: offer.id,
              offer_title: offer.title,
              offer_type: offer.type,
              amount: Number(r.amount || offer.price) || 0,
              tutorial_slots: offer.tutorialSlots,
              drive_shared: false,
              notes: "Approved from uploaded receipt",
              status: "paid",
            }),
          });

          await sbFetch(`/rest/v1/receipts?id=eq.${encodeURIComponent(r.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ status: "approved" }),
          });

          await loadDashboard(true);
          showToast("Receipt approved & added to Paid Orders!");
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Approve & Mark Paid";
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll("[data-reject-receipt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Mark this receipt as rejected?")) return;
        try {
          await sbFetch(`/rest/v1/receipts?id=eq.${encodeURIComponent(btn.dataset.rejectReceipt)}`, {
            method: "PATCH",
            body: JSON.stringify({ status: "rejected" }),
          });
          await loadDashboard(true);
          showToast("Receipt marked rejected");
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll("[data-delete-receipt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const r = (state.dashboard.receipts || []).find((x) => x.id === btn.dataset.deleteReceipt);
        if (!r) return;
        if (!confirm("Remove this uploaded receipt and its image?")) return;
        try {
          await sbFetch(`/rest/v1/receipts?id=eq.${encodeURIComponent(r.id)}`, {
            method: "DELETE",
          });
          if (r.imagePath) {
            const encodedPath = r.imagePath
              .split("/")
              .map((seg) => encodeURIComponent(seg))
              .join("/");
            sbFetch(`/storage/v1/object/receipts/${encodedPath}`, {
              method: "DELETE",
            }).catch(() => {});
            state.signedUrlCache.delete(r.imagePath);
          }
          await loadDashboard(true);
          showToast("Receipt removed");
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  function renderStudents() {
    const container = $("list-container");
    const q = state.searchQuery.trim().toLowerCase();
    const students = (state.dashboard.students || []).filter((st) => {
      if (state.studentFilter !== "all" && st.gender !== state.studentFilter) return false;
      if (q) {
        const hay = `${st.name} ${st.email} ${st.subjects} ${st.gender}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!students.length) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>No registered students yet</strong>
          As soon as students finish the welcome questions on the student website, they will appear right here with Male/Female and their Gmail.
        </div>
      `;
      return;
    }

    container.innerHTML = students
      .map((st) => {
        const initial = (st.name || "S").trim().charAt(0).toUpperCase();
        const genderPill =
          st.gender === "Male"
            ? `<span class="pill-tag pill-male">Male</span>`
            : st.gender === "Female"
            ? `<span class="pill-tag pill-female">Female</span>`
            : "";
        return `
          <div class="row-card">
            <div class="row-main">
              <div class="avatar">${escapeHtml(initial)}</div>
              <div class="row-info">
                <div class="row-title-line">
                  <strong>${escapeHtml(st.name)}</strong>
                  ${genderPill}
                </div>
                <div class="row-meta">
                  ${escapeHtml(st.level || "100")} Level · ${escapeHtml(st.subjects || "—")} · ${escapeHtml(st.email)} · ${formatTime(st.createdAt)}
                </div>
              </div>
            </div>
            <div class="row-actions">
              <button type="button" class="mini-btn" data-copy-email="${escapeHtml(st.email)}">Copy Gmail</button>
              <button type="button" class="mini-btn is-primary" data-mark-paid="${escapeHtml(st.id)}">Mark Paid</button>
              <button type="button" class="btn btn-danger-ghost" data-delete-student="${escapeHtml(st.id)}">Delete</button>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-copy-email]").forEach((btn) => {
      btn.addEventListener("click", () => copyGmail(btn.dataset.copyEmail));
    });

    container.querySelectorAll("[data-mark-paid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const st = state.dashboard.students.find((x) => x.id === btn.dataset.markPaid);
        if (!st) return;
        openOrderModal(st);
      });
    });

    container.querySelectorAll("[data-delete-student]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this student from the list?")) return;
        try {
          await sbFetch(`/rest/v1/students?id=eq.${encodeURIComponent(btn.dataset.deleteStudent)}`, {
            method: "DELETE",
          });
          await loadDashboard(true);
          showToast("Student deleted");
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  function populateOfferSelect() {
    const sel = $("order-offer");
    if (sel.options.length > 0) return;
    sel.innerHTML = CFG.offerCatalog
      .map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.title)} — ${formatNaira(o.price)}</option>`)
      .join("");
  }

  function openOrderModal(prefillStudent) {
    populateOfferSelect();
    $("order-error").textContent = "";
    $("order-notes").value = "";
    $("order-drive-shared").checked = false;

    if (prefillStudent) {
      $("order-name").value = prefillStudent.name || "";
      $("order-gender").value = prefillStudent.gender === "Male" ? "Male" : "Female";
      $("order-email").value = prefillStudent.email || "";
      if (prefillStudent.ebookKey === "bio-chem") {
        $("order-offer").value = "bio-chem";
      } else if (prefillStudent.ebookKey === "both") {
        $("order-offer").value = "both-ebooks";
      } else {
        $("order-offer").value = "physics-maths";
      }
    } else {
      $("order-name").value = "";
      $("order-email").value = "";
    }

    $("modal-order").classList.remove("hidden");
    setTimeout(() => $("order-name").focus(), 100);
  }

  function renderNotificationsModal() {
    const list = $("notifs-list");
    const items = (state.dashboard && state.dashboard.notifications) || [];
    if (!items.length) {
      list.innerHTML = `
        <div class="empty-state" style="padding: 28px 10px;">
          <strong>No alerts yet</strong>
          New student registrations and tutorial milestones will pop up here.
        </div>
      `;
      return;
    }
    list.innerHTML = items
      .slice(0, 25)
      .map(
        (n) => `
          <div class="notif-item ${n.read ? "" : "unread"}">
            <strong>${escapeHtml(n.title)}</strong>
            <p>${escapeHtml(n.message)}</p>
            <time>${formatTime(n.createdAt)}</time>
          </div>
        `
      )
      .join("");
  }

  // ==================== EVENT BINDINGS ====================

  function bindEvents() {
    $("btn-toggle-pw").addEventListener("click", () => {
      const input = $("input-auth-pw");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      $("btn-toggle-pw").textContent = show ? "Hide" : "Show";
    });

    // Sign in with Supabase Auth
    $("form-auth").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("input-auth-email").value.trim().toLowerCase();
      const pw = $("input-auth-pw").value;
      const errEl = $("auth-error");
      errEl.textContent = "";

      if (!email || !pw) {
        errEl.textContent = "Please enter both your email and password.";
        return;
      }

      const submitBtn = $("btn-auth-submit");
      submitBtn.disabled = true;
      submitBtn.textContent = "Signing in...";

      try {
        const res = await fetch(`${CFG.supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: {
            apikey: CFG.supabaseKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ email, password: pw }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.access_token) {
          throw new Error(data.error_description || data.msg || "Wrong email or password.");
        }
        saveSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600),
          email: (data.user && data.user.email) || email,
        });
        await loadDashboard(true);
        showApp();
      } catch (err) {
        errEl.textContent = err.message;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Sign In";
      }
    });

    // Sign out
    $("btn-logout").addEventListener("click", async () => {
      if (state.session) {
        fetch(`${CFG.supabaseUrl}/auth/v1/logout`, {
          method: "POST",
          headers: {
            apikey: CFG.supabaseKey,
            Authorization: `Bearer ${state.session.access_token}`,
          },
        }).catch(() => {});
      }
      saveSession(null);
      stopPolling();
      renderAuthScreen();
    });

    // Tabs & Search
    $("tab-orders").addEventListener("click", () => {
      state.activeTab = "orders";
      renderDashboard();
    });
    $("tab-receipts")?.addEventListener("click", () => {
      state.activeTab = "receipts";
      renderDashboard();
    });
    $("tab-students").addEventListener("click", () => {
      state.activeTab = "students";
      renderDashboard();
    });
    $("search-input").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderDashboard();
    });

    // Receipt Lightbox close
    $("btn-close-receipt-lightbox")?.addEventListener("click", closeReceiptLightbox);
    $("modal-receipt-lightbox")?.addEventListener("click", (e) => {
      if (e.target === $("modal-receipt-lightbox")) closeReceiptLightbox();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeReceiptLightbox();
    });

    // Open modals
    $("btn-open-log-order").addEventListener("click", () => openOrderModal(null));
    $("btn-open-notifs").addEventListener("click", () => {
      renderNotificationsModal();
      $("modal-notifs").classList.remove("hidden");
    });
    $("btn-open-settings").addEventListener("click", () => {
      if (!state.dashboard) return;
      $("setting-limit").value = state.dashboard.settings.tutorialLimit;
      $("setting-offset").value = state.dashboard.settings.spotsOffset;
      $("setting-manual-soldout").checked = Boolean(state.dashboard.settings.manualSoldOut);
      $("pw-change-error").textContent = "";
      $("modal-settings").classList.remove("hidden");
    });

    // Close modals
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $(btn.dataset.closeModal).classList.add("hidden");
      });
    });
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) bd.classList.add("hidden");
      });
    });

    // Save Paid Order (+ ensure student exists + log notification)
    $("form-order").addEventListener("submit", async (e) => {
      e.preventDefault();
      $("order-error").textContent = "";
      const offer = CFG.offerCatalog.find((o) => o.id === $("order-offer").value);
      const studentName = $("order-name").value.trim();
      const gender = $("order-gender").value;
      const email = $("order-email").value.trim().toLowerCase();
      const notes = $("order-notes").value.trim();
      const driveShared = $("order-drive-shared").checked;

      if (!offer || !studentName || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        $("order-error").textContent = "Please enter the student's name and valid Gmail.";
        return;
      }

      try {
        // Ensure student row exists (upsert by email)
        let existing = (state.dashboard?.students || []).find((s) => s.email === email);
        let studentId = existing ? existing.id : null;
        if (!studentId) {
          const inferredSubjects = offer.id.includes("both")
            ? "Both"
            : offer.id.includes("bc")
            ? "Biology + Chemistry"
            : "Physics + Maths";
          const inferredKey = offer.id.includes("both")
            ? "both"
            : offer.id.includes("bc")
            ? "bio-chem"
            : "physics-maths";
          const stuRows = await sbFetch("/rest/v1/students", {
            method: "POST",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({
              name: studentName,
              gender,
              level: "100",
              subjects: inferredSubjects,
              ebook_key: inferredKey,
              email,
            }),
          });
          if (Array.isArray(stuRows) && stuRows[0]) studentId = stuRows[0].id;
        }

        const ref = `SS-${String(Math.floor(100000 + Math.random() * 900000))}`;
        await sbFetch("/rest/v1/orders", {
          method: "POST",
          body: JSON.stringify({
            ref,
            student_id: studentId,
            student_name: studentName,
            gender,
            email,
            offer_id: offer.id,
            offer_title: offer.title,
            offer_type: offer.type,
            amount: offer.price,
            tutorial_slots: offer.tutorialSlots,
            drive_shared: driveShared,
            notes,
            status: "paid",
          }),
        });

        await sbFetch("/rest/v1/notifications", {
          method: "POST",
          body: JSON.stringify({
            title: offer.tutorialSlots > 0 ? "Tutorial payment logged" : "Payment logged",
            message: `${studentName} paid ${formatNaira(offer.price)} for ${offer.title}.`,
            type: "payment",
            read: true,
          }),
        }).catch(() => {});

        state.activeTab = "orders";
        $("modal-order").classList.add("hidden");
        await loadDashboard(true);
        showToast("Payment saved! Student site synced.");
      } catch (err) {
        $("order-error").textContent = err.message;
      }
    });

    // Enable browser/phone alerts
    $("btn-enable-alerts").addEventListener("click", async () => {
      if (typeof Notification === "undefined") {
        showToast("Alerts are not supported on this browser.");
        return;
      }
      const perm = await Notification.requestPermission();
      showToast(perm === "granted" ? "Phone alerts enabled!" : "Alerts were blocked by browser.");
    });

    // Mark all notifications read
    $("btn-mark-all-read").addEventListener("click", async () => {
      try {
        await sbFetch("/rest/v1/notifications?read=eq.false", {
          method: "PATCH",
          body: JSON.stringify({ read: true }),
        });
        await loadDashboard(true);
        renderNotificationsModal();
        showToast("All notifications marked read");
      } catch (err) {
        showToast(err.message);
      }
    });

    // Save Website Settings (syncs instantly to Student Website!)
    $("form-settings").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await sbFetch("/rest/v1/settings?id=eq.1", {
          method: "PATCH",
          body: JSON.stringify({
            tutorial_limit: Math.max(1, Math.min(100, Math.floor(Number($("setting-limit").value) || 5))),
            spots_offset: Math.max(0, Math.min(100, Math.floor(Number($("setting-offset").value) || 0))),
            manual_sold_out: $("setting-manual-soldout").checked,
            updated_at: new Date().toISOString(),
          }),
        });
        $("modal-settings").classList.add("hidden");
        await loadDashboard(true);
        showToast("Student website updated!");
      } catch (err) {
        showToast(err.message);
      }
    });

    // Change manager password via Supabase Auth
    $("form-change-pw").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = $("pw-change-error");
      errEl.textContent = "";
      const pw1 = $("pw-new").value;
      const pw2 = $("pw-new-confirm").value;
      if (pw1.length < 6) {
        errEl.textContent = "New password must be at least 6 characters.";
        return;
      }
      if (pw1 !== pw2) {
        errEl.textContent = "Both password boxes must match.";
        return;
      }
      try {
        await sbFetch("/auth/v1/user", {
          method: "PUT",
          body: JSON.stringify({ password: pw1 }),
        });
        $("pw-new").value = "";
        $("pw-new-confirm").value = "";
        showToast("Password updated!");
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  document.addEventListener("DOMContentLoaded", async () => {
    bindEvents();
    const saved = loadSession();
    if (saved) {
      state.session = saved;
      const ok = await refreshSessionIfNeeded(false);
      if (ok) {
        await loadDashboard(true);
        showApp();
        return;
      }
    }
    renderAuthScreen();
  });
})();
