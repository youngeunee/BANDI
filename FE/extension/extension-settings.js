/** @typedef {"duck"|"icon"} FlagHubMode */

var BandiExtensionSettings = (function () {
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
    SYNC_KEYS,
    HUB_MODES,
    DUCK_HUB_ASSET,
    ICON_HUB_LOGO_ASSET,
    ICON_HUB_FALLBACK_ASSET,
    syncDefaults,
    normalizeHubMode,
  };
})();
