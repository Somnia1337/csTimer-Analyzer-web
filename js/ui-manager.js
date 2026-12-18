import { CONFIG } from "./constants.js";
import { AppError } from "./error-handler.js";

export function validateFile(file) {
  if (!file) throw new AppError("noFile");
  if (file.size > CONFIG.FILE.MAX_SIZE_MB * 1024 * 1024) {
    throw new AppError("tooLarge");
  }
  // Browsers may omit the MIME type or report application/octet-stream.
  // The parser validates the actual UTF-8 and JSON content.
  if (!file.name.toLowerCase().endsWith(".txt")) {
    throw new AppError("invalidFileType");
  }
}

export function scrollInto(element) {
  element.scrollIntoView({ behavior: "smooth", block: "start" });
}
