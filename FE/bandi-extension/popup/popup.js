// ── DOM 참조 ─────────────────────────────────────────────────────────────────
const trackInfoEl = document.getElementById('trackInfo');
const trackTitleEl = document.getElementById('trackTitle');
const trackArtistEl = document.getElementById('trackArtist');
const statusMessage = document.getElementById('statusMessage');
const transcribeBtn = document.getElementById('transcribeBtn');
const downloadBtn = document.getElementById('downloadBtn');
const viewerBtn = document.getElementById('viewerBtn');

let currentTrack = null;

// ── 초기화 ───────────────────────────────────────────────────────────────────
async function init() {
  const tab = await getCurrentTab();

  if (!tab || !isYouTubeTab(tab.url)) {
    setStatus('YouTube 또는 YouTube Music에서\n곡을 재생한 뒤 실행해 주세요.', 'error');
    transcribeBtn.disabled = true;
    return;
  }

  try {
    currentTrack = await getTrackInfo(tab);
    renderTrackInfo(currentTrack);
    setStatus('채보할 준비가 되었습니다.');
  } catch {
    setStatus('곡 정보를 가져오지 못했습니다.', 'error');
  }
}

// ── 현재 탭 가져오기 ─────────────────────────────────────────────────────────
async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

// ── content.js에서 곡 정보 가져오기 ─────────────────────────────────────────
function getTrackInfo(tab) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tab.id, { type: 'GET_TRACK_INFO' }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response || !response.title) {
        reject(new Error('곡 정보 없음'));
        return;
      }
      resolve({ title: response.title, artist: response.artist, url: tab.url });
    });
  });
}

// ── 채보 요청 (mock) ─────────────────────────────────────────────────────────
async function requestTranscription(_track) {
  // 실제 API 연동 시 이 부분을 교체:
  // const res = await fetch('/api/transcribe', { method: 'POST', body: JSON.stringify(_track) });
  // return await res.json();
  return { jobId: 'mock-job-id' };
}

// ── 진행 상태 시뮬레이션 ─────────────────────────────────────────────────────
async function simulateJobProgress() {
  const steps = [
    { message: '채보 요청 중입니다.', delay: 1500 },
    { message: '음원을 분석하고 있습니다.', delay: 2000 },
    { message: '악보를 생성하고 있습니다.', delay: 2500 },
    { message: '채보가 완료되었습니다.', delay: 0 },
  ];

  for (const step of steps) {
    setStatus(step.message);
    if (step.delay > 0) {
      await sleep(step.delay);
    }
  }
}

// ── PDF 다운로드 (mock) ──────────────────────────────────────────────────────
function downloadPdf(_jobId) {
  alert('PDF 다운로드 기능은 API 연동 후 제공됩니다.');
  // 실제 API 연동 시:
  // chrome.downloads.download({ url: `https://api.bandi.com/jobs/${_jobId}/pdf`, filename: 'sheet.pdf' });
}

// ── Viewer에서 열기 ──────────────────────────────────────────────────────────
function openViewer(jobId) {
  chrome.tabs.create({ url: 'http://localhost:3000' });
}

// ── UI 헬퍼 ─────────────────────────────────────────────────────────────────
function renderTrackInfo(track) {
  trackTitleEl.textContent = track.title || '제목 없음';
  trackArtistEl.textContent = track.artist || '아티스트 정보 없음';
  trackInfoEl.classList.remove('hidden');
}

function setStatus(message, type = '') {
  statusMessage.textContent = message;
  statusMessage.className = 'status' + (type ? ` ${type}` : '');
}

function isYouTubeTab(url) {
  return url?.startsWith('https://music.youtube.com') || url?.startsWith('https://www.youtube.com');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── 이벤트 바인딩 ────────────────────────────────────────────────────────────
transcribeBtn.addEventListener('click', async () => {
  if (!currentTrack) return;

  transcribeBtn.disabled = true;
  downloadBtn.classList.add('hidden');
  viewerBtn.classList.add('hidden');

  try {
    const { jobId } = await requestTranscription(currentTrack);
    await simulateJobProgress();

    setStatus('채보가 완료되었습니다.', 'success');
    downloadBtn.classList.remove('hidden');
    viewerBtn.classList.remove('hidden');

    downloadBtn.onclick = () => downloadPdf(jobId);
    viewerBtn.onclick = () => openViewer(jobId);
  } catch {
    setStatus('채보 요청에 실패했습니다.', 'error');
    transcribeBtn.disabled = false;
  }
});

// ── 시작 ─────────────────────────────────────────────────────────────────────
init();
