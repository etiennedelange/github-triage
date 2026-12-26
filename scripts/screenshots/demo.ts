// `pnpm demo`: the app with fictional data. Every button works; changes last until you stop it.

import { startApp } from "./app.ts";

const { url } = await startApp(5199);
console.log(`Demo running on ${url} (fictional data, nothing touches GitHub). Ctrl+C stops it.`);
