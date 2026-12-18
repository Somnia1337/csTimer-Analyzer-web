// Markdown reports and cached HTML both pass through this allowlist.
// Parse in an inert template. Only newly created nodes enter the live page.
const tags = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "div",
  "br",
  "hr",
  "a",
  "img",
  "strong",
  "em",
  "i",
  "code",
  "pre",
  "blockquote",
  "ol",
  "ul",
  "li",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "details",
  "summary",
]);

function copyContent(source, target) {
  for (const node of source.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      target.append(node.data);
      continue;
    }
    const tag = node.localName;
    if (!tags.has(tag) || node.namespaceURI !== "http://www.w3.org/1999/xhtml") {
      continue;
    }

    const element = document.createElement(tag);
    if (tag === "a") {
      if (/^session\d+$/.test(node.id)) element.id = node.id;
      const href = node.getAttribute("href") || "";
      if (/^(?:#session\d+$|https:\/\/|README(?:-ZH)?\.md$)/.test(href)) {
        element.setAttribute("href", href);
      }
    } else if (tag === "img") {
      const src = node.getAttribute("src") || "";
      if (
        !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(src) &&
        !/^assets\/(?:report|csTimer-Analyzer)(?:-ZH)?\.png$/.test(src)
      ) {
        continue;
      }
      element.alt = node.getAttribute("alt") || "";
      element.src = src;
    } else if (tag === "th" || tag === "td") {
      if (node.style.textAlign === "center") element.style.textAlign = "center";
    } else if (tag === "div" && node.getAttribute("align") === "center") {
      element.setAttribute("align", "center");
    }
    copyContent(node, element);
    if (tag === "table") {
      const wrapper = document.createElement("div");
      wrapper.className = "table-scroll";
      wrapper.append(element);
      target.append(wrapper);
    } else {
      target.append(element);
    }
  }
}

export function reportFragment(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const fragment = document.createDocumentFragment();
  copyContent(template.content, fragment);
  return fragment;
}
