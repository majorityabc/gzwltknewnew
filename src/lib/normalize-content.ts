/** 学生问题内容规整：接受 TipTap JSON 或纯文本，统一存 JSON；提取纯文本（搜索/AI 用） */
export function normalizeContent(input: string): { content: string; contentText: string } {
  const raw = String(input ?? "").trim();
  if (raw.startsWith("{")) {
    try {
      const doc = JSON.parse(raw);
      const parts: string[] = [];
      const walk = (n: { text?: string; type?: string; attrs?: { text?: string }; content?: unknown[] }) => {
        if (n.text) parts.push(n.text);
        if ((n.type === "inlineMath" || n.type === "math") && n.attrs?.text) parts.push("$" + n.attrs.text + "$");
        ((n.content as never[]) || []).forEach((c) => walk(c));
      };
      walk(doc);
      return { content: raw, contentText: parts.join("").trim() };
    } catch { /* 不是 JSON，按纯文本 */ }
  }
  if (!raw) return { content: "", contentText: "" };
  return {
    content: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: raw }] }] }),
    contentText: raw,
  };
}
