import { allEntries, importOldBoard, publicEntry, json, guard } from "../lib/board.js";

export const GET = guard(async () => {
  await importOldBoard();
  const entries = (await allEntries()).filter(e => e.status === "approved").sort((a, b) => b.dots - a.dots);
  return json({ entries: entries.map(publicEntry) });
});
