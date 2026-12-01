import { submit, guard } from "../lib/board.js";

export const POST = guard(submit);
