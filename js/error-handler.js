import { dictionary, t } from "./locale.js";

export class AppError extends Error {
  constructor(code, cause) {
    super(code, { cause });
  }
}

export function clearError() {
  document.getElementById("error-message").textContent = "";
  const warning = document.getElementById("modalError");
  if (warning) warning.textContent = "";
}

export function handleError(error) {
  console.error(error);
  const reason = error instanceof Error ? error.message : String(error);
  const code =
    error instanceof AppError ? reason : /utf-8/i.test(reason) ? "encodingError" : "analysisError";
  const target = document.getElementById("modal").open ? "modalError" : "error-message";
  const message = document.getElementById(target);
  message.textContent = dictionary[code] ?? reason;
  if (code === "conflict") {
    const reload = document.createElement("button");
    reload.className = "textbtn";
    reload.textContent = t("载入最新报告", "Load latest report");
    reload.onclick = () => location.reload();
    message.append(reload);
  }
}
