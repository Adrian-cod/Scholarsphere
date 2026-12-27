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
    uploadedFile: null, // { name, sizeLabel, dataUrl }
    lastSubmittedReceipt: null,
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

  function getTutorialSpotsTaken() {
    if (previewSoldOut) return CFG.tutorialLimit;
    // In Step 3, this reads live from shared online storage.
    const localTutorialCount = state.receipts.filter(
      (r) => r.offerId === "tutorial"
    ).length;
    return Math.min(CFG.tutorialLimit, CFG.tutorialSpotsTaken + localTutorialCount);
  }

  function isTutorialSoldOut() {
    return getTutorialSpotsTaken() >= CFG.tutorialLimit;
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
    "view-celebration",
    "view-offers",
    "view-pay",
    "view-confirmation",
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateHeader() {
    const meta = $("header-student-meta");
    const onMainScreens =
      !$("view-offers").classList.contains("hidden") ||
      !$("view-pay").classList.contains("hidden") ||
      !$("view-confirmation").classList.contains("hidden");
    const showMeta =
      state.profile.completed &&
      state.profile.level === "100" &&
      onMainScreens;

    if (showMeta) {
      meta.classList.remove("hidden");
      $("chip-student-name").textContent = firstName();
      $("chip-student-course").textContent = state.profile.course
        ? `· ${state.profile.course}`
        : "· 100 Level";
    } else {
      meta.classList.add("hidden");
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

    i1.classList.remove("input-error", "input-ok");
    i2.classList.remove("input-error", "input-ok");
    f1.className = "field-feedback";
    f2.className = "field-feedback";
    f1.textContent = "";
    f2.textContent = "";

    if (e1) {
      if (!isValidEmailFormat(e1)) {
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
      } else if (isValidEmailFormat(e1)) {
        i2.classList.add("input-ok");
        f2.classList.add("ok");
        f2.textContent = "Both emails match!";
      }
    }
  }

  // ==================== CELEBRATION CONFETTI ====================

  function launchConfetti() {
    const canvas = $("confetti-canvas");
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ["#154c3a", "#c98a2c", "#2d7d61", "#d98b6c", "#8eb8a3"];
    const pieces = Array.from({ length: 70 }, () => ({
      x: window.innerWidth * 0.5 + (Math.random() - 0.5) * 180,
      y: window.innerHeight * 0.34,
      vx: (Math.random() - 0.5) * 9,
      vy: -Math.random() * 9 - 3,
      w: Math.random() * 9 + 5,
      h: Math.random() * 5 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.25,
      alpha: 1,
    }));

    let frame = 0;
    function draw() {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      frame += 1;
      let alive = 0;
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.24;
        p.vx *= 0.985;
        p.rot += p.vRot;
        if (frame > 55) p.alpha -= 0.022;
        if (p.alpha > 0 && p.y < window.innerHeight + 30) {
          alive += 1;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      });

      if (alive > 0 && frame < 140) {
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

  // ==================== MAIN OFFERS PAGE (100-LEVEL ONLY) ====================

  function renderOffers() {
    // Hard safety guard: only 100-level students reach offers
    if (state.profile.level !== "100") {
      showOnboardStep(2, "back");
      return;
    }

    $("offers-greeting").textContent = `Hi ${firstName()}, pick what helps you most`;
    const matchingEbookTitle =
      CFG.ebooks[state.profile.ebookKey]?.shortTitle || "your course";
    $("offers-subtitle").textContent =
      `Clear notes and close teaching for ${state.profile.course || "100-level science"}. Tutorials include the ${matchingEbookTitle} e-book free.`;

    const spotsTaken = getTutorialSpotsTaken();
    const spotsLeft = Math.max(0, CFG.tutorialLimit - spotsTaken);
    const soldOut = spotsLeft === 0;
    const fillPct = Math.min(100, (spotsTaken / CFG.tutorialLimit) * 100);

    const grid = $("offers-grid");
    grid.innerHTML = CFG.offers
      .map((offer) => {
        const isTutorial = offer.type === "tutorial";
        const cardSoldOut = isTutorial && soldOut;
        const featured = isTutorial && !soldOut;

        const badgeText = cardSoldOut ? "Sold Out" : offer.badge;
        const listItems = offer.includes
          .map((item) => {
            const text =
              isTutorial && item.includes("Matching course e-book")
                ? `${matchingEbookTitle} e-book included free`
                : item;
            return `
              <li>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
                <span>${escapeHtml(text)}</span>
              </li>
            `;
          })
          .join("");

        const spotsHtml = isTutorial
          ? `
            <div class="spots-meter ${cardSoldOut ? "full" : ""}">
              <div class="spots-meter-row">
                <span>${spotsTaken} of ${CFG.tutorialLimit} spots taken</span>
                <span>${cardSoldOut ? "Full" : `${spotsLeft} left`}</span>
              </div>
              <div class="spots-track">
                <div class="spots-fill" style="width: ${fillPct}%;"></div>
              </div>
            </div>
          `
          : "";

        const btnLabel = cardSoldOut
          ? "Sold Out"
          : isTutorial
          ? "Reserve Tutorial Spot"
          : `Choose — ${formatNaira(offer.price)}`;

        return `
          <article class="offer-card ${featured ? "is-featured" : ""} ${cardSoldOut ? "is-sold-out" : ""}">
            <div class="offer-top-row">
              <span class="offer-label">${escapeHtml(badgeText)}</span>
            </div>
            <h2 class="offer-title">${escapeHtml(offer.title)}</h2>
            <div class="offer-price">${formatNaira(offer.price)}</div>
            <p class="offer-desc">${escapeHtml(offer.description)}</p>
            ${spotsHtml}
            <ul class="offer-list">${listItems}</ul>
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
        if (id === "tutorial" && isTutorialSoldOut()) return;
        openPaySection(id);
      });
    });

    renderMyReceipts();
    showView("view-offers", "forward");
  }

  function renderMyReceipts() {
    const section = $("my-receipts-section");
    const list = $("my-receipts-list");
    if (!state.receipts.length) {
      section.classList.add("hidden");
      return;
    }

    section.classList.remove("hidden");
    list.innerHTML = state.receipts
      .slice()
      .reverse()
      .map(
        (r) => `
          <div class="receipt-item">
            <div class="receipt-item-main">
              <strong>${escapeHtml(r.paidFor)}</strong>
              <span>${escapeHtml(r.ref)} · ${formatNaira(r.amount)} · ${escapeHtml(r.submittedAtLabel)}</span>
            </div>
            <span class="status-tag">Pending verification</span>
          </div>
        `
      )
      .join("");
  }

  // ==================== PAYMENT & RECEIPT SECTION ====================

  function openPaySection(offerId) {
    const offer = CFG.offers.find((o) => o.id === offerId);
    if (!offer) return;
    if (offer.id === "tutorial" && isTutorialSoldOut()) return;

    state.selectedOfferId = offerId;
    const matchingEbookTitle =
      CFG.ebooks[state.profile.ebookKey]?.shortTitle || "Course";

    $("pay-item-name").textContent = offer.title;
    $("pay-item-price").textContent = formatNaira(offer.price);
    $("pay-item-extra").textContent =
      offer.type === "tutorial"
        ? `Includes ${matchingEbookTitle} e-book free · View-only via Google Drive`
        : `View-only access sent to ${state.profile.email}`;

    // Bank transfer details (NO Paystack)
    $("pay-bank-name").textContent = CFG.payment.bankName;
    $("pay-account-number").textContent = CFG.payment.accountNumber;
    $("pay-account-name").textContent = CFG.payment.accountName;
    $("pay-receipt-number").textContent = CFG.payment.receiptNumber;

    const waMsg = encodeURIComponent(
      `Hello, I just made a transfer of ${formatNaira(offer.price)} for ${offer.title}. Name: ${state.profile.name}. Gmail: ${state.profile.email}.`
    );
    $("whatsapp-receipt-link").href = `https://wa.me/${CFG.payment.whatsappNumber}?text=${waMsg}`;

    // Pre-fill "What did you pay for?"
    $("input-paid-for").value =
      offer.type === "tutorial"
        ? `${offer.title} (${matchingEbookTitle} e-book included)`
        : offer.title;

    // Reset receipt upload inputs
    clearReceiptFile();
    $("input-receipt-text").value = "";
    $("receipt-error-box").classList.add("hidden");

    showView("view-pay", "forward");
  }

  function clearReceiptFile() {
    state.uploadedFile = null;
    $("input-receipt-file").value = "";
    $("upload-preview").classList.add("hidden");
    $("upload-zone").classList.remove("hidden");
  }

  function handleFileSelected(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showReceiptError("Please upload an image file (JPG, PNG, or WebP) for your receipt screenshot.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showReceiptError("That image is a bit large (over 5 MB). Please choose a smaller screenshot or paste the receipt text.");
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const sizeKb = Math.max(1, Math.round(file.size / 1024));
      const sizeLabel =
        sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;
      state.uploadedFile = {
        name: file.name,
        sizeLabel,
        dataUrl: ev.target.result,
      };
      $("upload-preview-img").src = ev.target.result;
      $("upload-preview-name").textContent = file.name;
      $("upload-preview-size").textContent = `${sizeLabel} · Ready to submit`;
      $("upload-zone").classList.add("hidden");
      $("upload-preview").classList.remove("hidden");
      $("receipt-error-box").classList.add("hidden");
    };
    reader.readAsDataURL(file);
  }

  function showReceiptError(msg) {
    $("receipt-error-text").textContent = msg;
    $("receipt-error-box").classList.remove("hidden");
  }

  function copyText(text, btn) {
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
      const original = btn.dataset.originalLabel || btn.textContent;
      btn.dataset.originalLabel = original;
      btn.textContent = "Copied!";
      btn.classList.add("copied");
      setTimeout(() => {
        btn.textContent = original;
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

  function submitReceipt(e) {
    e.preventDefault();
    const offer = CFG.offers.find((o) => o.id === state.selectedOfferId);
    if (!offer) return;

    if (offer.id === "tutorial" && isTutorialSoldOut()) {
      showReceiptError("Sorry, all 5 tutorial spots have just been taken.");
      return;
    }

    const paidFor = $("input-paid-for").value.trim();
    const receiptText = $("input-receipt-text").value.trim();

    if (!paidFor) {
      showReceiptError("Please write what you paid for.");
      $("input-paid-for").focus();
      return;
    }

    if (!state.uploadedFile && !receiptText) {
      showReceiptError("Please upload a receipt screenshot or paste your receipt text/reference before submitting.");
      return;
    }

    const now = new Date();
    const refCode = `SS-${String(Math.floor(100000 + Math.random() * 900000))}`;
    const receiptRecord = {
      ref: refCode,
      offerId: offer.id,
      amount: offer.price,
      paidFor,
      receiptText,
      screenshotName: state.uploadedFile ? state.uploadedFile.name : "",
      studentName: state.profile.name,
      gender: state.profile.gender,
      level: state.profile.level,
      course: state.profile.course,
      email: state.profile.email,
      status: "pending",
      submittedAt: now.toISOString(),
      submittedAtLabel: now.toLocaleString("en-NG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      }),
    };

    // NOTE for Step 3: Here we will send `receiptRecord` (and the screenshot)
    // to the shared online storage, which will notify the separate private app.
    state.receipts.push(receiptRecord);
    state.lastSubmittedReceipt = receiptRecord;
    saveState();

    // Render confirmation screen (NO personal name anywhere)
    $("confirm-details").innerHTML = `
      <div class="confirm-row"><span>Reference</span><strong>${escapeHtml(receiptRecord.ref)}</strong></div>
      <div class="confirm-row"><span>Paid for</span><strong>${escapeHtml(receiptRecord.paidFor)}</strong></div>
      <div class="confirm-row"><span>Amount</span><strong>${formatNaira(receiptRecord.amount)}</strong></div>
      <div class="confirm-row"><span>Access Gmail</span><strong>${escapeHtml(receiptRecord.email)}</strong></div>
      <div class="confirm-row"><span>Receipt attached</span><strong>${escapeHtml(
        receiptRecord.screenshotName || "Pasted receipt text"
      )}</strong></div>
    `;

    showView("view-confirmation", "forward");
  }

  // ==================== EVENT BINDINGS ====================

  function bindEvents() {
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

    // Edit details button
    $("edit-profile-btn").addEventListener("click", () => {
      showOnboardStep(0, "back");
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

    // Q1: Name
    $("form-name").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = $("input-name").value.trim();
      const fb = $("feedback-name");
      if (val.length < 2) {
        $("input-name").classList.add("input-error");
        fb.className = "field-feedback error";
        fb.textContent = "Please enter your name so we can personalize this for you.";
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
    });

    // Q2: Gender tap cards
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
        return;
      }
      showOnboardStep(2, "forward");
    });

    // Q3: Level (100 Level only)
    document.querySelectorAll("[data-level]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.profile.level = "100";
        $("feedback-level").textContent = "";
        syncLevelCards();
        saveState();
        setTimeout(() => showOnboardStep(3, "forward"), 220);
      });
    });

    $("btn-level-next").addEventListener("click", () => {
      if (state.profile.level !== "100") {
        state.profile.level = "100";
        syncLevelCards();
        saveState();
      }
      showOnboardStep(3, "forward");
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
        fb.textContent = "Please tap Physics + Maths or Biology + Chemistry to continue.";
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
        $("input-email-1").focus();
        return;
      }

      if (e1 !== e2) {
        $("input-email-2").classList.add("input-error");
        $("feedback-email-2").className = "field-feedback error";
        $("feedback-email-2").textContent = "Please make sure both email boxes match exactly.";
        $("input-email-2").focus();
        return;
      }

      state.profile.email = e1;
      state.profile.completed = true;
      saveState();
      showCelebration();
    });

    // Celebration -> Main offers
    $("btn-enter-main").addEventListener("click", renderOffers);

    // Pay section
    $("btn-pay-back").addEventListener("click", renderOffers);

    document.querySelectorAll("[data-copy-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetEl = $(btn.dataset.copyTarget);
        if (targetEl) copyText(targetEl.textContent.trim(), btn);
      });
    });

    // File upload
    const fileInput = $("input-receipt-file");
    const uploadZone = $("upload-zone");

    fileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleFileSelected(file);
    });

    ["dragenter", "dragover"].forEach((evName) => {
      uploadZone.addEventListener(evName, (e) => {
        e.preventDefault();
        uploadZone.classList.add("drag-over");
      });
    });

    ["dragleave", "drop"].forEach((evName) => {
      uploadZone.addEventListener(evName, (e) => {
        e.preventDefault();
        uploadZone.classList.remove("drag-over");
      });
    });

    uploadZone.addEventListener("drop", (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFileSelected(file);
    });

    $("btn-remove-file").addEventListener("click", clearReceiptFile);

    // Submit receipt
    $("form-receipt").addEventListener("submit", submitReceipt);

    // Confirmation -> Back to offers
    $("btn-confirm-offers").addEventListener("click", renderOffers);
  }

  // ==================== INIT ====================

  function init() {
    loadState();
    applyBranding();
    bindEvents();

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
