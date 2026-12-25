// Additions to the Wellbeing page: a note prompt that follows the chosen mood,
// and the last seven check-ins shown next to that night's sleep.
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import type { MoodEntry } from "../../lib/moodTracker";

const PROMPTS: Record<string, string> = {
  Low: "What is one small thing that would help right now?",
  Tender: "What do you need a little more of today?",
  Steady: "What is keeping today on an even keel?",
  Bright: "What lifted today?",
  Joyful: "What do you want to remember about today?",
};

export function moodPrompt(mood: string) {
  return PROMPTS[mood] ?? "What would make today feel a little kinder?";
}

export function MoodSleepWeek({ entries }: { entries: MoodEntry[] }) {
  const journal = useRecordStore();
  const sleepByWake = new Map<string, number>();
  for (const record of journal.inScope("sleep")) {
    const wake =
      typeof record.body.wakeDate === "string"
        ? record.body.wakeDate
        : sleepDateInputValue(new Date(record.period.end ?? record.period.start));
    const hours = Number(record.body.hours) || 0;
    if (hours && !sleepByWake.has(wake)) sleepByWake.set(wake, hours);
  }
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = sleepDateInputValue(d);
    return {
      key,
      label: d.toLocaleDateString([], { weekday: "short" }),
      mood: entries.find(e => e.date === key),
      sleep: sleepByWake.get(key),
    };
  });
  if (!days.some(d => d.mood || d.sleep)) return null;

  return (
    <section className="px-card" aria-label="Check-ins and sleep this week">
      <h3 className="px-title">This week: check-ins next to sleep</h3>
      <ul className="px-list">
        {days.map(d => (
          <li key={d.key} className="px-row">
            <span>{d.label}</span>
            <span>{d.mood ? `${d.mood.mood} · energy ${d.mood.energy}/5` : "No check-in"}</span>
            <span>{d.sleep ? `${d.sleep.toFixed(1)} h sleep` : "No sleep logged"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
