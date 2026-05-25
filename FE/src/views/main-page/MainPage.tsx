"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  Folder,
  History,
  LayoutGrid,
  Moon,
  Pencil,
  Plus,
  Link2,
  Music2,
  Search,
  Settings,
  Star,
  Sun,
  Upload,
} from "lucide-react";

import { useTheme } from "@/shared/lib/theme/useTheme";

import {
  extractYoutubeVideoId,
  folderSourceHref,
  groupSheetsBySourceUrl,
  type SheetListGroup,
} from "@/features/my-scores/model/groupSheetsBySourceUrl";
import {
  collectPartTypeFilterOptions,
  filterSheetsByPartType,
  type PartTypeFilterKey,
} from "@/features/my-scores/model/sheetInstrument";
import { FolderYoutubePlayer } from "./FolderYoutubePlayer";
import { InstrumentFilterDropdown } from "./InstrumentFilterDropdown";
import { useMyScoresSheetList } from "@/features/my-scores/model/useMyScoresSheetList";
import { PWA_INSTRUMENT_STORAGE_KEY } from "@/shared/config/attendance-routes";
import { sheetViewerPath, type SheetListItem } from "@/shared/model/mock-sheet-library";
import { useSheetMusicGeneration } from "@/features/sheet-music-generation/model/useSheetMusicGeneration";
import { UploadSection } from "@/shared/ui/upload-section";

import bandiLogo from "@/mock/IMG_6740.png";
import duckBand from "@/image/band.png";
import duckBass from "@/image/bass.png";
import duckDrum from "@/image/drum.png";
import duckGuitar from "@/image/guitar.png";
import duckMelody from "@/image/melody.png";
import duckPiano from "@/image/piano.png";

import { resolveSheetPartTypeKey } from "@/features/my-scores/model/sheetInstrument";
import {
  PRODUCING_SHEET_PATH,
  SHEET_LIBRARY_COPY,
} from "./main-page.constants";
import styles from "./MainPage.module.css";

const DUCK_IMAGES: Record<string, typeof duckMelody> = {
  DRUMS: duckDrum,
  BASS: duckBass,
  GUITAR1: duckGuitar,
  GUITAR2: duckGuitar,
  PIANO: duckPiano,
  FULL_SCORE: duckBand,
};

export type MainPageProps = {
  /** 서버 `BASE_URL`(`getBasicUrl`) — 브라우저에서 내 악보 API 호출 시 사용 */
  apiBaseUrl?: string | null;
};

