/**
 * The Vision Board's structure: 24 areas of a life in six parts, each with
 * the specific things that can be rated, changed or pinned. A menu, not a
 * report card.
 */

export type VisionArea = {
  id: string;
  number: number;
  label: string;
  items: string[];
  /** Smaller groups of pictures within the area. */
  parts?: Array<{ id: string; label: string }>;
};
export type VisionPart = { label: string; areas: VisionArea[] };

export const VISION_PARTS: VisionPart[] = [
  {
    label: "Inner you",
    areas: [
      { id: "mindset", number: 1, label: "Mindset", items: ["Self-talk, self-trust and confidence", "Handling failure, criticism and rejection", "Comparison and jealousy", "Overthinking, perfectionism and fear of being judged", "Patience, and being okay as a beginner"] },
      { id: "emotions", number: 2, label: "Emotions", items: ["Naming what you feel", "Knowing your triggers", "Pausing before you react", "Healthy ways to calm down", "Forgiving yourself and others", "Asking for support, including therapy if you want it"] },
      { id: "character", number: 3, label: "Character", items: ["Honesty, kindness and loyalty", "Keeping promises, including to yourself", "Apologising properly", "Keeping secrets and avoiding gossip", "Generosity without expecting something back", "How you treat people who can do nothing for you"] },
      { id: "identity", number: 4, label: "Identity and values", items: ["Your top 5 values", "Your non-negotiables", "What you want to be known for", "Opinions that are truly yours", "Old versions of you to retire"] },
      { id: "spirit", number: 5, label: "Spirit and purpose", items: ["Faith or spirituality, if it's part of your life", "Gratitude, journaling and silence", "Time in nature", "Your \"why\""] },
    ],
  },
  {
    label: "Outer you",
    areas: [
      { id: "health", number: 6, label: "Physical health", items: ["Sleep and wake times", "Movement you enjoy, strength and flexibility", "Regular, nourishing meals and water", "Medical, dental and eye check-ups", "Rest days and screen breaks"] },
      { id: "beauty", number: 7, label: "Beauty and grooming", parts: [{ id: "face", label: "Face" }, { id: "body", label: "Body" }, { id: "hair", label: "Hair" }, { id: "nails", label: "Nails" }, { id: "lips", label: "Lips and teeth" }, { id: "scent", label: "Scent" }], items: ["Simple morning and night skincare, plus sunscreen", "Hair plan: styles, wash days, protective styles", "Nails, brows, lips and teeth", "Signature scent", "A monthly maintenance day and budget"] },
      { id: "style", number: 8, label: "Style", items: ["3 words for your look", "Best colours and shapes", "Everyday, campus, interview, date and event outfits", "Good basics, shoes, bags and jewellery", "Tailoring, repairs and clearing out"] },
      { id: "presence", number: 9, label: "Presence", items: ["Posture, walk and eye contact", "Speaking pace and tone", "Remembering names", "Punctuality", "Table manners and being a good guest or host"] },
      { id: "communication", number: 10, label: "Communication", items: ["Listening without interrupting", "Saying no without a long essay", "Hard conversations", "Accepting compliments", "Texting and email habits", "Presenting and storytelling"] },
    ],
  },
  {
    label: "Your future",
    areas: [
      { id: "school", number: 11, label: "School", items: ["Grades, attendance and deadlines", "Study system and revision plan", "Final project and defence", "Relationships with lecturers", "Graduation plan: outfit, photos, celebration"] },
      { id: "career", number: 12, label: "Career", items: ["Dream role and dream companies", "CV, LinkedIn, GitHub and portfolio", "Weekly internship applications", "Interview practice", "Mentors, events and hackathons", "A plan for after graduation"] },
      { id: "skills", number: 13, label: "Skills", items: ["Coding fundamentals and one deep speciality", "Writing and design", "Negotiation and leadership", "Languages", "Driving, cooking, swimming, basic first aid"] },
      { id: "money", number: 14, label: "Money", items: ["Knowing where it goes", "Budget, savings and emergency fund", "Gifting, beauty and fun budgets", "Impulse-buy rule: wait 48 hours", "Earning from skills or art", "Learning about investing, tax and insurance"] },
      { id: "knowledge", number: 15, label: "Knowledge and taste", items: ["Reading list, podcasts and documentaries", "Current affairs and history", "Music, film, museums and galleries", "Food and culture"] },
    ],
  },
  {
    label: "Your people",
    areas: [
      { id: "family", number: 16, label: "Family", items: ["Regular calls and quality time", "Boundaries and honest talks", "Learning family stories and recipes", "Traditions you want to start"] },
      { id: "friendships", number: 17, label: "Friendships", items: ["Who is safe, fun or inspiring", "Who only calls when they need something", "Remembering birthdays and big moments", "Making new friends", "Ending friendships kindly"] },
      { id: "love", number: 18, label: "Love", items: ["Standards vs preferences", "Green flags and red flags", "How you handle conflict", "Boundaries and pace", "Trust and consistency", "Keeping your own life, friends and goals", "What you bring, not only what you want"] },
      { id: "community", number: 19, label: "Community", items: ["Volunteering and mentoring", "Leadership roles", "Causes you care about", "Being a good neighbour"] },
    ],
  },
  {
    label: "Daily life",
    areas: [
      { id: "routines", number: 20, label: "Routines and discipline", items: ["Morning, evening and Sunday reset", "Top 3 tasks each day", "Focus blocks with the phone away", "Finishing before starting something new", "A plan for bad days"] },
      { id: "home", number: 21, label: "Home and space", items: ["Bed, bedding and lighting", "Desk set-up", "Scent, plants and art", "Laundry and cleaning rhythm", "\"One in, one out\" rule"] },
      { id: "digital", number: 22, label: "Digital life and safety", items: ["Screen time and who you follow", "What your profiles say about you", "Photo and file backups", "Strong passwords and two-step login", "Sharing your location only with trusted people", "Emergency contacts and documents"] },
    ],
  },
  {
    label: "Joy",
    areas: [
      { id: "creativity", number: 23, label: "Creativity and fun", items: ["Finishing, showing or selling your art", "Hobbies that earn nothing", "Solo dates, concerts and picnics", "Capturing memories", "Birthday plans"] },
      { id: "travel", number: 24, label: "Travel, soft life and legacy", items: ["Places in Kenya and abroad", "Passport and travel fund", "Rest without guilt", "Small luxuries", "What you want to build and who you want to lift"] },
    ],
  },
];

