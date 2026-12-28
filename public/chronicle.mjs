const groups = Object.freeze({
  work: '일·구매', social: '이웃과 대화', move: '이동',
  rest: '식사·휴식·치료', adventure: '탐험·전투', waiting: '다음 행동 준비',
});
const number = new Intl.NumberFormat('ko-KR');
const date = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function verifiedSummary(value, index) {
  if (value?.schemaVersion !== 1 || value.updatedAt !== index?.snapshot?.updatedAt ||
      !Number.isFinite(Date.parse(value.updatedAt)) ||
      !Number.isSafeInteger(value.residents) || value.residents < 0 || value.residents > 100 ||
      !Number.isSafeInteger(value.completed) || value.completed < 0 ||
      !value.activity || Object.keys(value.activity).length !== Object.keys(groups).length ||
      !Object.keys(groups).every(k => Number.isSafeInteger(value.activity[k]) && value.activity[k] >= 0) ||
      Object.values(value.activity).reduce((a,b) => a+b, 0) !== value.residents)
    throw Error('Public summary does not match the index');
  return value;
}
export function savedStatus(updatedAt, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(updatedAt)) / 60000);
  if (minutes < -1) return '저장 시각 확인 필요';
  if (minutes <= 10) return '최근 저장';
  if (minutes < 60) return '저장 지연 · 약 ' + minutes + '분 전';
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  return '저장 지연 · 약 ' + (days ? days + '일 ' + hours % 24 + '시간' : hours + '시간') + ' 전';
}
async function fetchJSON(path, signal) {
  const response = await fetch(path, { cache: 'no-store', signal });
  if (!response.ok) throw Error('Public record unavailable');
  return response.json();
}
async function updateChronicle() {
  const status = document.getElementById('live-status');
  const content = document.getElementById('live-content');
  const retry = document.getElementById('live-retry');
  retry.disabled = true;
  status.textContent = '최신 공개 저장 기록 확인 중…';
  content.hidden = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const [summary, index] = await Promise.all([
      fetchJSON('./life/public-summary.json', controller.signal),
      fetchJSON('./life/index.json', controller.signal),
    ]);
    const result = verifiedSummary(summary, index);
    document.getElementById('live-residents').textContent = number.format(result.residents) + '명';
    document.getElementById('live-completed').textContent = number.format(result.completed) + '건';
    const time = document.getElementById('live-time');
    time.dateTime = result.updatedAt;
    time.textContent = date.format(new Date(result.updatedAt)) + ' KST';
    const list = document.getElementById('live-activity');
    list.replaceChildren();
    for (const [key,label] of Object.entries(groups)) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      const count = document.createElement('strong');
      const bar = document.createElement('progress');
      name.textContent = label;
      count.textContent = number.format(result.activity[key]) + '명';
      bar.max = Math.max(1,result.residents);
      bar.value = result.activity[key];
      bar.setAttribute('aria-label', label);
      li.append(name, count, bar);
      list.append(li);
    }
    status.textContent = savedStatus(result.updatedAt);
    content.hidden = false;
  } catch {
    status.textContent = '최신 기록을 확인할 수 없어요. 다시 확인하거나 아래 과거 기록을 읽어 보세요.';
  } finally {
    clearTimeout(timeout);
    retry.disabled = false;
  }
}
if (typeof document !== 'undefined') {
  document.getElementById('live-retry').addEventListener('click', updateChronicle);
  updateChronicle();
}
