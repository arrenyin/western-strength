import { review, guard } from "../lib/board.js";

// Called by the Approve, Reject and Remove buttons on the execs' phone alerts
export const POST = guard(review);