export const VISION_AREAS: VisionArea[] = VISION_PARTS.flatMap(part => part.areas);
const AREA_IDS = new Set(VISION_AREAS.map(area => area.id));

/** Everywhere a picture can go: each area, and "area/part" for its parts. */
export const PLACE_IDS: string[] = VISION_AREAS.flatMap(area => [
  area.id,
  ...(area.parts ?? []).map(part => `${area.id}/${part.id}`),
]);

export function splitPlace(place: string): { area: string; part?: string } {
  const [area, part] = place.split("/");
  return part ? { area, part } : { area };
}

export const VISION_TRICKS: Array<[mistake: string, fix: string]> = [
  ["Only pretty pictures", "Add one action per picture"],
  ["Copying a Pinterest girl", "Ask whether you'd want it in secret"],
  ["Changing all 24 at once", "Pick 3, review every 3 months"],
  ["Goals you can't control (\"get hired\")", "Use actions (\"apply to 2 a week\")"],
  ["Only things to buy", "Balance having, doing and being"],
  ["Making it, then forgetting it", "Phone wallpaper and a monthly check-in"],
];

/**
 * Pictures pinned under the old board (one section per journal page) move to
 * the nearest area, so nothing anyone pinned disappears.
 */
const FROM_OLD_VIEW: Record<string, string> = {
  reflections: "mindset",
  personalGrowth: "mindset",
  wellbeing: "emotions",
  habits: "routines",
  digitalLife: "digital",
  productivity: "routines",
  tasks: "routines",
  time: "routines",
  responsibilities: "routines",
  environment: "home",
  sleep: "health",
  nutrition: "health",
  water: "health",
  workouts: "health",
  portraits: "health",
  cycle: "health",
  courses: "school",
  assignments: "school",
  exams: "school",
  studySessions: "school",
  learning: "skills",
  certifications: "skills",
  career: "career",
  cv: "career",
  internships: "career",
  projects: "career",
  portfolio: "career",
  finances: "money",
  purchases: "money",
  family: "family",
  social: "friendships",
  hobbies: "creativity",
  experiences: "travel",
  achievements: "identity",
  goals: "identity",
  documents: "digital",
  security: "digital",
  privacy: "digital",
};

export function areaForConcept(concept: string): string {
  if (AREA_IDS.has(concept)) return concept;
  return FROM_OLD_VIEW[concept] ?? "identity";
}
