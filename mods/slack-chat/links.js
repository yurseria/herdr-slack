// The links a block of Markdown shows, in order, for the right-click menu: [label](target),
// <url> and bare URLs. Code and images are skipped: code shows as text, an image isn't a link.
export function linksIn(md) {
  const text = String(md ?? "").replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/`[^`\n]*`/g, " ");
  const found = [];
  const add = (url, label) => {
    url = url.trim();
    if (/^www\./i.test(url)) url = `https://${url}`;
    if (!url || found.some((l) => l.url === url)) return;
    found.push({ url, label: label?.trim() || url });
  };
  const re = /\[((?:[^\[\]\n]|\[[^\]\n]*\])*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)|<((?:https?|mailto):[^>\s]+)>|((?:https?:\/\/|www\.)[^\s<>()\[\]"'`]+)/gi;
  for (const m of text.matchAll(re)) {
    if (m[2]) { if (text[m.index - 1] !== "!") add(m[2], m[1].replace(/[*_`]/g, "")); }
    else if (m[3]) add(m[3]);
    else if (m[4]) add(m[4].replace(/[.,;:!?]+$/, ""));
  }
  return found;
}
