// Tiny brace-matching CSS reader for the stylesheet tests (jsdom does not apply theme.js).

/** Splits "a{...}b{...@media x{...}}" into [{ head, body }] at the top level only. */
export function topLevelBlocks(css) {
  const out = [];
  let depth = 0;
  let head = "";
  let body = "";
  for (const ch of css) {
    if (ch === "{") {
      depth++;
      if (depth === 1) continue;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        out.push({ head: head.trim(), body });
        head = "";
        body = "";
        continue;
      }
    }
    if (depth === 0) head += ch;
    else body += ch;
  }
  return out;
}

/** Like topLevelBlocks, but also returns what sits inside @media and other grouping rules. */
export function allBlocks(css) {
  return topLevelBlocks(css).flatMap(b =>
    /^@(media|supports|container|layer)\b/.test(b.head) ? [b, ...allBlocks(b.body)] : [b],
  );
}
