/** @typedef {"duck"|"icon"} FlagHubMode */

var BandiExtensionSettings = (function () {
  /** Chrome 팝업·유튜브 패널·허브 UI 공통 배율 */
  const UI_SCALE = 1.25;

  function scalePx(px) {
    return Math.round(px * UI_SCALE);
  }

  const SYNC_KEYS = {
    autoDownloadPdf: "autoDownloadPdf",
    autoUploadSheet: "autoUploadSheet",
    flagHubMode: "flagHubMode",
    apiBaseUrl: "apiBaseUrl",
  };

  const HUB_MODES = {
    DUCK: "duck",
    ICON: "icon",
  };

  const DUCK_HUB_ASSET = "assets/hub-duck.png";
  /** 악보 생성 중 허브 오리 애니메이션 */
  const DUCK_GENERATING_ASSET = "assets/ezgif-7517b9de95fe53f0.gif";
  const ICON_HUB_LOGO_ASSET = "bandi-logo.png";
  const ICON_HUB_FALLBACK_ASSET = "icons/icon48.png";

  function syncDefaults() {
    return {
      [SYNC_KEYS.autoDownloadPdf]: true,
      [SYNC_KEYS.autoUploadSheet]: false,
      [SYNC_KEYS.flagHubMode]: HUB_MODES.DUCK,
    };
  }

  /** @param {unknown} value @returns {FlagHubMode} */
  function normalizeHubMode(value) {
    return value === HUB_MODES.ICON ? HUB_MODES.ICON : HUB_MODES.DUCK;
  }

  return {
    UI_SCALE,
    scalePx,
    SYNC_KEYS,
    HUB_MODES,
    DUCK_HUB_ASSET,
    DUCK_GENERATING_ASSET,
    ICON_HUB_LOGO_ASSET,
    ICON_HUB_FALLBACK_ASSET,
    syncDefaults,
    normalizeHubMode,
  };
})();
