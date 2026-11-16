import { NextRequest, NextResponse } from "next/server";
import { prisma as db } from "@/lib/prisma";
import { docxToPdf } from "@/lib/paper-preview";

/** 试卷在线预览：PDF 直发；DOCX 转 PDF（磁盘缓存 + 上传时预热） */

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const paper = await db.paper.findUnique({ where: { id: Number(id) } });
    if (!paper) return NextResponse.json({ error: "试卷不存在" }, { status: 404 });

    const encodedName = encodeURIComponent(paper.fileName.replace(/\.docx$/i, ".pdf"));

    if (paper.fileType === "pdf") {
      const buffer = Buffer.from(paper.fileData, "base64");
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(buffer.length),
          "Content-Disposition": `inline; filename*=UTF-8''${encodedName}`,
        },
      });
    }

    // docx → 转 PDF（首次转换几秒，之后命中缓存）
    const pdf = await docxToPdf(paper.id, Buffer.from(paper.fileData, "base64"));
    if (!pdf) {
      return NextResponse.json({ error: "预览转换失败，请下载后用 Word/WPS 打开" }, { status: 500 });
    }
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.length),
        "Content-Disposition": `inline; filename*=UTF-8''${encodedName}`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    console.error("GET /api/papers/[id]/preview error:", error);
    return NextResponse.json({ error: "预览失败" }, { status: 500 });
  }
}
