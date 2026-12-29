import { listJapaneseVoices, loadSpeechPrefs, saveSpeechPrefs, speak } from '../audio.js';
import { loadSave, saveSave, parseImportJson } from '../store.js';
import { localDate, shiftDate, streak } from '../scheduler.js';
import { hasProgress } from '../gistMerge.js';
import {
  loadDeviceMeta, loadRecoveryPoints, recordRecoveryPoint, saveDeviceName, saveWithRoom, summarizeSave
} from '../recovery.js';
import {
  backupJson, buildReminderIcs, currentReminderTime, download, findBackupGist,
  listCloudRecovery, pullCloudVersion, scheduleNotification
} from '../sync.js';
import { action, element } from '../visual.js';

function speechCard(rate, signal) {
  const card = element('section', '', 'card settings deck');
  const prefs = loadSpeechPrefs();
  const human = element('input');
  human.type = 'checkbox';
  human.checked = prefs.humanWordAudio;
  const label = element('label', '单词优先在线词典音（未收录自动回退）');
  label.append(human);

  const sourceRow = element('div', '', 'voice-controls');
  const sourceLabel = element('label', '单词音源');
  const source = element('select');
  source.setAttribute('style', 'font-size: clamp(12px, 3.2vw, 1em)');
  source.add(new Option('自动优选（真人原声优先，自动兜底有道假名，推荐）', 'auto'));
  source.add(new Option('仅 JapanesePod101 真人原声', 'jpod101'));
  source.add(new Option('仅有道词典音（国内极速・按假名防读错）', 'youdao'));
  source.value = prefs.audioSource;
  source.disabled = !human.checked;
  sourceLabel.append(source);
  sourceRow.append(sourceLabel);

  const controls = element('div', '', 'voice-controls');
  const voice = element('select');
  const voiceLabel = element('label', '例句与兜底朗读音色');
  voiceLabel.append(voice);
  const preview = action('试听', () => speak('卒業式の時間が決まりましたか。', { rate: Number(rate.value) }));
  controls.append(voiceLabel, preview);

  function refreshVoices() {
    voice.replaceChildren(new Option('自动优选自然音色', ''));
    for (const { name } of listJapaneseVoices()) {
      voice.add(new Option(name, name, false, name === prefs.voiceName));
    }
  }

  refreshVoices();
  globalThis.speechSynthesis?.addEventListener?.('voiceschanged', refreshVoices, { signal });

  const error = element('p');
  error.setAttribute('role', 'alert');
  card.onchange = ({ target }) => {
    const updated = {
      humanWordAudio: human.checked,
      audioSource: source.value,
      voiceName: target === voice ? voice.value : prefs.voiceName
    };
    try {
      saveSpeechPrefs(updated);
      Object.assign(prefs, updated);
      error.textContent = '';
    } catch {
      human.checked = prefs.humanWordAudio;
      source.value = prefs.audioSource;
      refreshVoices();
      error.textContent = '朗读偏好未能保存，请检查浏览器存储后重试。';
    }
    source.disabled = !human.checked;
  };
  card.append(element('h2', '朗读与音色（仅当前设备）'), label, sourceRow, controls, error);
  return card;
}

export function renderSettingsPage(container, { decks, settings, studyDays, update, refresh, syncNow, signal }) {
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
    return input;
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
  const rate = select('朗读语速', 'speechRate', [[1, '1.0x'], [0.75, '0.75x']]);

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
    element('p', '单词默认先播 JapanesePod101 真人原声，未收录或等待过久时改用有道假名音。离线或两者都不可用时，按假名用所选日语音色朗读。例句也使用该音色。'),
    element('p', '动漫截图和原声来自 Immersion Kit。离线或没有配图时，先显示图标助记，没有助记就高亮例句。'));

  container.replaceChildren(title, form, speechCard(rate, signal), notes);
  form.append(error);
  addDailyTools(container, settings, studyDays, update, refresh, syncNow);

  container.addEventListener('study-update', ({ detail }) => {
    for (const input of container.querySelectorAll('[name]')) {
      if (input === document.activeElement &&
          !(input.name === 'gistId' && input.value === input.defaultValue)) continue;
      if (input.type === 'checkbox') input.checked = detail.settings[input.name];
      else input.value = detail.settings[input.name] ?? '';
      if (input.name === 'gistId') input.defaultValue = input.value;
    }
    container.querySelector('.study-days').parentElement.replaceWith(checkInHistory(detail.studyDays));
  });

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

