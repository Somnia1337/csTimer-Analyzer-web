import { dictionary } from "./locale.js";

export class AppError extends Error {
  constructor(code, cause) {
    super(code, { cause });
  }
}

export function clearError() {
  document.getElementById("error-message").classList.remove("active");
}

export function handleError(error) {
  console.error(error);
  const reason = error instanceof Error ? error.message : String(error);
  const code =
    error instanceof AppError ? reason : /utf-8/i.test(reason) ? "encodingError" : "analysisError";
  document.getElementById("error-text").textContent = dictionary[code];
  document.getElementById("error-message").classList.add("active");
}
