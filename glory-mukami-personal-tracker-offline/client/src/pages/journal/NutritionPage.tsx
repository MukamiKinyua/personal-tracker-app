// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { suggestMeals } from "@/lib/core/mealMemory";
import { fromMeal, fromMealMessage } from "@/lib/core/grocery";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { pixelsCellKey } from "../../lib/pixelsTracker";
import { type InsightActivity, JournalActions, PixelsGrid, PixelsTrackerContext, useSeeMore } from "./shared";
import { useExtraScope } from "../../hooks/useExtraScope";
import "../../page-additions.css";

type FavouriteMeal = { name: string; meal: string; ingredients: string[] };
const PLAN_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PLAN_SLOTS = ["Breakfast", "Lunch", "Dinner"];


export function NutritionPage({
  onContents,
  onCover,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (activity: Omit<InsightActivity, "id" | "createdAt">) => void;
}) {
  const pixelStore = useContext(PixelsTrackerContext);
  type MealEntry = {
    id: string;
    meal: string;
    note: string;
    time: string;
    tags: string[];
  };
  type GroceryItem = {
    id: string;
    title: string;
    quantity: string;
    category: string;
    done: boolean;
  };
  const [meal, setMeal] = useState("Lunch");
  const [note, setNote] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  /**
   * Meals and the grocery list are records, so they carry undo and reach the
   * other devices — a shopping list is the clearest case for that: written on
   * the laptop, needed in the shop.
   */
  const journal = useRecordStore();

  const meals: MealEntry[] = journal
    .inScope("meal")
    .slice()
    .sort((a, b) => b.period.start.localeCompare(a.period.start))
    .map(record => ({
      id: record.id,
      meal: String(record.body.meal ?? ""),
      note: String(record.body.note ?? ""),
      time: new Date(record.period.start).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      tags: Array.isArray(record.body.tags)
        ? (record.body.tags as string[])
        : [],
    }));

  const groceries: GroceryItem[] = journal.inScope("grocery").map(record => ({
    id: record.id,
    title: String(record.body.title ?? ""),
    quantity: String(record.body.quantity ?? ""),
    category: String(record.body.category ?? "Other"),
    done: Boolean(record.body.done),
  }));
  // Long lists open with a few items and a "See more" button.
  const mealList = useSeeMore(meals);
  const openGroceries = groceries.filter(item => !item.done);
  const basketGroceries = groceries.filter(item => item.done);
  const openGroceryList = useSeeMore(openGroceries);
  const basketGroceryList = useSeeMore(basketGroceries);

  /**
   * Meals worth offering as one tap.
   *
   * Only what has actually been eaten more than once, and only within the same
   * slot — breakfast must not offer last night's dinner.
   */
  const suggestions = suggestMeals({
    meals: journal.inScope("meal").map(record => ({
      id: record.id,
      mealType: String(record.body.meal ?? ""),
      description: String(record.body.note ?? ""),
      at: record.period.start,
    })),
    mealType: meal,
    limit: 3,
  });
  const [intention, setIntention] = useState("");
  const [reflection, setReflection] = useState("");
  const [groceryTitle, setGroceryTitle] = useState("");
  const [groceryQuantity, setGroceryQuantity] = useState("");
  const [groceryCategory, setGroceryCategory] = useState("Produce");
  const tagsAvailable = [
    "Fruit / veg",
    "Protein",
    "Wholegrain",
    "Comfort",
    "Something new",
  ];
  const recent = Array.from(new Set(meals.map(entry => entry.note))).slice(
    0,
    4
  );
  // Same "today" the rest of the store uses — the user's timezone preference,
  // not the machine clock.
  const todayCount = journal.onDay("meal", journal.today).length;
  function addMeal(text = note) {
    const trimmed = text.trim();
    if (!trimmed) return;
    journal.add({
      scope: "meal",
      body: { meal, note: trimmed, tags },
      undoLabel: `Logged ${meal.toLowerCase()}`,
    });
    onRecord({ module: "Nutrition", amount: 1, label: `${meal} meal note` });
    setNote("");
    setTags([]);
    const monthIndex = new Date().getMonth();
    const day = new Date().getDate();
    // Only the generic "Meal noted" mark is automatic; never paint over a
    // key the user chose by hand for today.
    const existing = pixelStore?.records.nutrition?.[pixelsCellKey(monthIndex, day)];
    if (!existing) pixelStore?.set("nutrition", monthIndex, day, "#ec4899");
  }
  /**
   * Sends one thing from a meal to the shopping list.
   *
   * Anything already waiting to be bought is skipped rather than added twice —
   * two "milk" lines is a worse list than one — and the result is confirmed,
   * so a tap that deliberately did nothing does not look like a tap that
   * failed.
   */
  function sendToGrocery(name: string) {
    const result = fromMeal({
      items: groceries.map(item => ({
        id: item.id,
        name: item.title,
        category: "other" as const,
        pickedUp: item.done,
        addedAt: "",
      })),
      mealId: "meal",
      ingredients: [name],
    });

    for (const item of result.items.slice(groceries.length)) {
      journal.add({
        scope: "grocery",
        body: {
          title: item.name,
          quantity: "",
          category: "Pantry",
          done: false,
        },
        undoLabel: `Added ${item.name}`,
      });
    }

    if (result.added === 0) toast(fromMealMessage(result));
  }

  // Added: favourite meals, meal → groceries, and a weekly plan.
  const [extras, setExtras] = useExtraScope<{ favourites: FavouriteMeal[]; plan: Record<string, string> }>("nutrition-extras", { favourites: [], plan: {} });
  const [favName, setFavName] = useState("");
  const [favMeal, setFavMeal] = useState("Lunch");
  const [favIngredients, setFavIngredients] = useState("");
  function logFavourite(favourite: FavouriteMeal) {
    journal.add({ scope: "meal", body: { meal: favourite.meal, note: favourite.name, tags: [] }, undoLabel: `Logged ${favourite.meal.toLowerCase()}` });
    onRecord({ module: "Nutrition", amount: 1, label: `${favourite.meal} meal note` });
    const monthIndex = new Date().getMonth();
    const day = new Date().getDate();
    if (!pixelStore?.records.nutrition?.[pixelsCellKey(monthIndex, day)]) pixelStore?.set("nutrition", monthIndex, day, "#ec4899");
  }
  function ingredientsToGroceries(ingredients: string[]) {
    const open = new Set(groceries.filter(item => !item.done).map(item => item.title.trim().toLowerCase()));
    let added = 0;
    for (const name of ingredients) {
      const key = name.trim().toLowerCase();
      if (!key || open.has(key)) continue;
      open.add(key);
      journal.add({ scope: "grocery", body: { title: name.trim(), quantity: "", category: "Pantry", done: false }, undoLabel: `Added ${name.trim()}` });
      added++;
    }
    toast(added ? `Added ${added} item${added === 1 ? "" : "s"} to the grocery list` : "Everything is already on the list");
  }

  function addGrocery(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!groceryTitle.trim()) return;
    journal.add({
      scope: "grocery",
      body: {
        title: groceryTitle.trim(),
        quantity: groceryQuantity.trim(),
        category: groceryCategory,
        done: false,
      },
      undoLabel: `Added ${groceryTitle.trim()}`,
    });
    setGroceryTitle("");
    setGroceryQuantity("");
  }
  function renderGrocery(item: GroceryItem) {
    return (
      <article key={item.id} className={cn(item.done && "is-done")}>
        <button
          type="button"
          className="grocery-tick"
          onClick={() =>
            journal.edit(
              item.id,
              { ...item, done: !item.done },
              item.done ? "Back on the list" : "Picked up"
            )
          }
          aria-label={`Mark ${item.title} ${item.done ? "not picked up" : "picked up"}`}
          aria-pressed={item.done}
        >
          {item.done ? "✓" : ""}
        </button>
        <p>
          <b>{item.title}</b>
          <small>
            {item.quantity || "No quantity"} · {item.category}
          </small>
        </p>
        <button
          type="button"
          className="grocery-remove"
          onClick={() => journal.remove(item.id, `Removed ${item.title}`)}
          aria-label={`Remove ${item.title}`}
        >
          Remove
        </button>
      </article>
    );
  }

  return (
    <section
      className="journal-spread nutrition-spread glass-scope"
      aria-labelledby="nutrition-title"
    >
      <div className="spread-page nutrition-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <div className="editorial-contrast-panel">
          <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">body · nutrition</p>
          <h2 id="nutrition-title">
            Nourish the
            <br />
            <em>whole rhythm.</em>
          </h2>
          <p className="page-intro">
            A flexible place to notice meals, make room for variety, and prepare
            what will make the next week easier—without rules, scores, or
            restriction.
          </p>
          <div className="nutrition-note">
            <Sparkles size={15} />
            <span>Food is care, connection, energy, and enjoyment.</span>
          </div>
        </div>
      </div>
      <div className="spread-page nutrition-page nutrition-workflow">
        <section className="nutrition-compass">
          <div>
            <span>This week’s gentle intention</span>
            <input
              value={intention}
              onChange={event => setIntention(event.target.value)}
              aria-label="Nutrition focus"
              placeholder="e.g. Make lunches easier"
            />
          </div>
          <div>
            <span>Food-life reflection</span>
            <input
              value={reflection}
              onChange={event => setReflection(event.target.value)}
              aria-label="What made eating easier lately"
              placeholder="What made eating easier lately?"
            />
          </div>
        </section>
        <section className="nutrition-section meal-composer">
          <div className="nutrition-section-heading">
            <span>Log a meal</span>
            <b>Today</b>
          </div>
          <div className="meal-picker">
            {["Breakfast", "Lunch", "Dinner", "Snack"].map(item => (
              <button
                type="button"
                className={cn(meal === item && "active")}
                onClick={() => setMeal(item)}
                key={item}
              >
                {item}
              </button>
            ))}
          </div>
          {suggestions.length > 0 ? (
            <div className="meal-suggestions">
              {/* Only meals actually eaten more than once in this slot, so a
                  single unusual dinner never becomes a suggestion. */}
              <span>Again?</span>
              {suggestions.map(suggestion => (
                <button
                  key={suggestion.description}
                  type="button"
                  onClick={() => addMeal(suggestion.description)}
                >
                  {suggestion.description}
                  <small>{suggestion.count}×</small>
                </button>
              ))}
            </div>
          ) : null}
          <label>
            What nourished you?
            <input
              value={note}
              onChange={event => setNote(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addMeal();
                }
              }}
              placeholder="A meal, snack, or something you enjoyed"
            />
          </label>
          <div className="variety-picker">
            <span>
              What showed up? <small>optional, no score</small>
            </span>
            <small className="nutrition-no-count">
              No calories, portions, or targets here — that’s on purpose. A
              note and a few tags are the whole entry.
            </small>
            <div>
              {tagsAvailable.map(tag => (
                <button
                  type="button"
                  className={cn(tags.includes(tag) && "active")}
                  onClick={() =>
                    setTags(current =>
                      current.includes(tag)
                        ? current.filter(value => value !== tag)
                        : [...current, tag]
                    )
                  }
                  key={tag}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>
          <div className="meal-action-row">
            <Button
              type="button"
              className="ink-button"
              onClick={() => addMeal()}
            >
              Save {meal.toLowerCase()}
            </Button>
            {recent.length > 0 && (
              <div className="recent-meals">
                <span>Repeat</span>
                {recent.map(item => (
                  <button
                    type="button"
                    key={item}
                    onClick={() => addMeal(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
        <section className="px-card" aria-label="Favourite meals">
          <span className="px-title">Favourite meals</span>
          {extras.favourites.length ? (
            <ul className="px-list">
              {extras.favourites.map((favourite, index) => (
                <li key={`${favourite.name}-${index}`}>
                  <span>{favourite.name} <small className="px-tag">{favourite.meal}</small>{favourite.ingredients.length ? <small> · {favourite.ingredients.join(", ")}</small> : null}</span>
                  <button type="button" className="px-btn" onClick={() => logFavourite(favourite)}>Log it</button>
                  {favourite.ingredients.length ? <button type="button" className="px-btn" onClick={() => ingredientsToGroceries(favourite.ingredients)}>To groceries</button> : null}
                  <button type="button" className="px-btn is-quiet" aria-label={`Remove ${favourite.name}`} onClick={() => setExtras(current => ({ ...current, favourites: current.favourites.filter((_, i) => i !== index) }))}>×</button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Save a meal you have often, then log it — or send its ingredients to the grocery list — in one tap.</p>
          )}
          <form className="px-row" style={{ marginTop: 10 }} onSubmit={event => {
            event.preventDefault();
            if (!favName.trim()) return;
            const ingredients = favIngredients.split(",").map(item => item.trim()).filter(Boolean);
            setExtras(current => ({ ...current, favourites: [...current.favourites, { name: favName.trim(), meal: favMeal, ingredients }] }));
            setFavName(""); setFavIngredients("");
          }}>
            <input aria-label="Favourite meal name" placeholder="e.g. Pasta night" value={favName} onChange={e => setFavName(e.target.value)} />
            <select aria-label="Meal type" value={favMeal} onChange={e => setFavMeal(e.target.value)}>
              {["Breakfast", "Lunch", "Dinner", "Snack"].map(item => <option key={item}>{item}</option>)}
            </select>
            <input aria-label="Ingredients, separated by commas" placeholder="Ingredients, comma separated" value={favIngredients} onChange={e => setFavIngredients(e.target.value)} />
            <button type="submit" className="px-btn">Save favourite</button>
          </form>
        </section>
        <section className="px-card" aria-label="This week's meal plan">
          <span className="px-title">This week's meal plan</span>
          <div className="px-plan">
            {PLAN_DAYS.map(day => (
              <div key={day}>
                <b>{day}</b>
                {PLAN_SLOTS.map(slot => (
                  <input key={slot} aria-label={`${day} ${slot}`} placeholder={slot}
                    value={extras.plan[`${day}-${slot}`] ?? ""}
                    onChange={e => { const value = e.target.value; setExtras(current => ({ ...current, plan: { ...current.plan, [`${day}-${slot}`]: value } })); }} />
                ))}
              </div>
            ))}
          </div>
          <div className="px-row" style={{ marginTop: 8 }}>
            <button type="button" className="px-btn" onClick={() => {
              const planned = Object.values(extras.plan).map(text => text.trim()).filter(Boolean);
              const fromFavourites = extras.favourites.filter(f => planned.some(p => p.toLowerCase() === f.name.toLowerCase())).flatMap(f => f.ingredients);
              if (!fromFavourites.length) { toast("Plan a favourite meal (with ingredients) to send its groceries"); return; }
              ingredientsToGroceries(fromFavourites);
            }}>Send planned favourites to groceries</button>
            <button type="button" className="px-btn is-quiet" onClick={() => setExtras(current => ({ ...current, plan: {} }))}>Clear the week</button>
          </div>
        </section>
        <section className="nutrition-pattern nutrition-pattern-visible">
          <div className="nutrition-pattern-heading">
            <span>Year in meals</span>
            <small>Long-term meal pattern</small>
          </div>
          <PixelsGrid tracker="nutrition" />
        </section>
        <section className="nutrition-section meal-rhythm">
          <div className="nutrition-section-heading">
            <span>Meals noted</span>
            <b>
              {meals.length === 0
                ? "Nothing yet"
                : `${todayCount} today · ${meals.length} in all`}
            </b>
          </div>
          {meals.length === 0 ? (
            <small className="nutrition-empty">
              Start with a meal you remember. There is no ideal day to meet.
            </small>
          ) : (
            mealList.visible.map(entry => (
              <article key={entry.id}>
                <div>
                  <b>{entry.meal}</b>
                  <small>
                    {entry.time} · {entry.note}
                    {entry.tags.length ? ` · ${entry.tags.join(", ")}` : ""}
                  </small>
                </div>
                <div className="meal-entry-actions">
                  <button
                    type="button"
                    onClick={() => sendToGrocery(entry.note)}
                  >
                    To grocery
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      journal.remove(entry.id, `Removed ${entry.meal}`)
                    }
                    aria-label={`Remove ${entry.meal}`}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))
          )}
          {mealList.control}
        </section>
        <section className="nutrition-section grocery-plan">
          <div className="nutrition-section-heading">
            <span>Next grocery run</span>
            <b>{groceries.filter(item => !item.done).length} to pick up</b>
          </div>
          <form onSubmit={addGrocery}>
            <input
              value={groceryTitle}
              onChange={event => setGroceryTitle(event.target.value)}
              aria-label="Grocery item"
              placeholder="Ingredient or household food"
            />
            <input
              value={groceryQuantity}
              onChange={event => setGroceryQuantity(event.target.value)}
              aria-label="Quantity"
              placeholder="Quantity"
            />
            <select
              aria-label="Grocery category"
              value={groceryCategory}
              onChange={event => setGroceryCategory(event.target.value)}
            >
              <option>Produce</option>
              <option>Pantry</option>
              <option>Protein</option>
              <option>Dairy / alternative</option>
              <option>Household</option>
            </select>
            <button type="submit">Add</button>
          </form>
          {groceries.length === 0 ? (
            <small>Add what would make the next meals easier.</small>
          ) : (
            <>
              {openGroceries.length === 0 ? (
                <small>Everything is in the basket.</small>
              ) : (
                <div className="grocery-items">
                  {openGroceryList.visible.map(item => renderGrocery(item))}
                </div>
              )}
              {openGroceryList.control}
              {basketGroceries.length > 0 ? (
                <div className="grocery-basket">
                  <div className="nutrition-section-heading">
                    <span>In the basket</span>
                    <b>{basketGroceries.length} picked up</b>
                  </div>
                  <div className="grocery-items">
                    {basketGroceryList.visible.map(item => renderGrocery(item))}
                  </div>
                  {basketGroceryList.control}
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </section>
  );
}
