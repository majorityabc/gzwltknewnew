import { prisma } from "@/lib/prisma";
import { lectureToDocxBuffer } from "@/lib/export-lecture";

// 问题篮导出：多个问题合并成一个 Word
// 每个问题一个区块：问题标题（编号）+ 原话 + 元信息 + 截图 + 我的解释

interface QuestionWithRels {
  id: number;
  content: string;
  studentName: string | null;
  explanation: string;
  askedAt: Date;
  textbook: { name: string } | null;
  chapter: { title: string } | null;
  lesson: { title: string } | null;
  images: { image: { mimeType: string; data: string } }[];
}

function questionBlocks(q: QuestionWithRels, idx: number): unknown[] {
  const blocks: unknown[] = [];

  // 标题 = 编号 + 问题原话（完整），不再重复一遍【问题】
  const plainText = (q as unknown as { contentText?: string }).contentText || "";
  blocks.push({
    type: "paragraph",
    content: [{
      type: "text",
      text: (idx > 0 ? `问题 ${idx}：` : "") + (plainText || "（截图）"),
      marks: [{ type: "bold" }],
    }],
  });
  // 富文本题干（含公式）若与标题不同形态存在则紧随其后
  try {
    const cdoc = JSON.parse(q.content || "{}");
    const cblocks = Array.isArray(cdoc.content) ? cdoc.content : [];
    if (cblocks.length > 0 && plainText) {
      // 题干富文本（公式可编辑）——作为题目正文（标题是摘要，正文保公式）
      blocks.push(...cblocks);
    }
  } catch { /* 老数据纯文本已在标题 */ }

  // 截图
  for (const im of q.images) {
    blocks.push({
      type: "paragraph",
      content: [{ type: "image", attrs: { src: `data:${im.image.mimeType};base64,${im.image.data}` } }],
    });
  }

  // 学生的疑问（独立一段，斜体弱示）
  const ask = (q as unknown as { askText?: string }).askText || "";
  if (ask) {
    blocks.push({
      type: "paragraph",
      content: [
        { type: "text", text: "学生疑问：", marks: [{ type: "bold" }] },
        { type: "text", text: ask },
      ],
    });
  }

  // 解释直接跟在题目后面，不加「我的解释」标签
  let expl: { content?: unknown[] } = { content: [] };
  try { expl = JSON.parse(q.explanation || "{}"); } catch { /* 忽略 */ }
  if (Array.isArray(expl.content) && expl.content.length > 0) {
    blocks.push(...expl.content);
  }

  return blocks;
}

/** 按 ids 顺序取问题并合成一个 docx（顺序以传入 ids 为准） */
export async function buildQuestionsDocx(ids: number[]): Promise<Buffer> {
  const rows = await prisma.studentQuestion.findMany({
    where: { id: { in: ids } },
    include: {
      textbook: { select: { name: true } },
      chapter: { select: { title: true } },
      lesson: { select: { title: true } },
      images: { include: { image: true }, orderBy: { sortOrder: "asc" } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = ids.map((id) => byId.get(id)).filter((x): x is NonNullable<typeof x> => !!x);

  const blocks: unknown[] = [];
  const numbered = ordered.length > 1;
  ordered.forEach((q, i) => {
    blocks.push(...questionBlocks(q as QuestionWithRels, numbered ? i + 1 : 0));
  });

  const d = new Date();
  const title = `问题集（${ordered.length} 题）`;
  return lectureToDocxBuffer(title, JSON.stringify({ type: "doc", content: blocks }));
}
