export const SHEET_LIBRARY_COPY = {
  title: "내 악보",
  tabDocuments: "문서",
  tabSearch: "검색",
  tabFavorites: "즐겨찾기",
  listLoading: "목록을 불러오는 중…",
  emptyRemoteTitle: "저장된 악보가 없어요",
  emptyRemoteDesc: "새 악보를 만들면 여기에 저장된 목록이 나타납니다.",
  emptyNoTokenTitle: "로그인이 필요해요",
  emptyNoTokenDesc: "계정으로 로그인하면 서버에 저장된 내 악보를 불러옵니다.",
  emptyNoApiBaseTitle: "악보 서버 주소가 필요해요",
  emptyNoApiBaseDesc: "배포 환경에서 BASE_URL 또는 API_BASE_URL을 설정해 주세요. 로컬만 쓸 때는 NEXT_PUBLIC_API_BASE_URL에 API 오리진을 넣을 수 있어요.",
  emptyHiddenTitle: "표시할 악보가 없습니다",
  emptyHiddenDesc:
    "목록에서 삭제한 항목은 이 세션에서만 숨겨집니다. 서버에 반영되지 않으며, 새로고침하면 다시 나타납니다.",
  searchPlaceholder: "제목·파일명으로 검색",
  emptySearchNoMatch: "일치하는 악보가 없어요",
  emptyFavorites: "즐겨찾기한 악보가 없어요",
  emptyFavoritesDesc: "문서 목록에서 즐겨찾기가 있는 항목만 여기에 모입니다.",
  emptySearchNoMatchDesc: "제목·파일명·형식에 포함된 글자로 찾습니다. 다른 검색어를 입력해 보세요.",
  sortByDate: "날짜",
  sortByTitle: "제목",
} as const;

/** 악보 생성(업로드) 화면 */
export const PRODUCING_SHEET_PATH = "/producing-music-sheet" as const;
