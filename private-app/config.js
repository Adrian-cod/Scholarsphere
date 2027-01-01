/**
 * Private Manager App Configuration
 * Uses the public Supabase URL & publishable key — all private tables are
 * locked behind Supabase Row-Level Security so only your authenticated
 * manager login can read or edit anything.
 */
window.MANAGER_CONFIG = {
  supabaseUrl: "https://edodwjjsiehzyinkddwh.supabase.co",
  supabaseKey: "sb_publishable_w2HEee2TDQ8AqPmpzSSBGg_JGKWmIun",

  offerCatalog: [
    {
      id: "physics-maths",
      title: "Physics + Maths E-book",
      price: 3000,
      type: "ebook",
      tutorialSlots: 0,
    },
    {
      id: "bio-chem",
      title: "Biology + Chemistry E-book",
      price: 3000,
      type: "ebook",
      tutorialSlots: 0,
    },
    {
      id: "both-ebooks",
      title: "Both E-books (All 4 Subjects)",
      price: 6000,
      type: "bundle",
      tutorialSlots: 0,
    },
    {
      id: "tutorial-pm",
      title: "Physics + Maths Tutorial",
      price: 10000,
      type: "tutorial",
      tutorialSlots: 1,
    },
    {
      id: "tutorial-bc",
      title: "Biology + Chemistry Tutorial",
      price: 10000,
      type: "tutorial",
      tutorialSlots: 1,
    },
    {
      id: "tutorial-both",
      title: "Both Tutorials (All 4 Subjects)",
      price: 20000,
      type: "tutorial",
      tutorialSlots: 1,
    },
  ],
};
