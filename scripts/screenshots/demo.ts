// `pnpm demo`: the app with fictional data. Every button works; changes last until you stop it.
// Other people do things too: three each time you open it, a few seconds apart, to show live changes.

import { startApp } from "./app.ts";

const { url } = await startApp(5199);
console.log(`Demo running on ${url} (fictional data, nothing touches GitHub). Ctrl+C stops it.`);
