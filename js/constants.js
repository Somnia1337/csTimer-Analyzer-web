export const CONFIG = {
  STORAGE: {
    OPTIONS_KEY: "analysisOptionsv0.14.0",
    LOCALE_KEY: "locale",
    TOC_KEY: "tocCollapsed",
  },
  CANVAS: {
    WIDTH: 1920,
    HEIGHT: 1080,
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
