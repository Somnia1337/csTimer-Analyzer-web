import { CONFIG } from "./constants.js";
import { readPreference, writePreference } from "./db.js";
import { scrollInto } from "./ui-manager.js";

export function initNavigator(content) {
  const panel = document.getElementById("toc-navigator");
  const list = document.getElementById("toc-list");
  const toggle = document.getElementById("toggle-toc");
  const back = document.getElementById("back-to-top");
  const narrow = matchMedia("(max-width: 768px)");
  let headings = [];
  let active;
  let pending = false;

  function collapse(value) {
    panel.classList.toggle("collapsed", value);
    toggle.setAttribute("aria-expanded", String(!value));
  }

  function applyLayout() {
    collapse(narrow.matches || readPreference(CONFIG.STORAGE.TOC_KEY) === "true");
  }
  applyLayout();
  narrow.addEventListener("change", applyLayout);
  toggle.addEventListener("click", () => {
    const collapsed = !panel.classList.contains("collapsed");
    collapse(collapsed);
    if (!narrow.matches) writePreference(CONFIG.STORAGE.TOC_KEY, String(collapsed));
  });
  back.addEventListener("click", () => scrollInto(content));
  list.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    event.preventDefault();
    scrollInto(document.getElementById(link.hash.slice(1)));
    if (narrow.matches) collapse(true);
  });

  function highlight() {
    pending = false;
    back.hidden = window.scrollY <= 1400;
    // Headings are in document order. Find the last one above the viewport line.
    let low = 0;
    let high = headings.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (headings[mid].getBoundingClientRect().top <= 100) low = mid + 1;
      else high = mid;
    }
    const current = list.children[low - 1]?.firstElementChild;
    if (active !== current) {
      active?.classList.remove("active");
      current?.classList.add("active");
      active = current;
    }
  }

  window.addEventListener(
    "scroll",
    () => {
      if (!panel.hidden && !pending) {
        pending = true;
        requestAnimationFrame(highlight);
      }
    },
    { passive: true },
  );

  // Build once per complete document, never once per appended session.
  return function updateNavigator(clear = false) {
    headings = clear ? [] : content.querySelectorAll(content.querySelector("h1") ? "h2" : "h3");
    const items = document.createDocumentFragment();
    headings.forEach((heading, index) => {
      heading.id = `heading-${index}`;
      const link = document.createElement("a");
      link.href = `#${heading.id}`;
      link.textContent = heading.textContent;
      const item = document.createElement("li");
      item.append(link);
      items.append(item);
    });
    list.replaceChildren(items);
    panel.hidden = !headings.length;
    highlight();
  };
}