function addDailyTools(container, settings, studyDays, update, refresh, syncNow) {
  const status = element('p');
  status.setAttribute('role', 'status');

  function report(error) {
    status.textContent = error instanceof TypeError ? '网络请求失败，请检查连接后重试。' : error.message;
  }

  function restore(data) {
    const local = loadSave();
    recordRecoveryPoint(local, '导入备份前');
    data.settings.gistToken = local.settings.gistToken;
    saveWithRoom(() => saveSave(data));
    refresh('已从文件恢复学习记录。');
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
  gist.append(element('p', '填入勾选 gist 权限的 Token 后即自动跨端合并同步（新设备留空 Gist ID 会自动识别已有备份）。'));
  const label = element('label', '本机设备名 ');
  const name = element('input');
  gist.ontoggle = () => {
    if (gist.open) name.value = loadDeviceMeta().name;
  };
  name.onchange = () => {
    try {
      name.value = saveDeviceName(name.value).name;
      status.textContent = '已保存本机设备名。';
    } catch (error) {
      report(error);
    }
  };
  label.append(name);
  gist.append(label);

  const recovery = recoveryPanel(container, syncNow);

  function credential(label, key, type) {
    const row = element('label', label + ' ');
    const input = element('input');
    input.type = type;
    input.autocomplete = 'off';
    input.name = key;
    input.defaultValue = settings[key];
    input.onchange = () => {
      update(key, input.value.trim());
      recovery.clearCloud();
      if (key === 'gistToken') syncNow();
    };
    row.append(input);
    gist.append(row);
  }

  credential('Token', 'gistToken', 'password');
  credential('Gist ID（首次可留空）', 'gistId', 'text');
  for (const [label, mode] of [['立即同步', 'merge'], ['上传到云端', 'push'], ['从云端拉取', 'pull']]) {
    gist.append(action(label, async () => {
      const local = loadSave();
      if (!local.settings.gistToken) {
        status.textContent = '请先填写 GitHub Token。';
        return;
      }
      if (mode === 'push' && !hasProgress(local)) {
        if (!window.confirm('当前设备还没有学习记录，上传会覆盖云端备份。确认继续吗？')) return;
      }
      if (await syncNow(mode)) status.textContent = label + '完成。';
      else status.textContent = '同步未完成，请查看顶栏提示。';
    }));
  }
  container.append(checkInHistory(studyDays), backup, reminderControls(status, report), gist, status, recovery.panel);
}

function recoveryTime(iso) {
  return new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
}

function recoveryPanel(container, syncNow) {
  const panel = element('details', '', 'card notes');
  const points = element('div');
  const cloud = element('div');
  const status = element('p');
  status.setAttribute('role', 'status');
  let restoring = false;

  function report(error) {
    status.textContent = error instanceof TypeError ? '无法读取云端备份，请检查网络后重试。' : error.message;
  }

  function restoreButton(target, label = '恢复此版本') {
    return action(label, async () => {
      if (restoring) return;
      const online = loadSave().settings.gistToken;
      const scope = online ? '本机和云端' : '本机';
      if (!window.confirm('确认用此版本覆盖' + scope + '的学习进度？\n' + summarizeSave(target))) return;

      restoring = true;
      status.textContent = '正在恢复…';
      try {
        const ok = await syncNow.restore(target);
        if (!ok) status.textContent = '恢复未全部完成，请查看顶栏同步提示。';
        else status.textContent = online ? '已恢复到本机和云端。' : '已恢复到本机。';
      } catch (error) {
        report(error);
      } finally {
        restoring = false;
      }
    });
  }

  function entry(title, summary, button) {
    const row = element('div', '', 'word-row recovery-row');
    const info = element('div', title);
    if (summary) info.append(element('span', summary, 'translation'));
    row.append(info, button);
    return row;
  }

  function showLocal() {
    const list = loadRecoveryPoints();
    points.replaceChildren();
    if (!list.length) points.append(element('p', '暂无还原点。', 'translation'));
    for (const point of list) {
      const title = [point.deviceName, recoveryTime(point.savedAt), point.reason].join(' · ');
      points.append(entry(title, point.summary, restoreButton(point.data)));
    }
  }

  function historyRow(token, id, commit) {
    const title = recoveryTime(commit.committedAt);
    const button = action('查看摘要', async () => {
      button.disabled = true;
      try {
        const data = await pullCloudVersion(token, id, commit.sha);
        row.replaceWith(entry(title, summarizeSave(data), restoreButton(data, '恢复到此版本')));
      } catch (error) {
        report(error);
        button.disabled = false;
      }
    });
    const row = entry(title, '', button);
    return row;
  }

  function clearCloud() {
    cloud.replaceChildren();
    status.textContent = '';
  }

  const refresh = action('刷新云端历史', async () => {
    const { gistToken, gistId } = loadSave().settings;
    if (!gistToken) {
      status.textContent = '请先填写 GitHub Token。';
      return;
    }

    clearCloud();
    refresh.disabled = true;
    status.textContent = '正在读取云端历史…';
    try {
      const id = gistId || await findBackupGist(gistToken);
      if (!id) throw new Error('没有找到云端备份。');
      const { devices, commits } = await listCloudRecovery(gistToken, id);
      const latest = loadSave().settings;
      if (latest.gistToken !== gistToken || latest.gistId !== gistId) return;

      cloud.append(element('h2', '各设备独立存档'));
      if (!devices.length) cloud.append(element('p', '暂无设备存档。', 'translation'));
      for (const device of devices) {
        const title = device.deviceName + ' · ' + recoveryTime(device.savedAt);
        cloud.append(entry(title, device.summary, restoreButton(device.save)));
      }

      cloud.append(element('h2', '最近云端历史时间线'));
      if (!commits.length) cloud.append(element('p', '暂无历史版本。', 'translation'));
      for (const commit of commits) cloud.append(historyRow(gistToken, id, commit));
      status.textContent = '';
    } catch (error) {
      report(error);
    } finally {
      refresh.disabled = false;
    }
  });

  showLocal();
  container.addEventListener('study-update', showLocal);
  panel.append(element('summary', '历史版本与容灾回滚'),
    element('h2', '本机自动还原点（最近 5 份，离线可用）'), points,
    element('p', '云端保留最近 5 台设备的存档。可查看最近 10 次同步的历史版本。'),
    refresh, status, cloud);
  return { panel, clearCloud };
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
