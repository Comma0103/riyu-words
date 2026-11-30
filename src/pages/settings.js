import { loadSave, saveSave, parseImportJson } from '../store.js';
import { localDate, shiftDate, streak } from '../scheduler.js';
import {
  backupJson, buildReminderIcs, currentReminderTime, download, pullGist, pushGist, scheduleNotification
} from '../sync.js';
import { action, element } from '../visual.js';

export function renderSettingsPage(container, { decks, settings, studyDays, update, refresh }) {
  const title = element('div', '', 'page-title');
  title.append(element('h1', '设置'));
  const form = element('div', '', 'card settings');
  const error = element('p');
  error.setAttribute('role', 'alert');

  function field(label, name, input) {
    const row = element('label');
    input.name = name;
    if (input.type === 'checkbox') input.checked = settings[name];
    else input.value = settings[name];
    const text = element('span', label);
    row.append(text, input);
    form.append(row);
  }
  function select(label, name, options) {
    const input = element('select');
    for (const [value, text] of options) input.add(new Option(text, value));
    field(label, name, input);
  }
  function number(label, name) {
    const input = element('input');
    input.type = 'number';
    input.min = 1;
    input.step = 1;
    input.required = true;
    field(label, name, input);
  }
  select('当前词书', 'currentDeckId', decks.map(deck => [deck.id, deck.title]));
  number('每日新词数', 'dailyNewLimit');
  number('每日复习上限', 'dailyReviewCap');
  select('假名注音', 'furiganaMode', [['always', '常显'], ['hover', '悬停显示'], ['quiz-hidden', '做题隐藏']]);
  select('朗读语速', 'speechRate', [[1, '1.0x'], [0.75, '0.75x']]);
  for (const [name, label] of [
    ['enableSound', '答题提示音'],
    ['enableListening', '听音辨义题'], ['enableSpelling', '假名拼写题'], ['enableAnimeMedia', '联网匹配动漫截图与原声']
  ]) {
    const input = element('input');
    input.type = 'checkbox';
    field(label, name, input);
  }
  const notes = element('details', '', 'card notes');
  notes.append(element('summary', '设置说明'),
    element('p', '常显会一直显示读音。悬停显示可用鼠标指向或点按单词查看。做题隐藏只在认词和揭晓时显示。'),
    element('p', '勾选听力或拼写后，这两种题型就会加入练习。'),
    element('p', '动漫截图和原声来自 Immersion Kit。离线或没有配图时，先显示图标助记，没有助记就高亮例句。'));
  container.replaceChildren(title, form, notes);
  form.append(error);
  addDailyTools(container, settings, studyDays, update, refresh);
  form.onchange = ({ target }) => {
    if (!target.reportValidity()) return;
    let value = target.value;
    if (target.type === 'checkbox') value = target.checked;
    if (target.type === 'number' || target.name === 'speechRate') value = Number(value);
    try {
      update(target.name, value);
      error.textContent = '';
    } catch {
      error.textContent = '设置未能保存，请检查浏览器存储后重试。';
    }
  };
}

function checkInHistory(studyDays) {
  const today = localDate(new Date());
  const history = element('section', '', 'card deck');
  history.append(element('h2', '连续打卡 ' + streak(studyDays, today) + ' 天'));
  const days = element('div', '', 'study-days');
  days.setAttribute('aria-label', '最近 14 天打卡记录');
  for (let offset = -13; offset <= 0; offset++) {
    const date = shiftDate(today, offset);
    const done = studyDays.includes(date);
    const day = element('span', date.slice(-2), done ? 'studied' : '');
    day.title = date + (done ? ' 已打卡' : ' 未打卡');
    day.setAttribute('aria-label', day.title);
    days.append(day);
  }
  history.append(days);
  return history;
}

function addDailyTools(container, settings, studyDays, update, refresh) {
  const status = element('p');
  status.setAttribute('role', 'status');
  function report(error) {
    status.textContent = error instanceof TypeError ? '网络请求失败，请检查连接后重试。' : error.message;
  }
  function restore(data, gistId) {
    const local = loadSave();
    data.settings.gistToken = local.settings.gistToken;
    if (gistId) data.settings.gistId = gistId;
    saveSave(data);
    refresh(gistId ? '已从云端恢复学习记录。' : '已从文件恢复学习记录。');
  }
  const backup = element('section', '', 'card deck');
  const file = element('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  file.onchange = async () => {
    try {
      if (file.files.length) restore(parseImportJson(await file.files[0].text()));
    } catch (error) {
      report(error);
    }
    file.value = '';
  };
  const save = action('导出 JSON 备份', () => {
    download('jp_study_save.json', backupJson(loadSave()), 'application/json');
  });
  backup.append(element('h2', '本地备份'), save, action('导入备份恢复', () => file.click()), file);

  const gist = element('details', '', 'card notes');
  gist.append(element('summary', 'GitHub Gist 电脑 / 手机同步'));
  for (const line of ['1. 打开 GitHub 设置中的 Developer settings。',
    '2. 选择 Personal access tokens → Tokens (classic)，创建 Token 并只勾选 gist。',
    '3. 复制 Token 到本机。首次上传后，在另一台设备填入同一 Gist ID。']) {
    gist.append(element('p', line));
  }
  function credential(label, key, type) {
    const row = element('label', label + ' ');
    const input = element('input');
    input.type = type;
    input.autocomplete = 'off';
    input.name = key;
    input.value = settings[key];
    input.onchange = () => update(key, input.value.trim());
    row.append(input);
    gist.append(row);
    return input;
  }
  const token = credential('Token', 'gistToken', 'password');
  const id = credential('Gist ID（首次可留空）', 'gistId', 'text');
  async function sync(upload) {
    push.disabled = true;
    pull.disabled = true;
    status.textContent = upload ? '正在上传…' : '正在拉取…';
    try {
      const gistId = id.value.trim();
      if (upload) {
        id.value = await pushGist(token.value, gistId, loadSave());
        update('gistId', id.value);
        status.textContent = '已上传到云端。';
      } else {
        restore(await pullGist(token.value, gistId), gistId);
      }
    } catch (error) {
      report(error);
    } finally {
      push.disabled = false;
      pull.disabled = false;
    }
  }
  const push = action('上传到云端', () => sync(true));
  const pull = action('从云端拉取', () => sync(false));
  gist.append(push, pull);

  container.append(checkInHistory(studyDays), backup, reminderControls(status, report), gist, status);
}

function reminderControls(status, report) {
  const reminders = element('section', '', 'card deck');
  const time = element('input');
  time.type = 'time';
  time.value = currentReminderTime();
  time.required = true;
  time.onchange = () => {
    if (time.reportValidity()) scheduleNotification(time.value);
  };
  const when = element('label', '提醒时间 ');
  when.append(time);
  reminders.append(element('h2', '每日提醒'), when);
  reminders.append(action('下载系统日历每日提醒 (.ics)', () => {
    if (!time.reportValidity()) return;
    const [hour, minute] = time.value.split(':').map(Number);
    download('日雨单词.ics', buildReminderIcs(hour, minute), 'text/calendar;charset=utf-8');
  }), action('开启浏览器桌面通知', async () => {
    if (!time.reportValidity()) return;
    try {
      if (!globalThis.Notification) throw new Error('此浏览器不支持桌面通知，可使用系统日历提醒。');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('通知未获允许，可在浏览器设置中开启。');
      scheduleNotification(time.value);
      status.textContent = '已开启。网页打开时按所选时间提醒，关闭网页后请用系统日历提醒。';
    } catch (error) {
      report(error);
    }
  }));
  return reminders;
}
