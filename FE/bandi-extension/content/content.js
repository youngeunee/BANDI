if (!window.__bandiContentLoaded) {
  window.__bandiContentLoaded = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type !== 'GET_TRACK_INFO') return;

    const info = extractTrackInfo();
    console.log('[Bandi] 곡 정보 추출:', info);
    sendResponse(info);
  });
}

function extractTrackInfo() {
  return {
    title: extractTitle(),
    artist: extractArtist(),
  };
}

function extractTitle() {
  const isYouTubeMusic = location.hostname === 'music.youtube.com';

  if (isYouTubeMusic) {
    // YouTube Music 선택자 후보
    const selectors = [
      '.title.ytmusic-player-bar',
      'yt-formatted-string.title.ytmusic-player-bar',
      'ytmusic-player-bar .title',
      '.content-info-wrapper .title',
      '[class*="player-bar"] .title',
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el?.textContent?.trim()) return el.textContent.trim();
    }
    const docTitle = document.title;
    if (docTitle && docTitle !== 'YouTube Music') {
      return docTitle.replace(' - YouTube Music', '').trim();
    }
  } else {
    // YouTube 선택자 후보
    const selectors = [
      '.ytp-title-link',
      '#above-the-fold #title h1 yt-formatted-string',
      'h1.ytd-watch-metadata yt-formatted-string',
      '#title h1',
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el?.textContent?.trim()) return el.textContent.trim();
    }
    const docTitle = document.title;
    if (docTitle && docTitle !== 'YouTube') {
      return docTitle.replace(' - YouTube', '').trim();
    }
  }

  return '';
}

function extractArtist() {
  const isYouTubeMusic = location.hostname === 'music.youtube.com';

  if (isYouTubeMusic) {
    // YouTube Music 선택자 후보
    const selectors = [
      '.subtitle.ytmusic-player-bar yt-formatted-string a',
      '.subtitle.ytmusic-player-bar a',
      'yt-formatted-string.subtitle.ytmusic-player-bar a',
      'ytmusic-player-bar .subtitle a',
      '.content-info-wrapper .subtitle a',
      '.subtitle.ytmusic-player-bar',
      'ytmusic-player-bar .subtitle',
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el?.textContent?.trim()) return el.textContent.trim();
    }
  } else {
    // YouTube 선택자 후보 (채널명을 아티스트로 사용)
    const selectors = [
      '#top-row ytd-channel-name #channel-name a',
      '#channel-name a',
      'ytd-channel-name yt-formatted-string a',
      '#owner #channel-name a',
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el?.textContent?.trim()) return el.textContent.trim();
    }
  }

  return '';
}
