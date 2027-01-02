import type { JournalStore } from "./storage";
import type { RecordStore } from "./recordStore";

type Persisted = Pick<RecordStore, "records" | "links" | "queue">;

/**
 * Moves records written without an account into the signed-in one, keeping
 * their queued writes so they are uploaded on the next sync.
 */
export async function adoptGuestRecords(store: JournalStore, owner: string): Promise<void> {
  const guest = await store.get<Persisted>("records:guest");
  if (guest) {
    const mine = await store.get<Persisted>(`records:${owner}`);
    const adopted = Object.fromEntries(
      Object.entries(guest.records ?? {}).map(([id, record]) => [id, { ...record, ownerId: owner }])
    );
    await store.set(`records:${owner}`, {
      records: { ...adopted, ...mine?.records },
      links: [...(mine?.links ?? []), ...(guest.links ?? [])],
      queue: { writes: [...(mine?.queue?.writes ?? []), ...(guest.queue?.writes ?? [])] },
    });
    await store.delete("records:guest");
  }
  const preferences = await store.get("preferences:guest");
  if (preferences && !(await store.get(`preferences:${owner}`))) {
    await store.set(`preferences:${owner}`, preferences);
  }
}
