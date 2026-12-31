import { t } from "./locale.js";

// Only the generated demo may contain this placeholder. Local scrambles are literal.
export const omitted = "~";
export const previewPath = "./assets/example/preview.json";

// Timestamp deltas are exclusive to generated previews, never local imports.
export function expandPreview(sample) {
  if (sample.deltaSeconds) {
    for (const [key, rows] of Object.entries(sample)) {
      if (!/^session\d+$/.test(key)) continue;
      let stamp = 0;
      const expanded = [];
      for (let i = 0; i < rows.length; i++) {
        // Plain solves are consecutive numbers. Cached previews used nested pairs.
        const row = typeof rows[i] === "number" ? [rows[i], rows[++i]] : rows[i];
        if (row.length === 2) {
          stamp += row[1];
          expanded.push([[0, row[0]], omitted, "", stamp]);
        } else {
          stamp += row[3];
          row[3] = stamp;
          expanded.push(row);
        }
      }
      sample[key] = expanded;
    }
    delete sample.deltaSeconds;
  }
  return sample;
}

// Encoded moves start at code point 35. A space marks an inline scramble.
export function unpack(shard) {
  if (typeof shard.rows === "string")
    return { ...shard, rows: shard.rows.split("!").map((s) => (s === " " ? null : s)) };
  return shard;
}
export function decodeScramble(shard, version, id, count, number) {
  if (
    shard.version !== version ||
    shard.id !== id ||
    shard.rows.length !== count ||
    !Number.isInteger(number) ||
    number < 1 ||
    number > count
  )
    throw new Error("Mismatched example data");
  const encoded = shard.rows[number - 1];
  if (typeof encoded !== "string") throw new Error("Missing scramble");
  return Array.from(encoded, (ch) => {
    const token = shard.moves[ch.codePointAt(0) - 35];
    if (typeof token !== "string") throw new Error("Unknown move");
    return token;
  }).join(" ");
}

// Share concurrent expansions, but allow a failed download to be retried.
const pending = new Map();
export async function exampleScramble(version, { id, summary }, number) {
  const key = `${version}/${id}`;

  if (!pending.has(key)) {
    pending.set(
      key,
      fetch(`./assets/example/${id}.json`, { cache: "no-cache" }).then((response) => {
        if (!response.ok) throw new Error("Unavailable scramble");
        return response.json().then(unpack);
      }),
    );
  }
  const request = pending.get(key);
  try {
    const shard = await request;
    return decodeScramble(shard, version, id, summary.count, number);
  } catch (error) {
    if (pending.get(key) === request) pending.delete(key);
    throw error;
  }
}
export async function revealScramble(container, version, group) {
  container.textContent = t("正在加载打乱…", "Loading scramble…");
  try {
    container.textContent = await exampleScramble(version, group, Number(container.dataset.solve));
  } catch {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "textbtn";
    retry.textContent = t("打乱未加载，点击重试", "Scramble unavailable. Retry");
    retry.onclick = () => revealScramble(container, version, group);
    container.replaceChildren(retry);
  }
}
