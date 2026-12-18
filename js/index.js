import { CONFIG } from "./constants.js";
import { readPreference } from "./db.js";
import { setLanguage } from "./locale.js";
import { start } from "./scripts.js";

setLanguage(readPreference(CONFIG.STORAGE.LOCALE_KEY));
start();
