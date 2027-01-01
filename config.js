/**
 * Central configuration file — ALL temporary placeholders live here.
 * When you're ready in Step 4, swap in your real brand name, bank details,
 * receipt number, and Wellspring University 100-level courses right here.
 */
window.SITE_CONFIG = {
  // Temporary brand name (change whenever you decide on the final name)
  brandName: "ScholarSphere",
  universityName: "Wellspring University",

  // Footer shows clean brand + university name now that real payment details are set
  isPlaceholderMode: false,

  // Tutorial capacity (strictly first 5 students)
  tutorialLimit: 5,
  // Sample count so you can see the live counter before Step 3 connects your private app.
  // Tip: add ?soldout=1 to the page URL to preview the Sold Out state.
  tutorialSpotsTaken: 2,

  // Real bank transfer & WhatsApp receipt details (NO Paystack)
  payment: {
    bankName: "Moniepoint",
    accountNumber: "5270706042",
    accountName: "Eziashi Uchechukwu Adrian",
    receiptNumber: "09072312729",
    whatsappNumber: "2349072312729",
  },

  // Public Supabase connection (protected by Row-Level Security on the database)
  supabase: {
    url: "https://edodwjjsiehzyinkddwh.supabase.co",
    publishableKey: "sb_publishable_w2HEee2TDQ8AqPmpzSSBGg_JGKWmIun",
  },

  // E-book definitions
  ebooks: {
    "physics-maths": {
      id: "physics-maths",
      shortTitle: "Physics + Maths",
      title: "Physics + Maths E-book",
      subtitle: "Clear step-by-step lecture notes, worked examples, and key formulas for 100-level science.",
      price: 3000,
    },
    "bio-chem": {
      id: "bio-chem",
      shortTitle: "Biology + Chemistry",
      title: "Biology + Chemistry E-book",
      subtitle: "Easy-to-read summaries, diagrams, and exam-focused guides for 100-level science.",
      price: 3000,
    },
  },

  // Main offers shown ONLY to 100-level students (filtered by what they pick in Q4)
  offers: [
    {
      id: "physics-maths",
      type: "ebook",
      tracks: ["physics-maths", "both"],
      title: "Physics + Maths E-book",
      description: "Clear notes, worked examples, and what to actually read — made for busy 100-level classes.",
      price: 3000,
      badge: "E-book · No limit",
      includes: [
        "Organized topic-by-topic notes",
        "Key formulas and solved examples",
        "Shared view-only on Google Drive",
      ],
      peekTopics: [
        "Core mechanics, motion & vectors simplified (placeholder)",
        "Algebra, calculus & trig step-by-step drills (placeholder)",
        "Exam-style worked examples with common mistakes flagged",
      ],
    },
    {
      id: "bio-chem",
      type: "ebook",
      tracks: ["bio-chem", "both"],
      title: "Biology + Chemistry E-book",
      description: "Straightforward explanations and structured revision notes so you never feel lost after lectures.",
      price: 3000,
      badge: "E-book · No limit",
      includes: [
        "Clear Biology & Chemistry summaries",
        "Focused exam-ready reading guide",
        "Shared view-only on Google Drive",
      ],
      peekTopics: [
        "Cell biology, genetics & key definitions (placeholder)",
        "Atomic structure, bonding & stoichiometry (placeholder)",
        "Quick-recall summary sheets before tests & exams",
      ],
    },
    {
      id: "both-ebooks",
      type: "bundle",
      tracks: ["both"],
      title: "Both E-books (All 4 Subjects)",
      description: "Get Physics, Maths, Biology, and Chemistry together in one pack for full 100-level coverage.",
      price: 6000,
      badge: "All 4 subjects",
      includes: [
        "Physics + Maths E-book",
        "Biology + Chemistry E-book",
        "Both shared view-only on Google Drive",
      ],
      peekTopics: [
        "Everything inside the Physics + Maths e-book",
        "Everything inside the Biology + Chemistry e-book",
        "Complete 100-level science reading pack in one order",
      ],
    },
    {
      id: "tutorial-pm",
      type: "tutorial",
      tracks: ["physics-maths"],
      title: "Small-Group Tutorial",
      description: "Close, interactive Physics + Maths teaching where you can ask questions — includes the Physics + Maths e-book free.",
      price: 10000,
      badge: "First 5 students only",
      includes: [
        "Small-group live sessions (max 5 students)",
        "Direct help with tough Physics & Maths topics",
        "Physics + Maths e-book included free",
      ],
      peekTopics: [
        "Only 5 students so everyone gets direct attention",
        "Live walkthroughs of tricky class problems & past questions",
        "Includes your Physics + Maths e-book free",
      ],
    },
    {
      id: "tutorial-bc",
      type: "tutorial",
      tracks: ["bio-chem"],
      title: "Small-Group Tutorial",
      description: "Close, interactive Biology + Chemistry teaching where you can ask questions — includes the Biology + Chemistry e-book free.",
      price: 10000,
      badge: "First 5 students only",
      includes: [
        "Small-group live sessions (max 5 students)",
        "Direct help with tough Biology & Chemistry topics",
        "Biology + Chemistry e-book included free",
      ],
      peekTopics: [
        "Only 5 students so everyone gets direct attention",
        "Live walkthroughs of tricky class problems & past questions",
        "Includes your Biology + Chemistry e-book free",
      ],
    },
    {
      id: "tutorial-both",
      type: "tutorial",
      tracks: ["both"],
      title: "Both Tutorials (All 4 Subjects)",
      description: "Join both small-group tutorials (Physics + Maths and Biology + Chemistry) — includes both e-books free.",
      price: 20000,
      badge: "First 5 students only",
      includes: [
        "Physics + Maths & Biology + Chemistry tutorials (max 5 students)",
        "Direct help across all 4 subjects",
        "Both e-books included free",
      ],
      peekTopics: [
        "Full small-group attention across Physics, Maths, Biology & Chemistry",
        "Live walkthroughs of tricky class problems & past questions",
        "Both e-books shared view-only on Google Drive for free",
      ],
    },
  ],

  // Subject choices on Q4
  courses: [
    { name: "Physics + Maths", ebookKey: "physics-maths" },
    { name: "Biology + Chemistry", ebookKey: "bio-chem" },
    { name: "Both", ebookKey: "both" },
  ],
};
