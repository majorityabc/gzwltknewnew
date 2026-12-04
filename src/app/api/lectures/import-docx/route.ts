import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseDocx } from "@/lib/docx-parser";
import { docParagraphsToTipTapJson } from "@/lib/tip-tap-converter";

// POST /api/lectures/import-docx（formData: file=.docx, title?）
// 上传 Word 讲义 → 解析为 TipTap JSON → 创建可编辑讲义 → 之后可在编辑器后台编辑、/manage 推送发布
export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "请上传一个 .docx 文件" }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith(".docx")) {
      return NextResponse.json({ error: "仅支持 .docx 格式" }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length > 30 * 1024 * 1024) {
      return NextResponse.json({ error: "文件过大（>30MB）" }, { status: 413 });
    }

    const content = await parseDocx(buffer);
    const tiptap = docParagraphsToTipTapJson(content.paragraphs);

    const rawTitle = (formData.get("title") as string | null)?.trim();
    const title = (rawTitle || file.name.replace(/\.docx$/i, "")).slice(0, 80);

    const lec = await prisma.lecture.create({
      data: { title, content: JSON.stringify(tiptap) },
    });

    const imgCount = content.paragraphs.reduce(
      (n, p) => n + p.runs.filter((r) => r.type === "image").length,
      0,
    );
    console.log(
      `[import-docx] 讲义 #${lec.id}「${title}」：${content.paragraphs.length} 段、${imgCount} 张图`
    );
    return NextResponse.json({ data: { id: lec.id, title: lec.title } });
  } catch (e) {
    console.error("[import-docx]", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "导入失败" },
      { status: 500 }
    );
  }
}
