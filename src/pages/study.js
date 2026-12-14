import { playCue, prefetchWordAudio, spokenWord } from '../audio.js';
import { createHistoryNav } from '../historyNav.js';
import { prefetchMedia } from '../media.js';
import { getActiveQuestions, questions } from '../questions/index.js';
import { formatLessonScope, streak } from '../scheduler.js';
import {
  answerStep, continueStep, dailyTotals, extraWords, pendingPool, resumeSession, startGroup
} from '../session.js';
import { action, element, lessonPicker, renderWordCard, shortDeckTitle } from '../visual.js';

export function renderStudyPage(container, {
  deck,
  decks,
  update,
  refresh,
  words,
  equivalents,
  grammar,
  data,
  speak,
  persist,
  signal,
  today,
  deckOf,
  loadDeck
}) {
  const { settings } = data;
  let session = resumeSession(words, data, today, deckOf, equivalents);
  const resumed = session === data.session;
  let byId;

  const scope = formatLessonScope(settings.currentLesson);
  const heading = element('div', '', 'page-title study-heading');
  heading.append(element('h1', '今日学习'), element('span', deck.title + ' · ' + scope));
  if (decks && update && refresh) {
    const picker = element('details', '', 'lesson-picker');
    const panel = element('div');
    picker.append(element('summary', '选课'), panel);
    picker.ontoggle = () => {
      if (!picker.open) return;
      panel.replaceChildren(lessonPicker({
        deck,
        words,
        records: data.records,
        equivalents,
        currentLesson: settings.currentLesson,
        onApply(value) {
          update('currentLesson', value);
          refresh();
        }
      }));
    };
    heading.append(picker);
  }

  const overview = element('p');
  const card = element('article', '', 'card study');
  const keys = element('details', '', 'card notes');
  const shortcuts = '1–4 选择答案 · Space 发音 · Enter 继续 · X 斩词 · ← / → 回看（长按选历史） · Esc 回现题';
  keys.append(element('summary', '键盘快捷键'), element('p', shortcuts));
  container.replaceChildren(heading, overview, card, keys);

  let liveChildren;
  const historyNav = createHistoryNav({
    signal,
    getLabel: ({ word, kind }, i) => (i + 1) + ' · ' + word.kanji + ' · ' + kind,
    onChange(item, index, total) {
      if (!item) {
        card.replaceChildren(...liveChildren);
        liveChildren = null;
        return;
      }
      liveChildren ??= [...card.children];
      const result = item.revealed ? '答对了' : '答错了';
      const status = item.slashed ? '已斩' : result;
      const title = `回看第 ${index + 1} / ${total} 词 · ${item.source} · ${status}`;
      const progress = element('progress');
      progress.setAttribute('aria-label', '回看位置');
      progress.max = total;
      progress.value = index + 1;
      const content = element('div');
      card.replaceChildren(historyNav.bar(element('span', title)), progress, content);
      showWord(content, item.word);
    }
  });

  function showWord(content, word) {
    const pairId = word.pairWordId;
    let pair;
    if (pairId) {
      if (byId.has(pairId)) pair = Promise.resolve(byId.get(pairId));
      else pair = loadDeck(deckOf(pairId)).then(entries => entries.find(w => w.id === pairId));
    }
    renderWordCard(content, word, settings, speak, pair, [...grammar.particles, ...grammar.changes]);
  }

  function report(message) {
    card.querySelector('[role="alert"]')?.remove();
    const error = element('p', message);
    error.setAttribute('role', 'alert');
    card.append(error);
  }

  function save(next, record) {
    if (signal.aborted || historyNav.current) return false;
    const active = next.queue.length || next[pendingPool(next)].length;
    try {
      if (!persist(active ? next : null, record)) return false;
      session = next;
      return true;
    } catch {
      report('本步未能保存，请检查浏览器存储后重试。');
      return false;
    }
  }

  function updateOverview() {
    const total = dailyTotals(session, equivalents);
    const done = session.done;
    const days = streak(data.studyDays, today);
    const reviews = `今日复习 ${done.review}/${total.review}`;
    overview.textContent = reviews + ` · 今日新词 ${done.new}/${total.new} · 连续打卡 ${days} 天`;
  }

  async function openGroup() {
    updateOverview();
    card.replaceChildren();

    const pending = session[pendingPool(session)];
    const id = session.queue[0]?.wordId || pending[0];
    keys.hidden = !id && !historyNav.length;

    if (!id) {
      historyNav.setLiveLabel('返回今日完成');
      const title = element('h2', '今天的计划已完成');
      card.append(historyNav.length ? historyNav.bar(title) : title);
      const remaining = extraWords(words, data.records, session.lesson, equivalents);
      const extra = action('再背一组新词（+5 词）', () => {
        const next = structuredClone(session);
        next.fresh = remaining;
        if (save(next)) openGroup();
      }, 'primary');
      extra.disabled = !remaining.length;
      card.append(extra);
      if (extra.disabled) card.append(element('p', '所选范围（' + scope + '）的词已全部学过。'));
      return;
    }

    try {
      const owner = deckOf(id) || deck.id;
      const entries = owner === deck.id ? words : await loadDeck(owner);
      if (signal.aborted) return;
      byId = new Map(entries.map(w => [w.id, w]));

      if (!session.queue.length) {
        const next = structuredClone(session);
        startGroup(next, entries, word => getActiveQuestions(word, settings));
        if (!save(next)) {
          card.append(action('重试', openGroup));
          return;
        }
      }

      const ids = new Set(session.queue.flatMap(step => [step.wordId, ...step.choices]));
      prefetchMedia([...ids].map(id => byId.get(id)), settings);
      prefetchWordAudio(session.group.map(id => byId.get(id)).filter(Boolean));
      draw();
    } catch {
      if (signal.aborted) return;
      report('本组词条读取失败，请检查词书后重试。');
      card.append(action('重试', openGroup));
    }
  }

  function advance(slash, item) {
    if (historyNav.current) return;
    const next = structuredClone(session);
    let record;
    if (slash) record = answerStep(next, data.records, true, true, equivalents);
    else {
      // 初见答错后回到组尾，重做时由用户点读。
      if (next.revealed === false) next.queue[0].firstMeet = false;
      continueStep(next, equivalents);
    }

    if (!save(next, record)) return;
    historyNav.push({ ...item, slashed: Boolean(slash) });
    if (session.queue.length) draw();
    else openGroup();
  }

  function draw() {
    updateOverview();
    const step = session.queue[0];
    const word = byId.get(step.wordId);
    const active = getActiveQuestions(word, settings);
    // 既有题型保留原题；插件下线后，改用仍可出的题。
    const question = questions.find(q => q.id === step.questionId) || active[0];

    const position = session.group.indexOf(word.id) + 1;
    const length = session.group.length;
    const kind = { new: '新词', review: '复习', spot: '抽查' }[session.kind];
    const singleSpot = session.kind === 'spot' && equivalents;
    const finished = session.revealed === true || (singleSpot && session.revealed === false);
    const left = session.queue.length - Number(Boolean(finished));
    const owner = word.deckId !== deck.id && decks?.find(book => book.id === word.deckId);
    const book = owner ? shortDeckTitle(owner.title) + ' ' : '';
    const source = book + '第 ' + word.lesson + ' 课';
    const item = { word, revealed: session.revealed, source, kind };
    historyNav.setLiveLabel('回到现题');
    const title = `${source} · ${kind} · 本组第 ${position} / ${length} 词 · 剩余 ${left} 题`;
    const slash = action('斩！', () => advance(true, item), 'replay slash');
    const bar = historyNav.bar(element('span', title), slash);

    const progress = element('progress');
    progress.setAttribute('aria-label', '本组学习进度');
    progress.max = length * (session.kind === 'new' ? 2 : 1);
    progress.value = progress.max - left;
    const content = element('div');
    card.replaceChildren(bar, progress, content);

    if (session.revealed !== null) {
      const retry = singleSpot ? '已回到第 2 阶，明天复习。' : '再记一次，这道题稍后重做。';
      content.append(element('p', session.revealed ? '答对了' : retry, 'feedback'));

      showWord(content, word);

      const next = action('继续', () => advance(false, item), 'primary next');
      card.append(next);
      next.focus({ preventScroll: true });
      return;
    }

    content.append(element('p', question.name, 'kind'));
    question.render(content, {
      word,
      choices: step.choices.map(id => byId.get(id)),
      firstMeet: step.firstMeet,
      settings,
      speak,
      onAnswer(correct) {
        if (!content.isConnected || signal.aborted || historyNav.current) return;
        const next = structuredClone(session);
        const record = answerStep(next, data.records, correct, false, equivalents);
        if (!save(next, record)) return;
        playCue(correct, settings);
        draw();
      }
    });
  }

  window.addEventListener('keydown', event => {
    if (event.repeat || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select, .lesson-picker, [contenteditable="true"]')) return;
    if (event.target.closest?.('nav, summary') && ['Enter', ' '].includes(event.key)) return;
    if (historyNav.handleKey(event, true)) return;
    const review = historyNav.current;
    if (!review && (!byId || !session.queue.length)) return;

    if (event.key === ' ') {
      event.preventDefault();
      const word = review?.word ?? byId.get(session.queue[0].wordId);
      speak(spokenWord(word), { word, audioUrl: word.audioUrl, rate: settings.speechRate });
      return;
    }
    if (review) return;

    let button;
    if (event.key === 'Enter') button = card.querySelector('.next');
    if (event.key.toLowerCase() === 'x') button = card.querySelector('.slash');
    if (/^[1-4]$/.test(event.key)) button = card.querySelectorAll('.answers button')[Number(event.key) - 1];
    if (button) {
      event.preventDefault();
      button.click();
    }
  }, { signal });

  if (document.activeElement.closest('nav')) {
    container.tabIndex = -1;
    container.focus({ preventScroll: true });
  }

  if (!resumed) {
    const hasPlan = data.session || session[pendingPool(session)].length;
    if (hasPlan && !save(session)) return;
  }
  openGroup();
}
