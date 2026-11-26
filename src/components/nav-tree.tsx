"use client";

import { useState, useEffect, useCallback, useRef } from "react";

interface Textbook {
  id: number;
  name: string;
}

interface Chapter {
  id: number;
  textbookId: number;
  title: string;
  sortOrder: number;
}

interface KnowledgePoint {
  id: number;
  name: string;
  chapterId: number;
  chapter?: { id: number; title: string; textbookId: number };
  _count?: { problems: number };
}

interface NavTreeProps {
  selectedChapterId: number | null;
  selectedKpId: number | null;
  onSelectChapter: (id: number | null, title: string | null) => void;
  onSelectKnowledgePoint: (id: number, name: string) => void;
  onTextbookChange?: (id: number | null, name: string | null) => void;
}

/** 导航树：章节目录 + 知识点合并为一栏。章节点击展开知识点；全部管理操作保留。 */
export function NavTree({
  selectedChapterId,
  selectedKpId,
  onSelectChapter,
  onSelectKnowledgePoint,
  onTextbookChange,
}: NavTreeProps) {
  const [textbooks, setTextbooks] = useState<Textbook[]>([]);
  const [selectedTextbookId, setSelectedTextbookId] = useState<number | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  // 展开的章节 & 每章知识点缓存
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [kpMap, setKpMap] = useState<Record<number, KnowledgePoint[]>>({});
  // 知识点全局搜索
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<KnowledgePoint[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  // KP 行内编辑 / 删除 / 合并
  const [editingKpId, setEditingKpId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editChapterId, setEditChapterId] = useState<number | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [mergeSource, setMergeSource] = useState<KnowledgePoint | null>(null);
  const [mergeQuery, setMergeQuery] = useState("");
  const [mergeResults, setMergeResults] = useState<KnowledgePoint[]>([]);
  const [merging, setMerging] = useState(false);
  // 添加知识点（挂在展开章底部）
  const [addingKpChapter, setAddingKpChapter] = useState<number | null>(null);
  const [newKpName, setNewKpName] = useState("");
  const [savingKp, setSavingKp] = useState(false);
  // 搜索结果跳章节用的待展开标记
  const [pendingExpand, setPendingExpand] = useState<number | null>(null);

  const fetchTextbooks = useCallback(() => {
    fetch("/tiku/api/textbooks")
      .then((r) => r.json())
      .then((d) => setTextbooks(d.data || []))
      .catch(() => {});
  }, []);

  const fetchChapters = useCallback((textbookId: number) => {
    fetch(`/tiku/api/chapters?textbookId=${textbookId}`)
      .then((r) => r.json())
      .then((d) => setChapters(d.data || []))
      .catch(() => {});
  }, []);

  const loadChapterKps = useCallback(async (chapterId: number) => {
    try {
      const r = await fetch(`/tiku/api/knowledge-points?chapterId=${chapterId}`);
      const d = await r.json();
      setKpMap((prev) => ({ ...prev, [chapterId]: d.data || [] }));
    } catch { /* 静默 */ }
  }, []);

  useEffect(() => { fetchTextbooks(); }, [fetchTextbooks]);

  useEffect(() => {
    if (!selectedTextbookId) return;
    fetchChapters(selectedTextbookId);
  }, [selectedTextbookId, fetchChapters]);

  // 章节数据到位后处理「搜索结果跳转」的待展开
  useEffect(() => {
    if (pendingExpand !== null && chapters.some((c) => c.id === pendingExpand)) {
      setExpanded((prev) => new Set(prev).add(pendingExpand));
      loadChapterKps(pendingExpand);
      onSelectChapter(pendingExpand, chapters.find((c) => c.id === pendingExpand)?.title ?? null);
      setPendingExpand(null);
    }
  }, [pendingExpand, chapters, loadChapterKps, onSelectChapter]);

  // 父组件选中的章节变化时自动展开（例如编辑页返回）
  useEffect(() => {
    if (selectedChapterId && chapters.some((c) => c.id === selectedChapterId)) {
      setExpanded((prev) => {
        if (prev.has(selectedChapterId)) return prev;
        const next = new Set(prev);
        next.add(selectedChapterId);
        return next;
      });
      if (!kpMap[selectedChapterId]) loadChapterKps(selectedChapterId);
    }
  }, [selectedChapterId, chapters, kpMap, loadChapterKps]);

  const toggleChapter = useCallback((ch: Chapter) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(ch.id)) next.delete(ch.id);
      else next.add(ch.id);
      return next;
    });
    if (!kpMap[ch.id]) loadChapterKps(ch.id);
    onSelectChapter(ch.id, ch.title);
  }, [kpMap, loadChapterKps, onSelectChapter]);

  // ===== 章节管理 =====
  const handleAddChapter = async () => {
    if (!selectedTextbookId) return;
    const title = window.prompt("请输入新章节的标题：");
    if (!title || !title.trim()) return;
    const res = await fetch("/tiku/api/chapters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ textbookId: selectedTextbookId, title: title.trim() }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const d = res ? await res.json().catch(() => null) : null;
      alert(d?.error || "新增章节失败");
      return;
    }
    fetchChapters(selectedTextbookId);
  };

  const handleMoveChapter = async (ch: Chapter, dir: -1 | 1) => {
    const idx = chapters.findIndex((c) => c.id === ch.id);
    const j = idx + dir;
    if (j < 0 || j >= chapters.length) return;
    const a = chapters[idx];
    const b = chapters[j];
    let sa = a.sortOrder;
    let sb = b.sortOrder;
    if (sa === sb) { sa = idx + 1; sb = j + 1; }
    const [r1, r2] = await Promise.all([
      fetch(`/tiku/api/chapters/${a.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sortOrder: sb }),
      }).catch(() => null),
      fetch(`/tiku/api/chapters/${b.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sortOrder: sa }),
      }).catch(() => null),
    ]);
    if (!r1?.ok || !r2?.ok) { alert("调整顺序失败，请重试"); return; }
    if (selectedTextbookId) fetchChapters(selectedTextbookId);
  };

  const handleRenameChapter = async (ch: Chapter) => {
    const title = window.prompt("新的章节标题：", ch.title);
    if (!title || !title.trim() || title.trim() === ch.title) return;
    const res = await fetch(`/tiku/api/chapters/${ch.id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: title.trim() }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const d = res ? await res.json().catch(() => null) : null;
      alert(d?.error || "重命名章节失败");
      return;
    }
    if (selectedTextbookId) fetchChapters(selectedTextbookId);
    if (selectedChapterId === ch.id) onSelectChapter(ch.id, title.trim());
  };

  const handleDeleteChapter = async (ch: Chapter) => {
    if (!window.confirm(`确定删除章节「${ch.title}」吗？将同时删除该章节下的所有课时和知识点（题目本身保留），此操作无法撤销。`)) return;
    const res = await fetch(`/tiku/api/chapters/${ch.id}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) {
      const d = res ? await res.json().catch(() => null) : null;
      alert(d?.error || "删除章节失败");
      return;
    }
    if (selectedTextbookId) fetchChapters(selectedTextbookId);
    if (selectedChapterId === ch.id) onSelectChapter(null, null);
  };

  // ===== 知识点管理 =====
  const handleAddKp = async (chapterId: number) => {
    if (!newKpName.trim()) return;
    setSavingKp(true);
    try {
      await fetch("/tiku/api/knowledge-points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapterId, name: newKpName.trim() }),
      });
      setNewKpName("");
      setAddingKpChapter(null);
      await loadChapterKps(chapterId);
    } catch { /* 静默 */ } finally {
      setSavingKp(false);
    }
  };

  const startEditKp = useCallback((kp: KnowledgePoint) => {
    setEditingKpId(kp.id);
    setEditName(kp.name);
    setEditChapterId(kp.chapterId);
  }, []);

  const handleSaveEditKp = useCallback(async () => {
    if (editingKpId === null || !editName.trim() || !editChapterId) return;
    setSavingEdit(true);
    try {
      const r = await fetch(`/tiku/api/knowledge-points/${editingKpId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim(), chapterId: editChapterId }),
      });
      if (!r.ok) { alert("保存失败，请重试"); return; }
      const fromChapter = Object.keys(kpMap).map(Number).find((cid) =>
        (kpMap[cid] || []).some((k) => k.id === editingKpId)
      );
      if (fromChapter) await loadChapterKps(fromChapter);
      if (editChapterId !== fromChapter) await loadChapterKps(editChapterId);
      setEditingKpId(null);
    } catch {
      alert("保存失败，请重试");
    } finally {
      setSavingEdit(false);
    }
  }, [editingKpId, editName, editChapterId, kpMap, loadChapterKps]);

  const handleDeleteKp = useCallback(async (kp: KnowledgePoint) => {
    if (!window.confirm("确定删除该知识点？关联的题目将保留（仅移除标签关联）。")) return;
    setDeletingId(kp.id);
    try {
      await fetch(`/tiku/api/knowledge-points/${kp.id}`, { method: "DELETE" });
      await loadChapterKps(kp.chapterId);
      if (selectedKpId === kp.id) onSelectKnowledgePoint(0, "");
    } catch { /* 静默 */ } finally {
      setDeletingId(null);
    }
  }, [selectedKpId, onSelectKnowledgePoint, loadChapterKps]);

  const searchMergeTargets = useCallback(async (q: string, sourceId: number) => {
    setMergeQuery(q);
    if (!q.trim()) { setMergeResults([]); return; }
    try {
      const r = await fetch(`/tiku/api/knowledge-points?search=${encodeURIComponent(q.trim())}`);
      const d = await r.json();
      setMergeResults((d.data || []).filter((k: KnowledgePoint) => k.id !== sourceId));
    } catch { setMergeResults([]); }
  }, []);

  const handleMerge = useCallback(async (target: KnowledgePoint) => {
    if (!mergeSource) return;
    const srcCount = mergeSource._count?.problems ?? 0;
    if (!window.confirm(`把「${mergeSource.name}」的 ${srcCount} 道题并入「${target.name}」？\n合并后「${mergeSource.name}」标签将被删除，不可恢复。`)) return;
    setMerging(true);
    try {
      const r = await fetch("/tiku/api/knowledge-points/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId: mergeSource.id, targetId: target.id }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "合并失败");
      alert(`✓ 已合并：${d.data.moved} 道题移入「${d.data.target.name}」`);
      if (selectedKpId === mergeSource.id) onSelectKnowledgePoint(target.id, target.name);
      setMergeSource(null);
      setMergeQuery("");
      setMergeResults([]);
      await loadChapterKps(mergeSource.chapterId);
      if (target.chapterId !== mergeSource.chapterId) await loadChapterKps(target.chapterId);
    } catch (e) {
      alert(e instanceof Error ? e.message : "合并失败");
    } finally {
      setMerging(false);
    }
  }, [mergeSource, selectedKpId, onSelectKnowledgePoint, loadChapterKps]);

  // ===== 知识点全局搜索 =====
  const doSearch = useCallback(async (query: string) => {
    if (!query.trim()) { setSearchResults([]); return; }
    const res = await fetch(`/tiku/api/knowledge-points?search=${encodeURIComponent(query)}`);
    const d = await res.json();
    setSearchResults(d.data || []);
  }, []);

  // 点搜索结果：可能跨课本 → 切课本、展开章节、选中知识点
  const handlePickSearchResult = useCallback((kp: KnowledgePoint) => {
    setSearchQuery("");
    setSearchResults([]);
    setShowDropdown(false);
    const tbId = kp.chapter?.textbookId;
    if (tbId && tbId !== selectedTextbookId) {
      const tb = textbooks.find((t) => t.id === tbId);
      setChapters([]);
      setSelectedTextbookId(tbId);
      if (tb) onTextbookChange?.(tb.id, tb.name);
      setPendingExpand(kp.chapterId);
    } else {
      setExpanded((prev) => new Set(prev).add(kp.chapterId));
      loadChapterKps(kp.chapterId);
      onSelectChapter(kp.chapterId, kp.chapter?.title ?? null);
    }
    onSelectKnowledgePoint(kp.id, kp.name);
  }, [selectedTextbookId, textbooks, onTextbookChange, onSelectChapter, onSelectKnowledgePoint, loadChapterKps]);

  // 点击空白关闭搜索下拉
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div className="bg-white border rounded-lg overflow-hidden flex flex-col h-full">
      {/* 课本选择 */}
      <div className="p-2 border-b bg-gray-50">
        <select
          value={selectedTextbookId ?? ""}
          onChange={(e) => {
            const id = e.target.value ? Number(e.target.value) : null;
            setChapters([]);
            setExpanded(new Set());
            setKpMap({});
            setSelectedTextbookId(id);
            if (id) {
              const tb = textbooks.find((t) => t.id === id);
              if (tb) onTextbookChange?.(tb.id, tb.name);
            }
          }}
          className="w-full border rounded px-2 py-1.5 text-sm bg-white"
        >
          <option value="">选择课本</option>
          {textbooks.map((tb) => (
            <option key={tb.id} value={tb.id}>{tb.name}</option>
          ))}
        </select>
      </div>

      {/* 知识点搜索 */}
      <div className="p-2 border-b">
        <div ref={searchRef} className="relative">
          <div className="flex gap-1">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => { if (searchResults.length > 0) setShowDropdown(true); }}
              onKeyDown={(e) => { if (e.key === "Enter") { doSearch(searchQuery); setShowDropdown(true); } }}
              placeholder="搜索知识点..."
              className="flex-1 border rounded px-2 py-1.5 text-xs"
            />
            <button
              onClick={() => { doSearch(searchQuery); setShowDropdown(true); }}
              className="px-3 py-1.5 bg-blue-500 text-white text-xs rounded hover:bg-blue-600 transition-colors"
            >
              搜索
            </button>
          </div>
          {showDropdown && searchResults.length > 0 && (
            <div className="absolute top-full left-0 right-0 bg-white border rounded-b shadow-lg z-20 max-h-56 overflow-y-auto">
              {searchResults.map((kp) => (
                <button
                  key={kp.id}
                  onClick={() => handlePickSearchResult(kp)}
                  className="w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 border-b last:border-b-0 transition-colors"
                >
                  {kp.name}
                  {kp.chapter && <span className="text-gray-400 ml-1">— {kp.chapter.title}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 章节树（展开显知识点） */}
      <div className="flex-1 overflow-y-auto">
        {!selectedTextbookId && (
          <div className="p-6 text-center text-sm text-gray-400">请先选择课本</div>
        )}
        {selectedTextbookId && chapters.length === 0 && (
          <div className="p-6 text-center text-sm text-gray-400">加载中...</div>
        )}

        {chapters.map((ch) => {
          const isExpanded = expanded.has(ch.id);
          const isSelected = selectedChapterId === ch.id;
          const kps = kpMap[ch.id] || [];
          return (
            <div key={ch.id} className="border-b last:border-b-0">
              {/* 章节行 */}
              <div
                className={`group flex items-center transition-colors ${
                  isSelected ? "bg-blue-50" : "hover:bg-gray-50"
                }`}
              >
                <button
                  onClick={() => toggleChapter(ch)}
                  className={`flex-1 text-left pl-2 pr-1 py-2 text-sm flex items-center gap-1 min-w-0 ${
                    isSelected ? "text-blue-700 font-medium" : "text-gray-700"
                  }`}
                >
                  <span className={`text-[10px] text-gray-400 transition-transform flex-shrink-0 ${isExpanded ? "rotate-90" : ""}`}>▶</span>
                  <span className="truncate">{ch.title}</span>
                </button>
                <span className="hidden group-hover:flex flex-col mr-0.5">
                  <button
                    onClick={() => handleMoveChapter(ch, -1)}
                    disabled={chapters.findIndex((c) => c.id === ch.id) === 0}
                    title="上移"
                    className="text-[9px] leading-none text-gray-400 hover:text-blue-500 disabled:text-gray-200 px-1"
                  >▲</button>
                  <button
                    onClick={() => handleMoveChapter(ch, 1)}
                    disabled={chapters.findIndex((c) => c.id === ch.id) === chapters.length - 1}
                    title="下移"
                    className="text-[9px] leading-none text-gray-400 hover:text-blue-500 disabled:text-gray-200 px-1"
                  >▼</button>
                </span>
                <button
                  onClick={() => handleRenameChapter(ch)}
                  title="重命名章节"
                  className="px-1.5 py-1 text-xs text-gray-300 hover:text-blue-500 hidden group-hover:block"
                >✏️</button>
                <button
                  onClick={() => handleDeleteChapter(ch)}
                  title="删除章节"
                  className="px-1.5 py-1 text-xs text-gray-300 hover:text-red-500 hidden group-hover:block"
                >×</button>
              </div>

              {/* 知识点（展开时） */}
              {isExpanded && (
                <div className="bg-gray-50/50">
                  {kps.length === 0 && (
                    <div className="pl-7 pr-2 py-1.5 text-xs text-gray-400">暂无知识点</div>
                  )}
                  {kps.map((kp) => {
                    const kpSelected = selectedKpId === kp.id;
                    if (editingKpId === kp.id) {
                      return (
                        <div key={kp.id} className="border-l-2 border-amber-400 bg-amber-50/60 pl-6 pr-2 py-2 space-y-1.5">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full border rounded px-2 py-1 text-xs"
                            autoFocus
                          />
                          <select
                            value={editChapterId ?? ""}
                            onChange={(e) => setEditChapterId(Number(e.target.value))}
                            className="w-full border rounded px-2 py-1 text-xs text-gray-600"
                          >
                            {chapters.map((c) => (
                              <option key={c.id} value={c.id}>{c.title}</option>
                            ))}
                          </select>
                          <div className="flex gap-1">
                            <button
                              onClick={handleSaveEditKp}
                              disabled={savingEdit || !editName.trim()}
                              className="flex-1 px-2 py-1 bg-blue-500 text-white text-xs rounded hover:bg-blue-600 disabled:bg-gray-300"
                            >
                              {savingEdit ? "保存中..." : "保存"}
                            </button>
                            <button
                              onClick={() => setEditingKpId(null)}
                              className="flex-1 px-2 py-1 text-gray-500 text-xs border rounded hover:bg-gray-50"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={kp.id} className={`group/kp flex items-center ${kpSelected ? "bg-blue-100/70" : "hover:bg-gray-100"}`}>
                        <button
                          onClick={() => { onSelectChapter(ch.id, ch.title); onSelectKnowledgePoint(kp.id, kp.name); }}
                          className={`flex-1 text-left pl-7 pr-1 py-1.5 text-xs min-w-0 ${
                            kpSelected ? "text-blue-700 font-medium" : "text-gray-600"
                          }`}
                        >
                          <span className="truncate">{kp.name}</span>
                          <span className="ml-1 text-[10px] text-gray-400">{kp._count?.problems ?? 0}题</span>
                        </button>
                        <button
                          onClick={() => { setMergeSource(kp); setMergeQuery(""); setMergeResults([]); }}
                          className="px-1 py-1 text-gray-300 hover:text-purple-500 text-xs hidden group-hover/kp:block"
                          title="合并到其他知识点"
                        >⇄</button>
                        <button
                          onClick={() => startEditKp(kp)}
                          className="px-1 py-1 text-gray-300 hover:text-blue-500 text-xs hidden group-hover/kp:block"
                          title="改名 / 移动章节"
                        >✏️</button>
                        <button
                          onClick={() => handleDeleteKp(kp)}
                          disabled={deletingId === kp.id}
                          className="px-1.5 py-1 text-gray-300 hover:text-red-500 text-xs font-bold hidden group-hover/kp:block"
                          title="删除知识点"
                        >{deletingId === kp.id ? "…" : "×"}</button>
                      </div>
                    );
                  })}

                  {/* 章内添加知识点 */}
                  {addingKpChapter === ch.id ? (
                    <div className="flex gap-1 pl-7 pr-2 py-1.5">
                      <input
                        type="text"
                        value={newKpName}
                        onChange={(e) => setNewKpName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") handleAddKp(ch.id); }}
                        placeholder="输入知识点名称"
                        className="flex-1 border rounded px-2 py-1 text-xs bg-white"
                        autoFocus
                      />
                      <button
                        onClick={() => handleAddKp(ch.id)}
                        disabled={savingKp || !newKpName.trim()}
                        className="px-2 py-1 bg-blue-500 text-white text-xs rounded hover:bg-blue-600 disabled:bg-gray-300"
                      >
                        {savingKp ? "…" : "✓"}
                      </button>
                      <button
                        onClick={() => { setAddingKpChapter(null); setNewKpName(""); }}
                        className="px-2 py-1 text-gray-400 text-xs"
                      >×</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => { setAddingKpChapter(ch.id); setNewKpName(""); }}
                      className="w-full text-left pl-7 pr-2 py-1 text-[11px] text-blue-400 hover:text-blue-600 transition-colors"
                    >
                      + 添加知识点
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {selectedTextbookId && (
          <button
            onClick={handleAddChapter}
            className="w-full text-left px-3 py-2 text-xs text-blue-500 hover:bg-blue-50 transition-colors"
          >
            + 新增章节
          </button>
        )}
      </div>

      {/* 合并知识点弹窗 */}
      {mergeSource && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={() => setMergeSource(null)}>
          <div className="bg-white rounded-xl p-5 w-[420px] max-w-[92vw]" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-800 mb-1">合并知识点</h3>
            <p className="text-xs text-gray-500 mb-3">
              把「<span className="text-purple-600 font-medium">{mergeSource.name}</span>」（{mergeSource._count?.problems ?? 0} 题）并入另一个知识点，源标签删除。
            </p>
            <input
              type="text"
              value={mergeQuery}
              onChange={(e) => searchMergeTargets(e.target.value, mergeSource.id)}
              placeholder="搜索目标知识点…"
              className="w-full border rounded-lg px-3 py-2 text-sm mb-2"
              autoFocus
            />
            <div className="max-h-60 overflow-y-auto border rounded-lg">
              {mergeResults.length === 0 ? (
                <p className="text-xs text-gray-400 p-3 text-center">{mergeQuery.trim() ? "没有匹配的知识点" : "输入关键词搜索目标"}</p>
              ) : (
                mergeResults.map((kp) => (
                  <button
                    key={kp.id}
                    onClick={() => handleMerge(kp)}
                    disabled={merging}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-purple-50 border-b last:border-b-0 disabled:opacity-50"
                  >
                    <span className="text-gray-800">{kp.name}</span>
                    {kp._count && <span className="ml-1.5 text-[10px] text-gray-400 bg-gray-100 rounded-full px-1.5 py-0.5">{kp._count.problems}题</span>}
                    {kp.chapter && <span className="block text-[11px] text-gray-400 mt-0.5">{kp.chapter.title}</span>}
                  </button>
                ))
              )}
            </div>
            <div className="flex justify-end mt-3">
              <button onClick={() => setMergeSource(null)} className="px-4 py-2 border rounded-lg text-sm text-gray-600 hover:bg-gray-50">
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
