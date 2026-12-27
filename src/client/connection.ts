// Whether the live connection is up. Apart from live.tsx so the queries can stand down while it is:
// everything they'd poll for is then pushed.

import { createStore } from "./store";

export const connected = createStore(false);
