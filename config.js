/**
 * Central configuration file — ALL temporary placeholders live here.
 * When you're ready in Step 4, swap in your real brand name, bank details,
 * receipt number, and Wellspring University 100-level courses right here.
 */
window.SITE_CONFIG = {
  // Temporary brand name (change whenever you decide on the final name)
  brandName: "ScholarSphere",
  universityName: "Wellspring University",

  // Mark placeholder data subtly so you remember to swap it later
  isPlaceholderMode: true,

  // Tutorial capacity (strictly first 5 students)
  tutorialLimit: 5,
  // Sample placeholder count so you can see the live counter before Step 3.
  // Tip: add ?soldout=1 to the page URL to preview the Sold Out state.
  tutorialSpotsTaken: 2,

  // Bank transfer details shown in the Pay section (NO Paystack)
  payment: {
    bankName: "Example Bank Nigeria (Placeholder)",
    accountNumber: "0123456789",
    accountName: "SCHOLARSPHERE STUDY HUB (Placeholder)",
    receiptNumber: "+234 800 000 0000",
    whatsappNumber: "2348000000000",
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

  // Main offers shown ONLY to 100-level students
  offers: [
    {
      id: "physics-maths",
      type: "ebook",
      title: "Physics + Maths E-book",
      description: "Clear notes, worked examples, and what to actually read — made for busy 100-level classes.",
      price: 3000,
      badge: "E-book · No limit",
      includes: [
        "Organized topic-by-topic notes",
        "Key formulas and solved examples",
        "Shared view-only on Google Drive",
      ],
    },
    {
      id: "bio-chem",
      type: "ebook",
      title: "Biology + Chemistry E-book",
      description: "Straightforward explanations and structured revision notes so you never feel lost after lectures.",
      price: 3000,
      badge: "E-book · No limit",
      includes: [
        "Clear Biology & Chemistry summaries",
        "Focused exam-ready reading guide",
        "Shared view-only on Google Drive",
      ],
    },
    {
      id: "both-ebooks",
      type: "bundle",
      title: "Both E-books Bundle",
      description: "Get both Physics + Maths and Biology + Chemistry together for full 100-level coverage.",
      price: 6000,
      badge: "Both e-books",
      includes: [
        "Physics + Maths E-book",
        "Biology + Chemistry E-book",
        "Both shared view-only on Google Drive",
      ],
    },
    {
      id: "tutorial",
      type: "tutorial",
      title: "Small-Group Tutorial",
      description: "Close, interactive teaching where you can actually ask questions — includes the e-book matching your course free.",
      price: 10000,
      badge: "First 5 students only",
      includes: [
        "Small-group live sessions (max 5 students)",
        "Direct help with tough lecture topics",
        "Matching course e-book included free",
      ],
    },
  ],

  // The only two subject/course options offered
  courses: [
    { name: "Physics + Maths", ebookKey: "physics-maths" },
    { name: "Biology + Chemistry", ebookKey: "bio-chem" },
  ],
};
