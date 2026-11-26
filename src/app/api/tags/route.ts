import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** 自由标签：列表（含题数）、新建、重命名、删除（删标签不删题） */
export async function GET() {
  try {
    const tags = await prisma.tag.findMany({
      include: { _count: { select: { problems: true } } },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({
      data: tags.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        problemCount: t._count.problems,
      })),
    });
  } catch (error) {
    console.error("GET /api/tags error:", error);
    return NextResponse.json({ error: "获取标签失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const name = String(body.name ?? "").trim().slice(0, 30);
    if (!name) return NextResponse.json({ error: "标签名不能为空" }, { status: 400 });

    const existing = await prisma.tag.findUnique({ where: { name } });
    if (existing) return NextResponse.json({ data: existing });

    const tag = await prisma.tag.create({ data: { name } });
    return NextResponse.json({ data: tag }, { status: 201 });
  } catch (error) {
    console.error("POST /api/tags error:", error);
    return NextResponse.json({ error: "创建标签失败" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const id = Number(body.id);
    const name = String(body.name ?? "").trim().slice(0, 30);
    if (!id || !name) return NextResponse.json({ error: "参数不完整" }, { status: 400 });
    const dup = await prisma.tag.findUnique({ where: { name } });
    if (dup && dup.id !== id) return NextResponse.json({ error: "已存在同名标签" }, { status: 409 });
    const tag = await prisma.tag.update({ where: { id }, data: { name } });
    return NextResponse.json({ data: tag });
  } catch (error) {
    console.error("PATCH /api/tags error:", error);
    return NextResponse.json({ error: "重命名失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = Number(new URL(request.url).searchParams.get("id"));
    if (!id) return NextResponse.json({ error: "请提供 id" }, { status: 400 });
    await prisma.tag.delete({ where: { id } });   // problem_tags 级联删除，题目本身不受影响
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/tags error:", error);
    return NextResponse.json({ error: "删除标签失败" }, { status: 500 });
  }
}
