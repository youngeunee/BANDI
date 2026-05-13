"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  LayoutGrid,
  Plus,
  Music2,
  Search,
  Settings,
  Star,
} from "lucide-react";

import { sheetViewerPath, type SheetListItem } from "@/shared/model/mock-sheet-library";

import bandiLogo from "@/mock/IMG_6740.png";

import { PRODUCING_SHEET_PATH, SHEET_LIBRARY_COPY } from "./main-page.constants";
import styles from "./MainPage.module.css";

export type MainPageProps = {
  sheets: SheetListItem[];
};

export function MainPage({ sheets }: MainPageProps) {
  const router = useRouter();
  const dialogTitleId = useId();
  const [activeTab, setActiveTab] = useState<"documents" | "search" | "favorites">("documents");
  const [sortBy, setSortBy] = useState<"date" | "title">("date");
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  /** 디스크 목록은 그대로 두고, 이 세션에서만 목록에서 제외 */
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [favoritedIds, setFavoritedIds] = useState<Set<string>>(
    () => new Set(sheets.filter((s) => s.favorited).map((s) => s.id)),
  );

  const visibleSheets = useMemo(
    () => sheets.filter((s) => !removedIds.has(s.id)),
    [sheets, removedIds],
  );

  const isFavorited = useCallback((id: string) => favoritedIds.has(id), [favoritedIds]);

  const toggleFavorite = useCallback((id: string) => {
    setFavoritedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const listForView = useMemo(() => {
    if (activeTab === "documents") {
      return visibleSheets;
    }
    if (activeTab === "favorites") {
      return visibleSheets.filter((s) => favoritedIds.has(s.id) || s.favorited);
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return visibleSheets;
    }
    return visibleSheets.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.typeLabel.toLowerCase().includes(q) ||
        s.updatedAtLabel.toLowerCase().includes(q),
    );
  }, [activeTab, visibleSheets, searchQuery, favoritedIds]);

  const sortedListForView = useMemo(() => {
    const next = [...listForView];
    if (sortBy === "date") {
      next.sort((a, b) => b.updatedAt - a.updatedAt);
    } else {
      next.sort((a, b) => a.title.localeCompare(b.title, "ko", { sensitivity: "base" }));
    }
    return next;
  }, [listForView, sortBy]);

  const validIdSet = useMemo(
    () => new Set(listForView.map((s) => s.id)),
    [listForView],
  );

  const effectiveSelected = useMemo(() => {
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (validIdSet.has(id)) {
        next.add(id);
      }
    }
    return next;
  }, [selectedIds, validIdSet]);

  const selectedCount = effectiveSelected.size;

  const toggleSelectMode = useCallback(() => {
    setSelectMode((prev) => {
      if (prev) {
        setSelectedIds(new Set());
      }
      return !prev;
    });
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) {
        n.delete(id);
      } else {
        n.add(id);
      }
      return n;
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(sortedListForView.map((s) => s.id)));
  }, [sortedListForView]);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const deleteSelected = useCallback(() => {
    if (effectiveSelected.size === 0) {
      return;
    }
    const ids = [...effectiveSelected];
    setRemovedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        next.add(id);
      }
      return next;
    });
    setSelectedIds(new Set());
  }, [effectiveSelected]);

  const closeModal = useCallback(() => {
    setUrlModalOpen(false);
  }, []);

  const openModal = useCallback(() => {
    setUrlModalOpen(true);
  }, []);

  const submitUrl = useCallback(() => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      return;
    }
    if (!URL.canParse(trimmed)) {
      return;
    }
    router.push(`${PRODUCING_SHEET_PATH}?url=${encodeURIComponent(trimmed)}`);
    setUrlInput("");
    setUrlModalOpen(false);
  }, [router, urlInput]);

  useEffect(() => {
    if (!urlModalOpen) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeModal();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [urlModalOpen, closeModal]);

  const urlLooksValid = (() => {
    const t = urlInput.trim();
    if (!t) {
      return false;
    }
    return URL.canParse(t);
  })();

  return (
    <div className={styles.root}>
      <header className={styles.topBar}>
        <div className={styles.topBarStart}>
          <Link href="/" className={styles.logoLink} aria-label="BANDI 홈">
            <Image src={bandiLogo} alt="BANDI" priority className={styles.logoImg} />
          </Link>
        </div>
        <h1 className={styles.pageTitle}>{SHEET_LIBRARY_COPY.title}</h1>
        <div className={styles.topActions}>
          <button
            type="button"
            className={`${styles.iconBtn} ${selectMode ? styles.iconBtnActive : ""}`}
            aria-label={selectMode ? "선택 종료" : "악보 여러 개 선택"}
            aria-pressed={selectMode}
            onClick={toggleSelectMode}
          >
            <CheckCircle2 size={22} strokeWidth={selectMode ? 2.25 : 1.75} aria-hidden />
          </button>
          <Link href="/login" className={styles.iconBtn} aria-label="계정 및 로그인">
            <Settings size={22} strokeWidth={1.75} aria-hidden />
          </Link>
        </div>
      </header>

      {selectMode && visibleSheets.length > 0 ? (
        <div className={styles.toolbar}>
          <div className={styles.selectTools}>
            <span className={styles.selectCount}>{selectedCount}개 선택</span>
            <div className={styles.selectToolRow}>
              <button type="button" className={styles.selectToolBtn} onClick={selectAll}>
                전체 선택
              </button>
              <button type="button" className={styles.selectToolBtn} onClick={clearSelection}>
                선택 해제
              </button>
              <button
                type="button"
                className={styles.selectDeleteBtn}
                disabled={selectedCount === 0}
                onClick={deleteSelected}
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {sheets.length > 0 && visibleSheets.length > 0 ? (
        <div className={styles.sortRow}>
          <div
            className={styles.sortToggle}
            role="group"
            aria-label={`${SHEET_LIBRARY_COPY.sortByDate} 또는 ${SHEET_LIBRARY_COPY.sortByTitle} 순`}
          >
            <button
              type="button"
              className={sortBy === "date" ? styles.sortBtnActive : styles.sortBtn}
              aria-pressed={sortBy === "date"}
              onClick={() => setSortBy("date")}
            >
              {SHEET_LIBRARY_COPY.sortByDate}
            </button>
            <button
              type="button"
              className={sortBy === "title" ? styles.sortBtnActive : styles.sortBtn}
              aria-pressed={sortBy === "title"}
              onClick={() => setSortBy("title")}
            >
              {SHEET_LIBRARY_COPY.sortByTitle}
            </button>
          </div>
        </div>
      ) : null}

      <main className={styles.main}>
        {activeTab === "search" ? (
          <div className={styles.searchBar}>
            <Search size={18} strokeWidth={2} aria-hidden />
            <input
              type="search"
              className={styles.searchField}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={SHEET_LIBRARY_COPY.searchPlaceholder}
              enterKeyHint="search"
              aria-label={SHEET_LIBRARY_COPY.searchPlaceholder}
            />
          </div>
        ) : null}

        {sheets.length === 0 ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>표시할 PDF가 없습니다</p>
            <p className={styles.emptyDesc}>
              <code className={styles.emptyCode}>src/mock</code> 폴더에{" "}
              <code className={styles.emptyCode}>.pdf</code> 파일을 넣으면 여기에 나타납니다.
            </p>
            <p className={styles.emptyFabHint}>우측 하단 버튼에서 URL을 입력해 새 악보를 만들 수 있어요.</p>
          </div>
        ) : visibleSheets.length === 0 ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>{SHEET_LIBRARY_COPY.emptyHiddenTitle}</p>
            <p className={styles.emptyDesc}>{SHEET_LIBRARY_COPY.emptyHiddenDesc}</p>
          </div>
        ) : listForView.length === 0 ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>
              {activeTab === "favorites"
                ? SHEET_LIBRARY_COPY.emptyFavorites
                : activeTab === "search"
                  ? SHEET_LIBRARY_COPY.emptySearchNoMatch
                  : SHEET_LIBRARY_COPY.emptyHiddenTitle}
            </p>
            <p className={styles.emptyDesc}>
              {activeTab === "favorites"
                ? SHEET_LIBRARY_COPY.emptyFavoritesDesc
                : activeTab === "search"
                  ? SHEET_LIBRARY_COPY.emptySearchNoMatchDesc
                  : SHEET_LIBRARY_COPY.emptyHiddenDesc}
            </p>
          </div>
        ) : (
          <ul className={styles.grid}>
            {sortedListForView.map((item) => {
              const selected = effectiveSelected.has(item.id);
              const favorited = isFavorited(item.id) || item.favorited;
              const thumbBlock = (
                <div className={styles.thumb}>
                  {!selectMode ? (
                    <button
                      type="button"
                      className={`${styles.bookmarkBtn} ${favorited ? styles.bookmarkBtnActive : ""}`}
                      aria-pressed={favorited}
                      aria-label={favorited ? "즐겨찾기 해제" : "즐겨찾기 추가"}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleFavorite(item.id);
                      }}
                    >
                      <Star
                        size={16}
                        className={styles.bookmarkIcon}
                        fill={favorited ? "currentColor" : "none"}
                        strokeWidth={favorited ? 0 : 1.75}
                        aria-hidden
                      />
                    </button>
                  ) : null}
                  <div className={styles.thumbInner}>
                    <Music2 size={28} strokeWidth={1.25} className={styles.thumbIcon} aria-hidden />
                  </div>
                </div>
              );

              return (
                <li key={item.id} className={styles.gridCell}>
                  <article
                    className={`${styles.card} ${selectMode ? styles.itemInSelectMode : ""} ${selectMode && selected ? styles.itemSelected : ""}`}
                  >
                    {selectMode ? (
                      <label className={styles.selectCorner}>
                        <input
                          type="checkbox"
                          className={styles.selectNative}
                          checked={selected}
                          onChange={() => toggleSelect(item.id)}
                          aria-label={`${item.title} 선택`}
                        />
                      </label>
                    ) : null}
                    {selectMode ? (
                      <button
                        type="button"
                        className={styles.thumbLink}
                        onClick={() => toggleSelect(item.id)}
                        aria-pressed={selected}
                        aria-label={`${item.title} 선택`}
                      >
                        {thumbBlock}
                      </button>
                    ) : (
                      <Link href={sheetViewerPath(item.id)} className={styles.thumbLink} aria-label={`${item.title} 열기`}>
                        {thumbBlock}
                      </Link>
                    )}
                    <div className={styles.meta}>
                      <div className={styles.titleRow}>
                        {selectMode ? (
                          <button
                            type="button"
                            className={styles.itemTitleAsBtn}
                            onClick={() => toggleSelect(item.id)}
                            aria-pressed={selected}
                          >
                            {item.title}
                          </button>
                        ) : (
                          <Link href={sheetViewerPath(item.id)} className={styles.itemTitle}>
                            {item.title}
                          </Link>
                        )}
                        {!selectMode ? (
                          <button type="button" className={styles.menuBtn} aria-label={`${item.title} 메뉴`}>
                            <ChevronDown size={18} strokeWidth={2} aria-hidden />
                          </button>
                        ) : null}
                      </div>
                      <p className={styles.timestamp}>{item.updatedAtLabel}</p>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      {!selectMode ? (
        <button
          type="button"
          className={styles.fab}
          onClick={openModal}
          aria-haspopup="dialog"
          aria-expanded={urlModalOpen}
          aria-controls={urlModalOpen ? "sheet-url-dialog" : undefined}
          title="URL로 새 악보 만들기"
          aria-label="+ 새로운 악보 추가"
        >
          <Plus size={16} strokeWidth={2} aria-hidden />
          <span className={styles.fabLabel}>새로운 악보 추가</span>
        </button>
      ) : null}

      {urlModalOpen ? (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onClick={closeModal}
        >
          <div
            id="sheet-url-dialog"
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={dialogTitleId} className={styles.modalTitle}>
              URL로 악보 새롭게 생성
            </h2>
            <p className={styles.modalHint}>
              YouTube 영상 링크를 입력하세요.
            </p>
            <input
              className={styles.urlInput}
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="https://www.youtube.com/watch?v=…"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <div className={styles.modalActions}>
              <button type="button" className={styles.modalBtnGhost} onClick={closeModal}>
                취소
              </button>
              <button type="button" className={styles.modalBtnPrimary} disabled={!urlLooksValid} onClick={submitUrl}>
                악보 생성
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <nav className={styles.tabBar} aria-label="하단 메뉴">
        <button
          type="button"
          className={activeTab === "documents" ? styles.tabActive : styles.tab}
          onClick={() => setActiveTab("documents")}
        >
          <LayoutGrid size={22} strokeWidth={activeTab === "documents" ? 2.25 : 1.75} />
          <span>{SHEET_LIBRARY_COPY.tabDocuments}</span>
        </button>
        <button
          type="button"
          className={activeTab === "search" ? styles.tabActive : styles.tab}
          onClick={() => setActiveTab("search")}
        >
          <Search size={22} strokeWidth={activeTab === "search" ? 2.25 : 1.75} />
          <span>{SHEET_LIBRARY_COPY.tabSearch}</span>
        </button>
        <button
          type="button"
          className={activeTab === "favorites" ? styles.tabActive : styles.tab}
          onClick={() => setActiveTab("favorites")}
        >
          <Star size={22} strokeWidth={activeTab === "favorites" ? 2.25 : 1.75} />
          <span>{SHEET_LIBRARY_COPY.tabFavorites}</span>
        </button>
      </nav>
    </div>
  );
}
