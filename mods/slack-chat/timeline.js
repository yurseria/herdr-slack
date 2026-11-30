// Keep optimistic user messages at their send position while the transcript
// catches up, ahead of response/tool entries that arrived after sending.
// The anchor (the last entry when it was sent) may be folded into a Slack thread link, so a link
// counts as holding its items. Not found at all (folded away, or beyond the shown page): the
// message is the newest thing, so it goes last, not first (first put it above the page, out of sight
// until the log caught up with the agent's first reply).
const keysOf = (entry) => [entry.key, ...(entry.aliasKeys ?? []),
  ...(entry.kind === "threadlink" ? (entry.items ?? []).flatMap((item) => [item.key, ...(item.aliasKeys ?? [])]) : [])];

export function withPending(entries, pending) {
  const result = [];
  const slots = new Map();
  pending.forEach((message, index) => {
    let anchor = message.afterKey == null ? -1 : entries.findIndex(entry => keysOf(entry).includes(message.afterKey));
    if (anchor < 0 && message.afterKey != null) anchor = entries.length - 1;
    const slot = anchor + 1;
    if (!slots.has(slot)) slots.set(slot, []);
    slots.get(slot).push({ kind: "pending", message, index });
  });
  for (let index = 0; index <= entries.length; index++) {
    result.push(...(slots.get(index) ?? []));
    if (index < entries.length) result.push(entries[index]);
  }
  return result;
}