export function MainPage({ apiBaseUrl }: MainPageProps) {
  const { theme, toggleTheme } = useTheme();
  const { sheets, isListLoading, noFetchReason, remoteLoadError, toggleFavorite } =
    useMyScoresSheetList(apiBaseUrl);
  const router = useRouter();
  const searchParams = useSearchParams();
  const dialogTitleId = useId();
  const { reset, isLoading, errorMessage, status, submitWithFile } =
    useSheetMusicGeneration();
  const [activeTab, setActiveTab] = useState<"documents" | "search" | "favorites">("documents");
  const [sortBy, setSortBy] = useState<"date" | "title">("date");
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [sheetModalSource, setSheetModalSource] = useState<"youtube" | "file">("youtube");
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  /** 디스크 목록은 그대로 두고, 이 세션에서만 목록에서 제외 */
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [openFolderKey, setOpenFolderKey] = useState<string | null>(null);
  const [instrumentFilter, setInstrumentFilter] = useState<PartTypeFilterKey>("ALL");

  const visibleSheets = useMemo(
    () => sheets.filter((s) => !removedIds.has(s.id)),
    [sheets, removedIds],
  );

  const listForView = useMemo(() => {
    if (activeTab === "documents") {
      return visibleSheets;
    }
    if (activeTab === "favorites") {
      return visibleSheets.filter((s) => s.favorited);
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
        s.updatedAtLabel.toLowerCase().includes(q) ||
        s.sourceUrl.toLowerCase().includes(q),
    );
  }, [activeTab, visibleSheets, searchQuery]);

  const sortedListForView = useMemo(() => {
    const next = [...listForView];
    if (sortBy === "date") {
      next.sort((a, b) => b.updatedAt - a.updatedAt);
    } else {
      next.sort((a, b) => a.title.localeCompare(b.title, "ko", { sensitivity: "base" }));
    }
    return next;
  }, [listForView, sortBy]);

  const instrumentFilterOptions = useMemo(
    () => collectPartTypeFilterOptions(sortedListForView),
    [sortedListForView],
  );

  const filteredListForView = useMemo(
    () => filterSheetsByPartType(sortedListForView, instrumentFilter),
    [sortedListForView, instrumentFilter],
  );

  const groupedListForView = useMemo(
    () => groupSheetsBySourceUrl(filteredListForView),
    [filteredListForView],
  );

  const openFolderGroup = useMemo((): Extract<SheetListGroup, { kind: "folder" }> | null => {
    if (openFolderKey == null) {
      return null;
    }
    for (const group of groupedListForView) {
      if (group.kind === "folder" && group.groupKey === openFolderKey) {
        return group;
      }
    }
    return null;
  }, [groupedListForView, openFolderKey]);

  const folderSourceLinkUrl = useMemo(
    () => (openFolderGroup ? folderSourceHref(openFolderGroup.sourceUrl) : null),
    [openFolderGroup],
  );

  const folderYoutubeVideoId = useMemo(
    () => (openFolderGroup ? extractYoutubeVideoId(openFolderGroup.sourceUrl) : null),
    [openFolderGroup],
  );

  useEffect(() => {
    setOpenFolderKey(null);
  }, [activeTab, searchQuery, instrumentFilter]);

  useEffect(() => {
    if (instrumentFilter === "ALL") {
      return;
    }
    const stillValid = instrumentFilterOptions.some((opt) => opt.key === instrumentFilter);
    if (!stillValid) {
      setInstrumentFilter("ALL");
    }
  }, [instrumentFilter, instrumentFilterOptions]);

  /** PWA 시작 → AI 악기 인식 결과로 필터 적용 */
  useEffect(() => {
    const fromQuery = searchParams.get("instrument")?.trim().toUpperCase();
    let fromStorage: string | null = null;
    try {
      fromStorage = window.localStorage.getItem(PWA_INSTRUMENT_STORAGE_KEY)?.trim().toUpperCase() ?? null;
    } catch {
      /* ignore */
    }
    const key = (fromQuery || fromStorage) as PartTypeFilterKey;
    if (!key || key === "ALL") return;
    setInstrumentFilter(key);
  }, [searchParams]);

  useEffect(() => {
    if (openFolderKey != null && openFolderGroup == null) {
      setOpenFolderKey(null);
    }
  }, [openFolderKey, openFolderGroup]);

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
    if (openFolderGroup) {
      setSelectedIds(new Set(openFolderGroup.sheets.map((s) => s.id)));
      return;
    }
    setSelectedIds(new Set(filteredListForView.map((s) => s.id)));
  }, [openFolderGroup, filteredListForView]);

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

  const closeSheetModal = useCallback(() => {
    reset();
    setUrlInput("");
    setSheetModalOpen(false);
  }, [reset]);

  const openSheetModal = useCallback((source: "youtube" | "file") => {
    setAddMenuOpen(false);
    setSheetModalSource(source);
    setSheetModalOpen(true);
  }, []);

  const toggleAddMenu = useCallback(() => {
    setAddMenuOpen((prev) => !prev);
  }, []);

  const submitUrl = useCallback(() => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      return;
    }
    if (!URL.canParse(trimmed)) {
      return;
    }
    router.push(`${PRODUCING_SHEET_PATH}?url=${encodeURIComponent(new URL(trimmed).href)}`);
    setUrlInput("");
    setSheetModalOpen(false);
  }, [router, urlInput]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const handoffUrl = params.get("url")?.trim();
    if (!handoffUrl || !URL.canParse(handoffUrl)) {
      return;
    }
    const handoffTitle = params.get("title")?.trim();
    const next = new URLSearchParams({ url: new URL(handoffUrl).href });
    if (handoffTitle) {
      next.set("title", handoffTitle);
    }
    router.replace(`${PRODUCING_SHEET_PATH}?${next.toString()}`);
  }, [router]);

  useEffect(() => {
    if (!sheetModalOpen && !addMenuOpen && !selectMode) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") {
        return;
      }
      if (sheetModalOpen) {
        closeSheetModal();
        return;
      }
      if (selectMode) {
        setSelectMode(false);
        setSelectedIds(new Set());
        return;
      }
      if (openFolderKey != null) {
        setOpenFolderKey(null);
        return;
      }
      setAddMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetModalOpen, addMenuOpen, selectMode, closeSheetModal, openFolderKey]);

  const scrollToSheetLibrary = useCallback(() => {
    document.getElementById("sheet-library")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const closeFolder = useCallback(() => {
    setOpenFolderKey(null);
  }, []);

  const renderSheetCard = useCallback(
    (item: SheetListItem) => {
      const selected = effectiveSelected.has(item.id);
      const thumbBlock = (
        <div className={styles.thumb}>
          {!selectMode ? (
            <button
              type="button"
              className={`${styles.favBtn} ${item.favorited ? styles.favBtnActive : ""}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void toggleFavorite(item.id);
              }}
              aria-label={item.favorited ? "즐겨찾기 해제" : "즐겨찾기에 추가"}
              aria-pressed={Boolean(item.favorited)}
            >
              <Star
                size={16}
                className={styles.favStar}
                fill={item.favorited ? "currentColor" : "none"}
                strokeWidth={item.favorited ? 0 : 2}
                aria-hidden
              />
            </button>
          ) : null}
          {theme === "duck" ? (
            <Image
              src={DUCK_IMAGES[resolveSheetPartTypeKey(item) ?? ""] ?? duckMelody}
              alt={item.typeLabel ?? "악보"}
              className={styles.thumbDuckImg}
              fill
              sizes="200px"
            />
          ) : (
            <div className={styles.thumbInner}>
              <Music2 size={28} strokeWidth={1.25} className={styles.thumbIcon} aria-hidden />
            </div>
          )}
          {item.typeLabel ? (
            <span
              className={styles.instrumentTag}
              title={item.typeLabel}
            >
              {item.typeLabel}
            </span>
          ) : null}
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
    },
    [effectiveSelected, selectMode, styles, theme, toggleFavorite, toggleSelect],
  );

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
          {openFolderGroup ? (
            <button
              type="button"
              className={styles.topBarBackBtn}
              onClick={closeFolder}
              aria-label={SHEET_LIBRARY_COPY.folderBack}
            >
              <ChevronLeft size={20} strokeWidth={2} aria-hidden />
              <span>{SHEET_LIBRARY_COPY.folderBack}</span>
            </button>
          ) : (
            <Link href="/" className={styles.logoLink} aria-label="BANDI 홈">
              <Image src={bandiLogo} alt="BANDI" priority className={styles.logoImg} />
            </Link>
          )}
        </div>
        <h1 className={styles.pageTitle}>
          {openFolderGroup ? openFolderGroup.folderTitle : SHEET_LIBRARY_COPY.title}
        </h1>
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={
              theme === "dark" ? "다크 모드 (클릭 시 라이트)" :
              theme === "light" ? "라이트 모드 (클릭 시 오리)" : "오리 모드 (클릭 시 다크)"
            }
            onClick={toggleTheme}
          >
            {theme === "dark" ? (
              <Moon size={22} strokeWidth={1.75} aria-hidden />
            ) : theme === "light" ? (
              <Sun size={22} strokeWidth={1.75} aria-hidden />
            ) : (
              <span style={{ fontSize: "1.15rem", lineHeight: 1 }} aria-hidden>🦆</span>
            )}
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="악보 목록으로 이동"
            onClick={scrollToSheetLibrary}
          >
            <History size={22} strokeWidth={1.75} aria-hidden />
          </button>
          {isListLoading || sheets.length === 0 ? null : (
            <button
              type="button"
              className={`${styles.iconBtn} ${selectMode ? styles.iconBtnActive : ""}`}
              aria-pressed={selectMode}
              aria-label={selectMode ? "편집 완료" : "목록 편집"}
              onClick={toggleSelectMode}
            >
              <Pencil size={22} strokeWidth={1.75} aria-hidden />
            </button>
          )}
          <Link href="/login" className={styles.iconBtn} aria-label="계정 및 로그인">
            <Settings size={22} strokeWidth={1.75} aria-hidden />
          </Link>
        </div>
      </header>

      {remoteLoadError ? (
        <div className={styles.apiHint} role="alert">
          {remoteLoadError}
        </div>
      ) : null}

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

      {!isListLoading && visibleSheets.length > 0 ? (
        <div className={styles.sortRow}>
          <div className={styles.sortRowTop}>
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
            <div className={styles.sortRowFilter}>
              <InstrumentFilterDropdown
                value={instrumentFilter}
                options={instrumentFilterOptions}
                onChange={setInstrumentFilter}
              />
            </div>
          </div>
        </div>
      ) : null}

      <main className={styles.main}>
        <div id="sheet-library">
        {activeTab === "search" && !isListLoading && sheets.length > 0 ? (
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

        {isListLoading ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>{SHEET_LIBRARY_COPY.listLoading}</p>
          </div>
        ) : noFetchReason === "no_api_base" ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>{SHEET_LIBRARY_COPY.emptyNoApiBaseTitle}</p>
            <p className={styles.emptyDesc}>{SHEET_LIBRARY_COPY.emptyNoApiBaseDesc}</p>
          </div>
        ) : noFetchReason === "no_token" ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>{SHEET_LIBRARY_COPY.emptyNoTokenTitle}</p>
            <p className={styles.emptyDesc}>{SHEET_LIBRARY_COPY.emptyNoTokenDesc}</p>
            <p className={styles.emptyFabHint}>
              <Link href="/login" className={styles.emptyInlineLink}>
                로그인하러 가기
              </Link>
            </p>
          </div>
        ) : remoteLoadError ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>목록을 불러오지 못했어요</p>
            <p className={styles.emptyDesc}>위 안내를 확인하거나 잠시 후 다시 시도해 주세요.</p>
          </div>
        ) : sheets.length === 0 ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>{SHEET_LIBRARY_COPY.emptyRemoteTitle}</p>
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
        ) : filteredListForView.length === 0 ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>{SHEET_LIBRARY_COPY.emptyInstrumentFilter}</p>
            <p className={styles.emptyDesc}>{SHEET_LIBRARY_COPY.emptyInstrumentFilterDesc}</p>
          </div>
        ) : openFolderGroup ? (
          <div className={styles.folderInterior}>
            {!folderYoutubeVideoId && openFolderGroup.folderHint ? (
              <div className={styles.folderMetaRow}>
                <span className={styles.folderInteriorHint}>{openFolderGroup.folderHint}</span>
                <span className={styles.folderInteriorCount}>
                  {SHEET_LIBRARY_COPY.folderItemCount(openFolderGroup.sheets.length)}
                </span>
              </div>
            ) : null}
            {folderYoutubeVideoId && folderSourceLinkUrl ? (
              <div className={styles.folderVideoBlock}>
                <FolderYoutubePlayer
                  videoId={folderYoutubeVideoId}
                  youtubeUrl={folderSourceLinkUrl}
                  title={openFolderGroup.folderTitle}
                >
                  <span className={styles.folderInteriorCount}>
                    {SHEET_LIBRARY_COPY.folderItemCount(openFolderGroup.sheets.length)}
                  </span>
                </FolderYoutubePlayer>
              </div>
            ) : (
              <div className={styles.folderMetaRow}>
                <span className={styles.folderInteriorCount}>
                  {SHEET_LIBRARY_COPY.folderItemCount(openFolderGroup.sheets.length)}
                </span>
              </div>
            )}
            <ul className={styles.folderGrid}>
              {openFolderGroup.sheets.map((item) => renderSheetCard(item))}
            </ul>
          </div>
        ) : (
          <ul className={styles.folderIconGrid}>
            {groupedListForView.map((group) => {
              if (group.kind === "single") {
                return renderSheetCard(group.sheet);
              }

              return (
                <li key={group.groupKey} className={styles.folderIconCell}>
                  <button
                    type="button"
                    className={styles.folderTile}
                    onClick={() => setOpenFolderKey(group.groupKey)}
                    aria-label={SHEET_LIBRARY_COPY.folderOpen(group.folderTitle)}
                  >
                    <span className={styles.folderTileVisual}>
                      <Folder size={34} strokeWidth={1.5} className={styles.folderTileIcon} aria-hidden />
                      <span className={styles.folderTileBadge}>
                        {SHEET_LIBRARY_COPY.folderItemCount(group.sheets.length)}
                      </span>
                    </span>
                    <span className={styles.folderTileTitle}>{group.folderTitle}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        </div>
      </main>


      {!selectMode ? (
        <>
          {addMenuOpen ? (
            <div
              className={styles.fabRegionBackdrop}
              role="presentation"
              aria-hidden
              onClick={() => setAddMenuOpen(false)}
            />
          ) : null}
          <div className={styles.fabStack}>
            {addMenuOpen ? (
              <div
                id="add-sheet-menu"
                className={styles.addSheetMenu}
                role="menu"
                aria-label="새 악보 추가 방식"
              >
                <button
                  type="button"
                  className={styles.addSheetMenuBtn}
                  role="menuitem"
                  onClick={() => openSheetModal("youtube")}
                >
                  <Link2 size={18} strokeWidth={2} aria-hidden />
                  <span>유튜브 링크</span>
                </button>
                <button
                  type="button"
                  className={styles.addSheetMenuBtn}
                  role="menuitem"
                  onClick={() => openSheetModal("file")}
                >
                  <Upload size={18} strokeWidth={2} aria-hidden />
                  <span>파일 업로드</span>
                </button>
              </div>
            ) : null}
            <button
              type="button"
              className={styles.fab}
              onClick={toggleAddMenu}
              aria-haspopup="menu"
              aria-expanded={addMenuOpen || sheetModalOpen}
              aria-controls={
                addMenuOpen ? "add-sheet-menu" : sheetModalOpen ? "sheet-add-dialog" : undefined
              }
              title="새 악보 추가"
              aria-label="+ 새로운 악보 추가"
            >
              <Plus size={16} strokeWidth={2} aria-hidden />
              <span className={styles.fabLabel}>새로운 악보 추가</span>
            </button>
          </div>
        </>
      ) : null}

      {sheetModalOpen ? (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onClick={closeSheetModal}
        >
          <div
            id="sheet-add-dialog"
            className={`${styles.modal} ${sheetModalSource === "file" ? styles.modalFileOnly : styles.modalAddSheet}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            onClick={(e) => e.stopPropagation()}
          >
            {sheetModalSource === "youtube" ? (
              <>
                <h2 id={dialogTitleId} className={styles.modalTitle}>
                  새 악보 만들기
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
                  <button type="button" className={styles.modalBtnGhost} onClick={closeSheetModal}>
                    취소
                  </button>
                  <button
                    type="button"
                    className={styles.modalBtnPrimary}
                    disabled={!urlLooksValid}
                    onClick={submitUrl}
                  >
                    악보 생성
                  </button>
                </div>
              </>
            ) : (
              <div className={styles.modalFileBody}>
                <h2 id={dialogTitleId} className={styles.modalTitle}>
                  파일 업로드
                </h2>
                <UploadSection
                  disabled={isLoading}
                  onFileChange={(f) => {
                    if (f) {
                      void submitWithFile(f);
                    }
                  }}
                />
                {errorMessage ? (
                  <p className={styles.modalError} role="alert">
                    {errorMessage}
                  </p>
                ) : null}
                {status === "success" ? (
                  <p className={styles.modalSuccess}>요청이 접수되었습니다.</p>
                ) : null}
                <div className={styles.modalActions}>
                  <button type="button" className={styles.modalBtnGhost} onClick={closeSheetModal}>
                    취소
                  </button>
                </div>
              </div>
            )}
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
