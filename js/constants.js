export const CONFIG = {
  STORAGE: {
    LOCALE_KEY: "locale",
    THEME_KEY: "theme",
  },
  FILE: {
    MAX_SIZE_MB: 256,
  },
  DB: {
    NAME: "MarkdownContentCache",
    VERSION: 1,
    STORE_NAME: "renderedHTML",
    KEY: "markdown",
    TIMEOUT_MS: 3000,
  },
};
