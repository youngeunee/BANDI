const API_BASE = 'http://localhost:3000';
const POLL_INTERVAL_MINUTES = 0.5; // 30초마다 폴링

chrome.runtime.onInstalled.addListener(() => {
  console.log('[Bandi] 확장 프로그램이 설치되었습니다.');
});

// ── 팝업으로부터 채보 시작 요청 수신 ──────────────────────────────────────
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'START_ANALYZE') return;

  startAnalyze(message.url)
    .then((jobId) => sendResponse({ success: true, jobId }))
    .catch((err) => sendResponse({ success: false, error: err.message }));

  return true; // 비동기 응답을 위해 필수
});

// ── 채보 시작: API 호출 후 폴링 알람 등록 ────────────────────────────────
async function startAnalyze(url) {
  const res = await fetch(`${API_BASE}/api/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

  if (!res.ok) throw new Error(`서버 오류 (${res.status})`);

  const { jobId } = await res.json();

  // 진행 중인 작업 목록에 저장
  const { jobs = {} } = await chrome.storage.local.get('jobs');
  jobs[jobId] = { url, startedAt: Date.now() };
  await chrome.storage.local.set({ jobs });

  // 주기적 폴링 알람 등록
  chrome.alarms.create(`poll_${jobId}`, {
    delayInMinutes: POLL_INTERVAL_MINUTES,
    periodInMinutes: POLL_INTERVAL_MINUTES,
  });

  return jobId;
}

// ── 알람 발동 시 폴링 ────────────────────────────────────────────────────
chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm.name.startsWith('poll_')) return;
  const jobId = alarm.name.replace('poll_', '');
  pollJobStatus(jobId);
});

async function pollJobStatus(jobId) {
  try {
    const res = await fetch(`${API_BASE}/api/jobs/${jobId}`);
    if (!res.ok) return;

    const { status, downloadUrl, resultId } = await res.json();

    if (status === 'done') {
      await finishJob(jobId);
      showCompleteNotification(jobId, downloadUrl, resultId);
    } else if (status === 'failed') {
      await finishJob(jobId);
      showFailedNotification(jobId);
    }
    // 'queued' | 'processing' 이면 다음 알람까지 대기
  } catch (err) {
    console.error('[Bandi] 폴링 오류:', err);
  }
}

async function finishJob(jobId) {
  chrome.alarms.clear(`poll_${jobId}`);
  const { jobs = {} } = await chrome.storage.local.get('jobs');
  delete jobs[jobId];
  await chrome.storage.local.set({ jobs });
}

// ── 완료 알림 표시 ───────────────────────────────────────────────────────
function showCompleteNotification(jobId, downloadUrl, resultId) {
  // 버튼 클릭 시 참조할 데이터 저장
  chrome.storage.local.set({
    [`notif_${jobId}`]: { downloadUrl, resultId },
  });

  chrome.notifications.create(`complete_${jobId}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('assets/icons/icon48.png'),
    title: 'Bandi - 채보 완료!',
    message: '채보가 완료되었습니다.',
    buttons: [
      { title: '다운로드' },
      { title: '사이트에서 보기' },
    ],
    requireInteraction: true,
  });
}

function showFailedNotification(jobId) {
  chrome.notifications.create(`failed_${jobId}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('assets/icons/icon48.png'),
    title: 'Bandi - 채보 실패',
    message: '처리 중 오류가 발생했습니다. 다시 시도해 주세요.',
  });
}

// ── 알림 버튼 클릭 처리 ──────────────────────────────────────────────────
chrome.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
  if (!notificationId.startsWith('complete_')) return;

  const jobId = notificationId.replace('complete_', '');
  const stored = await chrome.storage.local.get(`notif_${jobId}`);
  const { downloadUrl, resultId } = stored[`notif_${jobId}`] ?? {};

  if (buttonIndex === 0 && downloadUrl) {
    // 다운로드
    chrome.downloads.download({
      url: downloadUrl,
      filename: `bandi_sheet_${jobId}.pdf`,
    });
  } else if (buttonIndex === 1) {
    // 사이트에서 결과 보기
    chrome.tabs.create({ url: `${API_BASE}/results/${resultId ?? jobId}` });
  }

  chrome.notifications.clear(notificationId);
  chrome.storage.local.remove(`notif_${jobId}`);
});
