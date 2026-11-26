import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const INCLUDE_TAGS = { tags: { include: { tag: true } } } as const;

/** 给题目打标签：{tagId} 或 {name}（新名字自动建标签） */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const problemId = Number(id);
    const body = await request.json();

    let tagId = Number(body.tagId) || 0;
    if (!tagId) {
      const name = String(body.name ?? "").trim().slice(0, 30);
      if (!name) return NextResponse.json({ error: "请提供 tagId 或 name" }, { status: 400 });
      const tag = await prisma.tag.upsert({ where: { name }, update: {}, create: { name } });
      tagId = tag.id;
    }

    await prisma.problemTag.upsert({
      where: { problemId_tagId: { problemId, tagId } },
      update: {},
      create: { problemId, tagId },
    });

    const problem = await prisma.problem.findUnique({
      where: { id: problemId },
      include: { knowledgePoints: { include: { knowledgePoint: true } }, ...INCLUDE_TAGS },
    });
    return NextResponse.json({ data: problem }, { status: 201 });
  } catch (error) {
    console.error("POST /api/problems/[id]/tags error:", error);
    return NextResponse.json({ error: "添加标签失败" }, { status: 500 });
  }
}

/** 摘除题目上的某个标签：{tagId} */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const problemId = Number(id);
    const tagId = Number(new URL(request.url).searchParams.get("tagId"));
    if (!tagId) return NextResponse.json({ error: "请提供 tagId" }, { status: 400 });

    await prisma.problemTag.deleteMany({ where: { problemId, tagId } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/problems/[id]/tags error:", error);
    return NextResponse.json({ error: "移除标签失败" }, { status: 500 });
  }
}
