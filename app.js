/* ============================================================
   ScholarSphere Student Website — Interactive Flow Controller
   Step 1: Runs with placeholder data in config.js and saves
   student details/receipts in localStorage until Step 3
   connects this site to shared online storage & the private app.
   ============================================================ */

(function () {
  "use strict";

  const CFG = window.SITE_CONFIG;
  const STORAGE_KEY_PROFILE = "scholarsphere_student_profile_v1";
  const STORAGE_KEY_RECEIPTS = "scholarsphere_submitted_receipts_v1";

  // Check optional ?soldout=1 preview flag (no admin controls shown in UI)
  const urlParams = new URLSearchParams(window.location.search);
  const previewSoldOut = urlParams.get("soldout") === "1";

  // Welcome screen copy (exact text from project briefing)
  const WELCOME_SCREENS = [
    {
      image: "assets/welcome-journey.jpg",
      alt: "Student backpack and science notebooks on a campus path",
      title: "Are you ready to start your student journey?",
      subtitle: "",
      button: "Next",
    },
    {
      image: "assets/welcome-ebooks.jpg",
      alt: "Three students studying together peacefully around a wooden table",
      title: "Missed things in class?",
      subtitle: "Get clear e-books for your course and close, small-group tutorials.",
      button: "Next",
    },
    {
      image: "assets/welcome-ready.jpg",
      alt: "Tidy wooden study desk with tablet study cards and science books",
      title: "Welcome! Your tutorial stuff is here.",
      subtitle: "",
      button: "Let's go",
    },
  ];

  // State
  const state = {
    welcomeIndex: 0,
    onboardIndex: 0, // 0: name, 1: gender, 2: level, 3: course, 4: email
    selectedOfferId: null,
    hasCopiedAccount: false,
    hasOpenedWhatsApp: false,
    receiptUpload: null, // { file, dataUrl, ref, imagePath, uploadedToCloud }
    isUploadingReceipt: false,
    profile: {
      name: "",
      gender: "",
      level: "",
      course: "",
      ebookKey: "",
      isOtherCourse: false,
      email: "",
      completed: false,
    },
    receipts: [],
  };

  // Helpers
  const $ = (id) => document.getElementById(id);
  const formatNaira = (amount) => "₦" + Number(amount).toLocaleString("en-NG");
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canHoverTilt = () =>
    !prefersReducedMotion() &&
    window.matchMedia &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  let toastTimer = null;
  function showToast(message) {
    const el = $("toast-banner");
    if (!el) return;
    el.textContent = message;
    el.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("is-visible");
    }, 2200);
  }

  function shakeElement(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove("is-shaking");
    void el.offsetWidth;
    el.classList.add("is-shaking");
    el.addEventListener(
      "animationend",
      () => el.classList.remove("is-shaking"),
      { once: true }
    );
  }

  function attachTilt(el, maxDeg) {
    if (!el || el.dataset.tiltBound === "1" || !canHoverTilt()) return;
    el.dataset.tiltBound = "1";
    const limit = Number(maxDeg) || 5;

    el.addEventListener("pointermove", (e) => {
      if (el.classList.contains("is-sold-out")) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * (limit * 2);
      const ry = (px - 0.5) * (limit * 2);
      el.style.transform = `perspective(1000px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
      el.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
      el.classList.add("is-tilting");
    });

    el.addEventListener("pointerleave", () => {
      el.style.transform = "";
      el.classList.remove("is-tilting");
    });
  }

  function firstName() {
    const clean = (state.profile.name || "").trim();
    return clean ? clean.split(/\s+/)[0] : "friend";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let liveStatus = null;

  function getTutorialLimit() {
    if (liveStatus && Number.isFinite(Number(liveStatus.tutorialLimit))) {
      return Number(liveStatus.tutorialLimit);
    }
    return CFG.tutorialLimit;
  }

  function getTutorialSpotsTaken() {
    if (previewSoldOut) return getTutorialLimit();
    if (liveStatus && Number.isFinite(Number(liveStatus.tutorialSpotsTaken))) {
      return Math.min(getTutorialLimit(), Number(liveStatus.tutorialSpotsTaken));
    }
    return Math.min(getTutorialLimit(), CFG.tutorialSpotsTaken);
  }

  function isTutorialSoldOut() {
    if (previewSoldOut) return true;
    if (liveStatus && typeof liveStatus.isSoldOut === "boolean") {
      return liveStatus.isSoldOut;
    }
    return getTutorialSpotsTaken() >= getTutorialLimit();
  }

  async function fetchLiveStatus() {
    if (CFG.supabase && CFG.supabase.url && CFG.supabase.publishableKey) {
      try {
        const res = await fetch(`${CFG.supabase.url}/rest/v1/rpc/get_public_tutorial_status`, {
          method: "POST",
          headers: {
            apikey: CFG.supabase.publishableKey,
            "Content-Type": "application/json",
          },
          body: "{}",
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data && Number.isFinite(Number(data.tutorialLimit))) {
          liveStatus = data;
        }
        return;
      } catch (_) {
        // Fall back gracefully if offline
      }
    }
    try {
      const res = await fetch("/api/public/status", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && Number.isFinite(Number(data.tutorialLimit))) {
        liveStatus = data;
      }
    } catch (_) {}
  }

  function syncStudentProfile() {
    if (!state.profile.name || !state.profile.email) return;
    if (CFG.supabase && CFG.supabase.url && CFG.supabase.publishableKey) {
      fetch(`${CFG.supabase.url}/rest/v1/rpc/register_student`, {
        method: "POST",
        headers: {
          apikey: CFG.supabase.publishableKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_name: state.profile.name,
          p_gender: state.profile.gender,
          p_level: state.profile.level,
          p_subjects: state.profile.course,
          p_ebook_key: state.profile.ebookKey,
          p_email: state.profile.email,
        }),
      }).catch(() => {});
      return;
    }
    fetch("/api/public/students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: state.profile.name,
        gender: state.profile.gender,
        level: state.profile.level,
        subjects: state.profile.course,
        ebookKey: state.profile.ebookKey,
        email: state.profile.email,
      }),
    }).catch(() => {});
  }

  function getEbookLabel(ebookKey) {
    const eb = CFG.ebooks[ebookKey];
    return eb ? eb.shortTitle : "Physics + Maths";
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(state.profile));
      localStorage.setItem(STORAGE_KEY_RECEIPTS, JSON.stringify(state.receipts));
    } catch (_) {
      // Ignore storage quota issues (e.g., very large receipt screenshot)
    }
  }

  function loadState() {
    try {
      const savedProfile = localStorage.getItem(STORAGE_KEY_PROFILE);
      if (savedProfile) {
        const parsed = JSON.parse(savedProfile);
        state.profile = { ...state.profile, ...parsed };
      }
      const savedReceipts = localStorage.getItem(STORAGE_KEY_RECEIPTS);
      if (savedReceipts) {
        state.receipts = JSON.parse(savedReceipts) || [];
      }
    } catch (_) {
      // Ignore malformed storage
    }
  }

  // View Switching
  const ALL_VIEWS = [
    "view-welcome",
    "view-onboarding",
    "view-level-empty",
    "view-celebration",
    "view-offers",
    "view-pay",
  ];

  function showView(viewId, direction) {
    ALL_VIEWS.forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.classList.add("hidden");
      el.classList.remove("slide-forward", "slide-back");
    });

    const target = $(viewId);
    if (!target) return;
    target.classList.remove("hidden");
    if (direction === "forward") {
      void target.offsetWidth;
      target.classList.add("slide-forward");
    } else if (direction === "back") {
      void target.offsetWidth;
      target.classList.add("slide-back");
    }

    updateHeader();
    document.body.classList.toggle("is-app-mode", viewId !== "view-welcome");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateHeader() {
    const meta = $("header-student-meta");
    const onMainScreens =
      !$("view-offers").classList.contains("hidden") ||
      !$("view-pay").classList.contains("hidden");
    const showMeta =
      state.profile.completed &&
      state.profile.level === "100" &&
      onMainScreens;

    if (showMeta) {
      meta.classList.remove("hidden");
      const nameStr = firstName();
      $("chip-student-name").textContent = nameStr;
      const initialEl = $("chip-student-initial");
      if (initialEl) {
        initialEl.textContent = nameStr.charAt(0).toUpperCase() || "S";
      }
      $("chip-student-course").textContent = state.profile.course
        ? state.profile.course
        : "100 Level";
    } else {
      meta.classList.add("hidden");
    }

    const helpFab = $("need-help-fab");
    if (helpFab) {
      helpFab.classList.toggle("hidden", !onMainScreens);
      if (onMainScreens) {
        const helpMsg = encodeURIComponent(
          `Hello, I need help with ${CFG.brandName}.${state.profile.name ? ` Name: ${state.profile.name}.` : ""}${state.profile.email ? ` Gmail: ${state.profile.email}.` : ""}`
        );
        helpFab.href = `https://wa.me/${CFG.payment.whatsappNumber}?text=${helpMsg}`;
      }
    }
  }

  // Branding
  function applyBranding() {
    document.title = `${CFG.brandName} — ${CFG.universityName} 100-Level E-books & Tutorials`;
    $("brand-name-text").textContent = CFG.brandName;
    $("school-name-inline").textContent = CFG.universityName;
    $("footer-text").textContent = CFG.isPlaceholderMode
      ? `${CFG.brandName} · Temporary preview using placeholder details`
      : `${CFG.brandName} · ${CFG.universityName}`;
  }

  // ==================== WELCOME FLOW ====================

  function renderWelcome(direction) {
    const screen = WELCOME_SCREENS[state.welcomeIndex];
    const img = $("welcome-img");
    img.src = screen.image;
    img.alt = screen.alt;
    $("welcome-title").textContent = screen.title;

    const sub = $("welcome-subtitle");
    if (screen.subtitle) {
      sub.textContent = screen.subtitle;
      sub.classList.remove("hidden");
    } else {
      sub.textContent = "";
      sub.classList.add("hidden");
    }

    $("welcome-next-label").textContent = screen.button;
    $("welcome-back-btn").classList.toggle("hidden", state.welcomeIndex === 0);

    document.querySelectorAll(".welcome-dot").forEach((dot, idx) => {
      dot.classList.toggle("active", idx === state.welcomeIndex);
    });

    showView("view-welcome", direction);
  }

  // ==================== CHAT ONBOARDING ====================

  const ONBOARD_STEPS = [
    "step-name",
    "step-gender",
    "step-level",
    "step-course",
    "step-email",
  ];

  function showOnboardStep(index, direction) {
    state.onboardIndex = index;
    showView("view-onboarding");

    ONBOARD_STEPS.forEach((stepId, i) => {
      const el = $(stepId);
      el.classList.toggle("hidden", i !== index);
      el.classList.remove("slide-forward", "slide-back");
    });

    const activeEl = $(ONBOARD_STEPS[index]);
    void activeEl.offsetWidth;
    if (direction === "forward") activeEl.classList.add("slide-forward");
    if (direction === "back") activeEl.classList.add("slide-back");

    const pct = ((index + 1) / ONBOARD_STEPS.length) * 100;
    $("onboard-progress-fill").style.width = `${pct}%`;
    $("onboard-progress-label").textContent = `${index + 1} of ${ONBOARD_STEPS.length}`;

    // Personalize copy using the student's name
    const name = firstName();
    if (index === 0) {
      $("input-name").value = state.profile.name || "";
      setTimeout(() => $("input-name").focus(), 200);
    } else if (index === 1) {
      $("bubble-gender").textContent = `Nice to meet you, ${name}!`;
      $("title-gender").textContent = `${name}, are you male or female?`;
      syncGenderCards();
    } else if (index === 2) {
      $("bubble-level").textContent = `Got it, ${name}!`;
      syncLevelCards();
    } else if (index === 3) {
      $("bubble-course").textContent = `100 Level — pick your subjects, ${name}`;
      syncCourseCards();
    } else if (index === 4) {
      $("bubble-email").textContent = `Last step, ${name} — almost there!`;
      $("input-email-1").value = state.profile.email || "";
      $("input-email-2").value = state.profile.email || "";
      validateEmailLive();
    }
  }

  function syncGenderCards() {
    document.querySelectorAll("[data-gender]").forEach((btn) => {
      const isSelected = btn.dataset.gender === state.profile.gender;
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });
  }

  function syncLevelCards() {
    document.querySelectorAll("[data-level]").forEach((btn) => {
      const isSelected = btn.dataset.level === state.profile.level;
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });
  }

  function syncCourseCards() {
    document.querySelectorAll("[data-course-name]").forEach((btn) => {
      const isSelected = btn.dataset.courseName === state.profile.course;
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });
  }

  function isValidEmailFormat(val) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val);
  }

  function validateEmailLive() {
    const e1 = $("input-email-1").value.trim().toLowerCase();
    const e2 = $("input-email-2").value.trim().toLowerCase();
    const f1 = $("feedback-email-1");
    const f2 = $("feedback-email-2");
    const i1 = $("input-email-1");
    const i2 = $("input-email-2");
    const pillGmail = $("pill-gmail");
    const pillMatch = $("pill-match");

    i1.classList.remove("input-error", "input-ok");
    i2.classList.remove("input-error", "input-ok");
    f1.className = "field-feedback";
    f2.className = "field-feedback";
    f1.textContent = "";
    f2.textContent = "";

    const validFormat = isValidEmailFormat(e1);
    const isGmail = validFormat && e1.endsWith("@gmail.com");
    const isMatch = validFormat && e2.length > 0 && e1 === e2;

    if (pillGmail) pillGmail.classList.toggle("is-done", isGmail);
    if (pillMatch) pillMatch.classList.toggle("is-done", isMatch);

    if (e1) {
      if (!validFormat) {
        i1.classList.add("input-error");
        f1.classList.add("error");
        f1.textContent = "That doesn't look like a complete email address yet.";
      } else if (!e1.endsWith("@gmail.com")) {
        f1.classList.add("warn");
        f1.textContent = "Heads up: a Gmail address (@gmail.com) works best for Google Drive sharing.";
      } else {
        i1.classList.add("input-ok");
        f1.classList.add("ok");
        f1.textContent = "Gmail format looks good.";
      }
    }

    if (e2) {
      if (e1 !== e2) {
        i2.classList.add("input-error");
        f2.classList.add("error");
        f2.textContent = "The two emails don't match yet — please double-check.";
      } else if (validFormat) {
        i2.classList.add("input-ok");
        f2.classList.add("ok");
        f2.textContent = "Both emails match!";
      }
    }
  }

  // ==================== CELEBRATION CONFETTI ====================

  function launchConfetti() {
    if (prefersReducedMotion()) return;
    const canvas = $("confetti-canvas");
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ["#154c3a", "#c98a2c", "#2d7d61", "#d98b6c", "#8eb8a3", "#e6c373"];
    const pieces = Array.from({ length: 85 }, () => ({
      x: window.innerWidth * 0.5 + (Math.random() - 0.5) * 200,
      y: window.innerHeight * 0.34,
      vx: (Math.random() - 0.5) * 10,
      vy: -Math.random() * 10 - 3,
      w: Math.random() * 9 + 6,
      h: Math.random() * 5 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.24,
      tilt: Math.random() * Math.PI * 2,
      vTilt: (Math.random() - 0.5) * 0.2,
      alpha: 1,
    }));

    let frame = 0;
    function draw() {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      frame += 1;
      let alive = 0;
      pieces.forEach((p) => {
        p.x += p.vx + Math.sin(p.tilt) * 0.35;
        p.y += p.vy;
        p.vy += 0.22;
        p.vx *= 0.985;
        p.rot += p.vRot;
        p.tilt += p.vTilt;
        if (frame > 58) p.alpha -= 0.022;
        if (p.alpha > 0 && p.y < window.innerHeight + 30) {
          alive += 1;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(1, Math.max(0.2, Math.abs(Math.cos(p.tilt))));
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      });

      if (alive > 0 && frame < 150) {
        requestAnimationFrame(draw);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    }
    requestAnimationFrame(draw);
  }

  function showCelebration() {
    $("celebration-title").textContent = `You're all set, ${firstName()}!`;
    $("celebration-summary").innerHTML = `
      <span class="summary-tag">100 Level</span>
      <span class="summary-tag">${escapeHtml(state.profile.course)}</span>
      <span class="summary-tag">${escapeHtml(state.profile.email)}</span>
    `;
    showView("view-celebration", "forward");
    launchConfetti();
  }

  // ==================== 3D MINI HARDCOVER BOOK BUILDER ====================

  function buildBookVisual(offer) {
    if (offer.id === "physics-maths") {
      return `
        <div class="book-stage" aria-hidden="true">
          <div class="mini-book mini-book-pm">
            <div class="mini-book-inner">
              <span class="mini-book-foil"></span>
              <span class="mini-book-label">Physics &amp; Maths</span>
              <span class="mini-book-sub">100 LVL</span>
            </div>
          </div>
        </div>
      `;
    }
    if (offer.id === "bio-chem") {
      return `
        <div class="book-stage" aria-hidden="true">
          <div class="mini-book mini-book-bc">
            <div class="mini-book-inner">
              <span class="mini-book-foil"></span>
              <span class="mini-book-label">Biology &amp; Chem</span>
              <span class="mini-book-sub">100 LVL</span>
            </div>
          </div>
        </div>
      `;
    }
    if (offer.id === "both-ebooks" || offer.id === "tutorial-both") {
      return `
        <div class="book-stage is-bundle" aria-hidden="true">
          <div class="mini-book mini-book-pm">
            <div class="mini-book-inner">
              <span class="mini-book-foil"></span>
              <span class="mini-book-label">${offer.type === "tutorial" ? "Phys + Math" : "Phys + Math"}</span>
              <span class="mini-book-sub">${offer.type === "tutorial" ? "TUT" : "100"}</span>
            </div>
          </div>
          <div class="mini-book mini-book-bc">
            <div class="mini-book-inner">
              <span class="mini-book-foil"></span>
              <span class="mini-book-label">${offer.type === "tutorial" ? "Bio + Chem" : "Bio + Chem"}</span>
              <span class="mini-book-sub">${offer.type === "tutorial" ? "TUT" : "100"}</span>
            </div>
          </div>
        </div>
      `;
    }
    // Single-track Small-Group Tutorial (matching e-book color)
    const isBio = offer.id === "tutorial-bc";
    return `
      <div class="book-stage" aria-hidden="true">
        <div class="mini-book ${isBio ? "mini-book-bc" : "mini-book-tut"}">
          <div class="mini-book-inner">
            <span class="mini-book-foil"></span>
            <span class="mini-book-label">Live Small Group</span>
            <span class="mini-book-sub">MAX 5</span>
          </div>
        </div>
      </div>
    `;
  }

  // ==================== MAIN OFFERS PAGE (100-LEVEL ONLY) ====================

  function renderOffers() {
    // Hard safety guard: only 100-level students reach offers
    if (state.profile.level !== "100") {
      $("level-empty-title").textContent = "Nothing available for you yet";
      showView("view-level-empty");
      return;
    }

    const activeTrack =
      state.profile.ebookKey === "bio-chem" || state.profile.ebookKey === "both"
        ? state.profile.ebookKey
        : "physics-maths";

    $("offers-greeting").textContent = `Hi ${firstName()}, here are your options`;
    if (activeTrack === "both") {
      $("offers-subtitle").textContent =
        "Showing both e-books (all 4 subjects) plus the combined small-group tutorial option.";
    } else if (activeTrack === "bio-chem") {
      $("offers-subtitle").textContent =
        "Showing Biology + Chemistry e-book and small-group tutorial (includes the e-book free).";
    } else {
      $("offers-subtitle").textContent =
        "Showing Physics + Maths e-book and small-group tutorial (includes the e-book free).";
    }

    const limit = getTutorialLimit();
    const spotsTaken = getTutorialSpotsTaken();
    const soldOut = isTutorialSoldOut();
    const spotsLeft = soldOut ? 0 : Math.max(0, limit - spotsTaken);
    const fillPct = Math.min(100, (spotsTaken / Math.max(1, limit)) * 100);

    const visibleOffers = CFG.offers.filter(
      (offer) => Array.isArray(offer.tracks) && offer.tracks.includes(activeTrack)
    );

    const grid = $("offers-grid");
    grid.innerHTML = visibleOffers
      .map((offer) => {
        const isTutorial = offer.type === "tutorial";
        const cardSoldOut = isTutorial && soldOut;
        const featured = isTutorial && !soldOut;

        const badgeText = cardSoldOut ? "Sold Out" : offer.badge;
        const listItems = offer.includes
          .map(
            (item) => `
              <li>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
                <span>${escapeHtml(item)}</span>
              </li>
            `
          )
          .join("");

        const peekItems = (offer.peekTopics || [])
          .map((topic) => `<li>${escapeHtml(topic)}</li>`)
          .join("");

        const peekHtml = peekItems
          ? `
            <button type="button" class="peek-toggle-btn" aria-expanded="false" data-peek-toggle="${escapeHtml(offer.id)}">
              <span>What's inside?</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="peek-drawer" id="peek-${escapeHtml(offer.id)}">
              <div class="peek-drawer-inner">
                <ul>${peekItems}</ul>
              </div>
            </div>
          `
          : "";

        const spotsHtml = isTutorial
          ? `
            <div class="spots-meter ${cardSoldOut ? "full" : ""}">
              <div class="spots-meter-row">
                <span>${spotsTaken} of ${limit} spots taken</span>
                <span>${cardSoldOut ? "Full" : `${spotsLeft} left`}</span>
              </div>
              <div class="spots-track">
                <div class="spots-fill" data-target-width="${fillPct}" style="width: 0%;"></div>
              </div>
            </div>
          `
          : "";

        const btnLabel = cardSoldOut
          ? "Sold Out"
          : isTutorial
          ? `Reserve — ${formatNaira(offer.price)}`
          : `Choose — ${formatNaira(offer.price)}`;

        return `
          <article class="offer-card tilt-surface ${featured ? "is-featured" : ""} ${cardSoldOut ? "is-sold-out" : ""}" data-tilt="3.5">
            <span class="glare-layer" aria-hidden="true"></span>
            <div class="offer-visual-row">
              <div class="offer-meta-col">
                <span class="offer-label">${escapeHtml(badgeText)}</span>
                <h2 class="offer-title" style="margin-bottom: 0;">${escapeHtml(offer.title)}</h2>
                <div class="offer-price" style="margin-bottom: 0;">${formatNaira(offer.price)}</div>
              </div>
              ${buildBookVisual(offer)}
            </div>
            <p class="offer-desc">${escapeHtml(offer.description)}</p>
            ${spotsHtml}
            <ul class="offer-list">${listItems}</ul>
            ${peekHtml}
            <button
              type="button"
              class="btn ${cardSoldOut ? "btn-secondary" : "btn-primary"} btn-full"
              data-select-offer="${escapeHtml(offer.id)}"
              id="btn-offer-${escapeHtml(offer.id)}"
              ${cardSoldOut ? "disabled" : ""}
            >
              ${escapeHtml(btnLabel)}
            </button>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-select-offer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.selectOffer;
        const selected = CFG.offers.find((o) => o.id === id);
        if (selected && selected.type === "tutorial" && isTutorialSoldOut()) return;
        openPaySection(id);
      });
    });

    grid.querySelectorAll("[data-peek-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.peekToggle;
        const drawer = $(`peek-${id}`);
        if (!drawer) return;
        const opening = btn.getAttribute("aria-expanded") !== "true";
        btn.setAttribute("aria-expanded", String(opening));
        drawer.classList.toggle("is-open", opening);
      });
    });

    grid.querySelectorAll(".offer-card.tilt-surface").forEach((card) => {
      attachTilt(card, card.dataset.tilt);
    });

    showView("view-offers", "forward");

    // Animate tutorial spot bar fill smoothly after view appears
    requestAnimationFrame(() => {
      setTimeout(() => {
        grid.querySelectorAll(".spots-fill[data-target-width]").forEach((bar) => {
          bar.style.width = `${bar.dataset.targetWidth}%`;
        });
      }, 90);
    });
  }

  // ==================== PAYMENT SECTION (REDESIGNED CHECKOUT) ====================

  function buildWhatsAppReceiptUrl(offer, ref) {
    const lines = ["Hello, I just made a bank transfer. Here is my receipt:"];
    if (ref) lines.push(`Ref: ${ref}`);
    lines.push(
      `Paid for: ${offer.title}`,
      `Amount: ${formatNaira(offer.price)}`,
      `Name: ${state.profile.name}`,
      `Male/Female: ${state.profile.gender}`,
      `Level: ${state.profile.level} Level`,
      `Subjects: ${state.profile.course}`,
      `Gmail: ${state.profile.email}`
    );
    if (state.receiptUpload) {
      lines.push("Receipt image: Uploaded on website (also attaching here)");
    }
    return `https://wa.me/${CFG.payment.whatsappNumber}?text=${encodeURIComponent(lines.join("\n"))}`;
  }

  function setReceiptStatusPill(text, mode) {
    const pill = $("receipt-upload-status");
    if (!pill) return;
    pill.textContent = text;
    pill.classList.remove("is-uploading", "is-done");
    if (mode === "uploading") pill.classList.add("is-uploading");
    if (mode === "done") pill.classList.add("is-done");
  }

  function setWhatsAppLocked(locked) {
    const link = $("whatsapp-receipt-link");
    const lockIcon = $("wa-btn-lock-icon");
    const chatIcon = $("wa-btn-chat-icon");
    const label = $("wa-btn-label");
    const footnote = $("wa-btn-footnote");
    if (!link) return;

    link.classList.toggle("is-locked", locked);
    link.setAttribute("aria-disabled", String(locked));
    if (lockIcon) lockIcon.classList.toggle("hidden", !locked);
    if (chatIcon) chatIcon.classList.toggle("hidden", locked);
    if (label) {
      label.textContent = locked
        ? "Upload receipt image to unlock WhatsApp"
        : "Send Receipt on WhatsApp";
    }
    if (footnote) {
      footnote.textContent = locked
        ? "Upload your transfer screenshot above to unlock WhatsApp. Your details will be pre-filled automatically."
        : "Receipt attached! Tap the green button to open WhatsApp with your details pre-filled.";
    }
  }

  function resetPayReceiptUpload() {
    state.receiptUpload = null;
    state.isUploadingReceipt = false;
    const input = $("pay-receipt-input");
    if (input) input.value = "";
    const zone = $("pay-upload-zone");
    const preview = $("pay-upload-preview");
    const img = $("pay-preview-img");
    if (zone) zone.classList.remove("hidden", "drag-over");
    if (preview) preview.classList.add("hidden");
    if (img) img.removeAttribute("src");
    setReceiptStatusPill("Required", "required");
    setWhatsAppLocked(true);
  }

  function openPayLightbox(src) {
    const lb = $("pay-receipt-lightbox");
    const img = $("pay-lightbox-img");
    if (!lb || !img || !src) return;
    img.src = src;
    lb.classList.remove("hidden");
  }

  function closePayLightbox() {
    const lb = $("pay-receipt-lightbox");
    if (!lb) return;
    lb.classList.add("hidden");
  }

  async function uploadReceiptToSupabase(file, offer, ref) {
    if (!CFG.supabase || !CFG.supabase.url || !CFG.supabase.publishableKey) {
      return { ok: false, path: "" };
    }
    const rawExt = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const ext = ["jpg", "jpeg", "png", "webp", "gif"].includes(rawExt) ? rawExt : "jpg";
    const safeName = `${ref}-${Date.now()}.${ext}`;

    const uploadRes = await fetch(`${CFG.supabase.url}/storage/v1/object/receipts/${encodeURIComponent(safeName)}`, {
      method: "POST",
      headers: {
        apikey: CFG.supabase.publishableKey,
        "Content-Type": file.type || "image/jpeg",
      },
      body: file,
    });

    if (!uploadRes.ok) {
      return { ok: false, path: "" };
    }

    const rpcRes = await fetch(`${CFG.supabase.url}/rest/v1/rpc/submit_receipt`, {
      method: "POST",
      headers: {
        apikey: CFG.supabase.publishableKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_ref: ref,
        p_name: state.profile.name,
        p_gender: state.profile.gender,
        p_level: state.profile.level,
        p_subjects: state.profile.course,
        p_email: state.profile.email,
        p_offer_id: offer.id,
        p_offer_title: offer.title,
        p_amount: offer.price,
        p_image_path: safeName,
      }),
    });

    if (!rpcRes.ok) {
      return { ok: false, path: safeName };
    }

    return { ok: true, path: safeName };
  }

  function handlePayReceiptFile(file) {
    if (!file) return;
    const offer = CFG.offers.find((o) => o.id === state.selectedOfferId);
    if (!offer) return;

    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const isImage = allowed.includes(file.type) || (file.type && file.type.startsWith("image/"));
    if (!isImage) {
      shakeElement($("pay-upload-block"));
      showToast("Please choose a receipt image (JPG, PNG, or WebP).");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      shakeElement($("pay-upload-block"));
      showToast("Image is too large. Please keep it under 5 MB.");
      return;
    }

    const ref = `SS-${String(Math.floor(100000 + Math.random() * 900000))}`;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = String(ev.target?.result || "");
      state.receiptUpload = {
        file,
        dataUrl,
        ref,
        imagePath: "",
        uploadedToCloud: false,
      };
      state.isUploadingReceipt = true;

      $("pay-preview-img").src = dataUrl;
      $("pay-preview-name").textContent = file.name || `${ref}.jpg`;
      $("pay-preview-sub").textContent = `Ref: ${ref} · Tap image to zoom`;
      $("pay-upload-zone").classList.add("hidden");
      $("pay-upload-preview").classList.remove("hidden");

      // Unlock WhatsApp immediately so a student is never blocked even if offline/SQL pending
      $("whatsapp-receipt-link").href = buildWhatsAppReceiptUrl(offer, ref);
      setWhatsAppLocked(false);
      setReceiptStatusPill("Uploading...", "uploading");

      try {
        const result = await uploadReceiptToSupabase(file, offer, ref);
        // Ensure user hasn't removed or replaced the file while uploading
        if (!state.receiptUpload || state.receiptUpload.ref !== ref) return;
        state.receiptUpload.imagePath = result.path;
        state.receiptUpload.uploadedToCloud = result.ok;
        if (result.ok) {
          setReceiptStatusPill("Saved ✓", "done");
          $("pay-preview-sub").textContent = `Ref: ${ref} · Saved · Tap to zoom`;
          showToast("Receipt uploaded! WhatsApp is unlocked.");
        } else {
          setReceiptStatusPill("Attached ✓", "done");
          $("pay-preview-sub").textContent = `Ref: ${ref} · Attached · Tap to zoom`;
          showToast("Receipt attached! Tap WhatsApp to send it.");
        }
      } catch (_) {
        if (!state.receiptUpload || state.receiptUpload.ref !== ref) return;
        setReceiptStatusPill("Attached ✓", "done");
        $("pay-preview-sub").textContent = `Ref: ${ref} · Attached · Tap to zoom`;
        showToast("Receipt attached! Tap WhatsApp to send it.");
      } finally {
        if (state.receiptUpload && state.receiptUpload.ref === ref) {
          state.isUploadingReceipt = false;
        }
      }
    };
    reader.readAsDataURL(file);
  }

  function openPaySection(offerId) {
    const offer = CFG.offers.find((o) => o.id === offerId);
    if (!offer) return;
    if (offer.type === "tutorial" && isTutorialSoldOut()) return;

    state.selectedOfferId = offerId;

    // Order Summary Ticket
    $("pay-item-name").textContent = offer.title;
    $("pay-item-price").textContent = formatNaira(offer.price);
    $("pay-student-gmail").textContent = state.profile.email || "you@gmail.com";

    const perksList = $("pay-ticket-perks");
    const perks = [
      ...offer.includes,
      "Download, print & copy turned off",
    ];
    perksList.innerHTML = perks
      .map((p) => `<li>${escapeHtml(p)}</li>`)
      .join("");

    // Bank transfer details (NO Paystack)
    $("pay-bank-name").textContent = CFG.payment.bankName;
    $("pay-account-number").textContent = CFG.payment.accountNumber;
    $("pay-account-name").textContent = CFG.payment.accountName;
    $("pay-receipt-number").textContent = CFG.payment.receiptNumber;

    // Require receipt image upload before unlocking WhatsApp button
    resetPayReceiptUpload();
    $("whatsapp-receipt-link").href = buildWhatsAppReceiptUrl(offer, "");

    state.hasCopiedAccount = false;
    state.hasOpenedWhatsApp = false;
    updatePayChecklist();

    showView("view-pay", "forward");
  }

  function updatePayChecklist() {
    $("pay-step-transfer")?.classList.toggle("is-done", state.hasCopiedAccount);
    $("pay-step-whatsapp")?.classList.toggle("is-done", state.hasOpenedWhatsApp);
  }

  function copyText(text, btn, toastMsg) {
    const fallbackCopy = () => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch (_) {}
      document.body.removeChild(ta);
    };

    const done = () => {
      const labelTarget = btn.querySelector("span") || btn;
      const original = btn.dataset.originalLabel || labelTarget.textContent.trim();
      btn.dataset.originalLabel = original;
      labelTarget.textContent = "Copied!";
      btn.classList.add("copied");
      showToast(toastMsg || "Copied to clipboard");
      setTimeout(() => {
        labelTarget.textContent = original;
        btn.classList.remove("copied");
      }, 1800);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        fallbackCopy();
        done();
      });
    } else {
      fallbackCopy();
      done();
    }
  }

  // ==================== EVENT BINDINGS ====================

  function bindEvents() {
    // 3D tilt on welcome illustration frame
    attachTilt($("welcome-art-frame"), 7);

    // Touch / pointer swipe navigation on welcome screens
    const swipeArea = $("welcome-swipe-area");
    let swipeStartX = null;
    swipeArea.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      swipeStartX = e.clientX;
    });
    swipeArea.addEventListener("pointerup", (e) => {
      if (swipeStartX === null) return;
      const dx = e.clientX - swipeStartX;
      swipeStartX = null;
      if (Math.abs(dx) < 55) return;
      if (dx < 0 && state.welcomeIndex < WELCOME_SCREENS.length - 1) {
        state.welcomeIndex += 1;
        renderWelcome("forward");
      } else if (dx > 0 && state.welcomeIndex > 0) {
        state.welcomeIndex -= 1;
        renderWelcome("back");
      }
    });
    swipeArea.addEventListener("pointercancel", () => {
      swipeStartX = null;
    });

    // Brand click
    $("brand-home-link").addEventListener("click", (e) => {
      e.preventDefault();
      if (state.profile.completed && state.profile.level === "100") {
        renderOffers();
      } else {
        state.welcomeIndex = 0;
        renderWelcome("back");
      }
    });

    // Edit Details Quick-Edit Modal
    const editModal = $("edit-details-modal");
    const editErr = $("edit-modal-error");
    const draft = { gender: "", level: "", course: "", ebookKey: "" };

    function syncEditModalPills() {
      document.querySelectorAll("[data-edit-gender]").forEach((b) => {
        b.classList.toggle("active", b.dataset.editGender === draft.gender);
      });
      document.querySelectorAll("[data-edit-level]").forEach((b) => {
        b.classList.toggle("active", b.dataset.editLevel === draft.level);
      });
      document.querySelectorAll("[data-edit-track]").forEach((b) => {
        b.classList.toggle("active", b.dataset.editTrack === draft.ebookKey);
      });
    }

    function openEditModal() {
      $("edit-name").value = state.profile.name || "";
      $("edit-email-1").value = state.profile.email || "";
      $("edit-email-2").value = state.profile.email || "";
      draft.gender = state.profile.gender || "Female";
      draft.level = state.profile.level || "100";
      draft.course = state.profile.course || "Physics + Maths";
      draft.ebookKey = state.profile.ebookKey || "physics-maths";
      editErr.textContent = "";
      syncEditModalPills();
      editModal.classList.remove("hidden");
      setTimeout(() => $("edit-name").focus(), 120);
    }

    function closeEditModal() {
      editModal.classList.add("hidden");
      editErr.textContent = "";
    }

    $("edit-profile-btn").addEventListener("click", openEditModal);
    $("edit-modal-close-btn").addEventListener("click", closeEditModal);
    $("edit-modal-cancel-btn").addEventListener("click", closeEditModal);
    editModal.addEventListener("click", (e) => {
      if (e.target === editModal) closeEditModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !editModal.classList.contains("hidden")) {
        closeEditModal();
      }
    });

    document.querySelectorAll("[data-edit-gender]").forEach((b) => {
      b.addEventListener("click", () => {
        draft.gender = b.dataset.editGender;
        syncEditModalPills();
      });
    });

    document.querySelectorAll("[data-edit-level]").forEach((b) => {
      b.addEventListener("click", () => {
        draft.level = b.dataset.editLevel;
        syncEditModalPills();
      });
    });

    document.querySelectorAll("[data-edit-track]").forEach((b) => {
      b.addEventListener("click", () => {
        draft.ebookKey = b.dataset.editTrack;
        draft.course = b.dataset.editCourse;
        syncEditModalPills();
      });
    });

    $("form-edit-details").addEventListener("submit", (e) => {
      e.preventDefault();
      const newName = $("edit-name").value.trim();
      const newE1 = $("edit-email-1").value.trim().toLowerCase();
      const newE2 = $("edit-email-2").value.trim().toLowerCase();

      if (newName.length < 2) {
        editErr.textContent = "Please enter your name.";
        shakeElement(editModal.querySelector(".edit-modal-card"));
        $("edit-name").focus();
        return;
      }
      if (!isValidEmailFormat(newE1)) {
        editErr.textContent = "Please enter a valid Gmail address.";
        shakeElement(editModal.querySelector(".edit-modal-card"));
        $("edit-email-1").focus();
        return;
      }
      if (newE1 !== newE2) {
        editErr.textContent = "Both Gmail fields must match exactly.";
        shakeElement(editModal.querySelector(".edit-modal-card"));
        $("edit-email-2").focus();
        return;
      }

      state.profile.name = newName;
      state.profile.gender = draft.gender;
      state.profile.level = draft.level;
      state.profile.course = draft.course;
      state.profile.ebookKey = draft.ebookKey;
      state.profile.email = newE1;
      state.profile.completed = true;
      saveState();
      syncStudentProfile();
      closeEditModal();
      showToast("Details updated!");

      if (state.profile.level !== "100") {
        $("level-empty-title").textContent = `Nothing available for ${state.profile.level} level yet`;
        showView("view-level-empty", "forward");
        return;
      }

      const onPay = !$("view-pay").classList.contains("hidden");
      if (onPay && state.selectedOfferId) {
        const currentOffer = CFG.offers.find((o) => o.id === state.selectedOfferId);
        if (currentOffer && currentOffer.tracks.includes(state.profile.ebookKey)) {
          openPaySection(state.selectedOfferId);
        } else {
          renderOffers();
        }
      } else {
        renderOffers();
      }
    });

    // Quick switch subjects button on Offers page
    $("btn-switch-subjects").addEventListener("click", () => {
      showOnboardStep(3, "back");
    });

    // Welcome navigation
    $("welcome-next-btn").addEventListener("click", () => {
      if (state.welcomeIndex < WELCOME_SCREENS.length - 1) {
        state.welcomeIndex += 1;
        renderWelcome("forward");
      } else {
        showOnboardStep(0, "forward");
      }
    });

    $("welcome-back-btn").addEventListener("click", () => {
      if (state.welcomeIndex > 0) {
        state.welcomeIndex -= 1;
        renderWelcome("back");
      }
    });

    document.querySelectorAll(".welcome-dot").forEach((dot) => {
      dot.addEventListener("click", () => {
        const idx = Number(dot.dataset.welcomeDot);
        const dir = idx >= state.welcomeIndex ? "forward" : "back";
        state.welcomeIndex = idx;
        renderWelcome(dir);
      });
    });

    // Onboarding back button
    $("onboard-back-btn").addEventListener("click", () => {
      if (state.onboardIndex === 0) {
        state.welcomeIndex = WELCOME_SCREENS.length - 1;
        renderWelcome("back");
      } else {
        showOnboardStep(state.onboardIndex - 1, "back");
      }
    });

    // Q1: Name + live friendly greeting echo
    const nameEcho = $("name-live-echo");
    function updateNameEcho() {
      const clean = $("input-name").value.trim();
      if (clean.length >= 2) {
        const first = clean.split(/\s+/)[0];
        nameEcho.textContent = `Hey ${first}! Ready to jump in?`;
        nameEcho.classList.remove("hidden");
      } else {
        nameEcho.classList.add("hidden");
      }
    }

    $("form-name").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = $("input-name").value.trim();
      const fb = $("feedback-name");
      if (val.length < 2) {
        $("input-name").classList.add("input-error");
        fb.className = "field-feedback error";
        fb.textContent = "Please enter your name so we can personalize this for you.";
        shakeElement($("step-name"));
        $("input-name").focus();
        return;
      }
      $("input-name").classList.remove("input-error");
      fb.textContent = "";
      state.profile.name = val;
      saveState();
      showOnboardStep(1, "forward");
    });

    $("input-name").addEventListener("input", () => {
      $("input-name").classList.remove("input-error");
      $("feedback-name").textContent = "";
      updateNameEcho();
    });

    // Q2: Gender tap cards (kept so registered students list records Male/Female)
    document.querySelectorAll("[data-gender]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.profile.gender = btn.dataset.gender;
        $("feedback-gender").textContent = "";
        syncGenderCards();
        saveState();
        setTimeout(() => showOnboardStep(2, "forward"), 240);
      });
    });

    $("btn-gender-next").addEventListener("click", () => {
      if (!state.profile.gender) {
        const fb = $("feedback-gender");
        fb.className = "field-feedback error";
        fb.textContent = "Tap either Male or Female to continue.";
        shakeElement($("step-gender"));
        return;
      }
      showOnboardStep(2, "forward");
    });

    // Q3: Level tap cards (100, 200, 300, 400 — nothing available yet above 100)
    document.querySelectorAll("[data-level]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.profile.level = btn.dataset.level;
        $("feedback-level").textContent = "";
        syncLevelCards();
        saveState();
        setTimeout(() => proceedFromLevel(), 220);
      });
    });

    $("btn-level-next").addEventListener("click", () => {
      if (!state.profile.level) {
        const fb = $("feedback-level");
        fb.className = "field-feedback error";
        fb.textContent = "Please tap your current level.";
        shakeElement($("step-level"));
        return;
      }
      proceedFromLevel();
    });

    function proceedFromLevel() {
      if (state.profile.level !== "100") {
        $("level-empty-title").textContent = `Nothing available for ${state.profile.level} level yet`;
        showView("view-level-empty", "forward");
        return;
      }
      showOnboardStep(3, "forward");
    }

    $("btn-change-level").addEventListener("click", () => {
      showOnboardStep(2, "back");
    });

    // Q4: Subject pair tap cards (Physics + Maths or Biology + Chemistry only)
    document.querySelectorAll("[data-course-name]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.profile.isOtherCourse = false;
        state.profile.course = btn.dataset.courseName;
        state.profile.ebookKey = btn.dataset.courseEbook;
        $("feedback-course").textContent = "";
        syncCourseCards();
        saveState();
        setTimeout(() => showOnboardStep(4, "forward"), 240);
      });
    });

    $("btn-course-next").addEventListener("click", () => {
      const fb = $("feedback-course");
      if (!state.profile.course || !state.profile.ebookKey) {
        fb.className = "field-feedback error";
        fb.textContent = "Please tap Physics + Maths, Biology + Chemistry, or Both to continue.";
        shakeElement($("step-course"));
        return;
      }
      fb.textContent = "";
      saveState();
      showOnboardStep(4, "forward");
    });

    // Q5: Email twice
    $("input-email-1").addEventListener("input", validateEmailLive);
    $("input-email-2").addEventListener("input", validateEmailLive);

    $("form-email").addEventListener("submit", (e) => {
      e.preventDefault();
      const e1 = $("input-email-1").value.trim().toLowerCase();
      const e2 = $("input-email-2").value.trim().toLowerCase();
      validateEmailLive();

      if (!isValidEmailFormat(e1)) {
        $("feedback-email-1").className = "field-feedback error";
        $("feedback-email-1").textContent = "Please enter a valid email address.";
        shakeElement($("step-email"));
        $("input-email-1").focus();
        return;
      }

      if (e1 !== e2) {
        $("input-email-2").classList.add("input-error");
        $("feedback-email-2").className = "field-feedback error";
        $("feedback-email-2").textContent = "Please make sure both email boxes match exactly.";
        shakeElement($("step-email"));
        $("input-email-2").focus();
        return;
      }

      state.profile.email = e1;
      state.profile.completed = true;
      saveState();
      syncStudentProfile();
      showCelebration();
    });

    // Celebration -> Main offers
    $("btn-enter-main").addEventListener("click", async () => {
      await fetchLiveStatus();
      renderOffers();
    });

    // Pay section (required receipt image upload before WhatsApp)
    $("btn-pay-back").addEventListener("click", async () => {
      await fetchLiveStatus();
      renderOffers();
    });

    const uploadInput = $("pay-receipt-input");
    const uploadZone = $("pay-upload-zone");
    if (uploadInput) {
      uploadInput.addEventListener("change", () => {
        const file = uploadInput.files && uploadInput.files[0];
        if (file) handlePayReceiptFile(file);
      });
    }
    if (uploadZone) {
      ["dragenter", "dragover"].forEach((evt) => {
        uploadZone.addEventListener(evt, (e) => {
          e.preventDefault();
          uploadZone.classList.add("drag-over");
        });
      });
      ["dragleave", "drop"].forEach((evt) => {
        uploadZone.addEventListener(evt, (e) => {
          e.preventDefault();
          uploadZone.classList.remove("drag-over");
        });
      });
      uploadZone.addEventListener("drop", (e) => {
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) handlePayReceiptFile(file);
      });
    }

    $("btn-remove-pay-receipt")?.addEventListener("click", () => {
      const offer = CFG.offers.find((o) => o.id === state.selectedOfferId);
      resetPayReceiptUpload();
      if (offer) $("whatsapp-receipt-link").href = buildWhatsAppReceiptUrl(offer, "");
      showToast("Receipt removed. Upload a new one to unlock WhatsApp.");
    });

    $("btn-zoom-pay-receipt")?.addEventListener("click", () => {
      if (state.receiptUpload && state.receiptUpload.dataUrl) {
        openPayLightbox(state.receiptUpload.dataUrl);
      }
    });

    $("pay-lightbox-close")?.addEventListener("click", closePayLightbox);
    $("pay-receipt-lightbox")?.addEventListener("click", (e) => {
      if (e.target === $("pay-receipt-lightbox")) closePayLightbox();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closePayLightbox();
    });

    document.querySelectorAll("[data-copy-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetEl = $(btn.dataset.copyTarget);
        if (!targetEl) return;
        copyText(targetEl.textContent.trim(), btn, btn.dataset.copyLabel);
        if (btn.id === "copy-account-btn") {
          state.hasCopiedAccount = true;
          updatePayChecklist();
        }
      });
    });

    $("whatsapp-receipt-link").addEventListener("click", (e) => {
      if (!state.receiptUpload) {
        e.preventDefault();
        shakeElement($("pay-upload-block"));
        showToast("Please upload your receipt image first!");
        return;
      }
      state.hasOpenedWhatsApp = true;
      updatePayChecklist();
      showToast("Opening WhatsApp — tap Send to complete!");
    });
  }

  // ==================== INIT ====================

  async function init() {
    loadState();
    applyBranding();
    bindEvents();
    await fetchLiveStatus();

    // Always start fresh on Welcome 1 when ?reset=1 is passed
    if (urlParams.get("reset") === "1") {
      localStorage.removeItem(STORAGE_KEY_PROFILE);
      localStorage.removeItem(STORAGE_KEY_RECEIPTS);
      state.profile = {
        name: "",
        gender: "",
        level: "",
        course: "",
        ebookKey: "",
        isOtherCourse: false,
        email: "",
        completed: false,
      };
      state.receipts = [];
    }

    // Direct preview shortcut for testing (?soldout=1 starts on welcome unless completed)
    if (state.profile.completed && state.profile.level === "100") {
      renderOffers();
    } else {
      renderWelcome();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
