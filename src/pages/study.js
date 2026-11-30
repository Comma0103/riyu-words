import { afterAnswer, buildSessionBatch, pickChoices, shuffle } from '../quiz.js';
import { getActiveQuestions } from '../questions/index.js';
import { buildDailyPlan, streak } from '../scheduler.js';
import { action, element, renderWordCard } from '../visual.js';

export function renderStudyPage(container, { deck, words, grammar, data, speak, saveRecord, signal, today }) {
  const { settings, records } = data;
  const topics = [...grammar.particles, ...grammar.changes];
  const plan = buildDailyPlan(words, records, settings, today);
  const reviews = [...plan.review, ...plan.spot];
  const spotIds = new Set(plan.spot.map(word => word.id));
  const fresh = plan.fresh;
  const hasWork = reviews.length + fresh.length > 0;
  let reviewing;
  const mistakes = new Map();
  let group = [];
  let queue = [];
  let total = 0;

  const heading = element('div', '', 'page-title');
  heading.append(element('h1', '今日学习'), element('span', deck.title));
  const card = element('article', '', 'card study');
  const keys = element('details', '', 'card notes');
  keys.append(element('summary', '键盘快捷键'), element('p', '1–4 选择答案 · Space 发音 · Enter 继续 · X 斩词'));
  const overview = element('p');
  function updateOverview() {
    const days = data.studyDays;
    const checked = days.includes(today) ? '今日已打卡' : '今日未打卡';
    overview.textContent = checked + ' · 连续 ' + streak(days, today) + ' 天';
  }
  updateOverview();
  container.replaceChildren(heading, overview, card, keys);

  function record(word, slashed, correct = true) {
    try {
      let kind = 'new';
      if (reviewing) kind = spotIds.has(word.id) ? 'spot' : 'review';
      const mistakesForWord = mistakes.get(word.id) || 0;
      const result = saveRecord(word, { kind, correct, slashed, mistakes: mistakesForWord }, today);
      if (!result) return false;
      if (!data.studyDays.includes(today)) data.studyDays.push(today);
      updateOverview();
      return true;
    } catch {
      if (!card.querySelector('[role="alert"]')) {
        const error = element('p', '学习记录未能保存，请检查浏览器存储后重试。');
        error.setAttribute('role', 'alert');
        card.append(error);
      }
      return false;
    }
  }

  function draw() {
    if (!queue.length) {
      reviewing = reviews.length > 0;
      group = (reviewing ? reviews : fresh).splice(0, 5);
      if (reviewing) {
        queue = group.map(word => ({ word, question: shuffle(getActiveQuestions(word, settings))[0] }));
      } else {
        queue = buildSessionBatch(group, word => getActiveQuestions(word, settings));
      }
      total = queue.length;
    }
    card.replaceChildren();
    if (!queue.length) {
      keys.hidden = true;
      card.append(element('h2', hasWork ? '今天的计划已完成' : '今天没有待学的词了'));
      return;
    }
    const { word, question } = queue[0];
    const bar = element('div', '', 'controls');
    const left = queue.filter(step => step.question).length;
    const count = element('span');
    const slash = action('斩！', () => {
      if (!record(word, true)) return;
      queue = queue.filter(step => step.word.id !== word.id);
      draw();
    });
    slash.classList.add('slash');
    const kind = reviewing ? '复习' : '新学';
    bar.append(count, slash);
    const progress = element('progress');
    progress.setAttribute('aria-label', '本组学习进度');
    progress.max = total;
    function updateProgress(answeredCount) {
      const position = group.indexOf(word) + 1;
      count.textContent = `${kind} · 本组第 ${position} / ${group.length} 词 · 剩余 ${left - answeredCount} 题`;
      progress.value = total - queue.length + answeredCount;
    }
    updateProgress(0);
    const content = element('div');
    const pair = word.pairWordId && words.find(w => w.id === word.pairWordId);
    const showWord = () => renderWordCard(content, word, settings, speak, pair, topics);
    card.append(bar, progress, content);
    const next = action('继续', () => {
      if (!question && !queue.slice(1).some(step => step.word.id === word.id) && !record(word, false)) return;
      queue = afterAnswer(queue, correct);
      draw();
    }, 'primary next');
    let correct = true;
    if (!question) {
      showWord();
      card.append(next);
      return;
    }
    content.append(element('p', question.name, 'kind'));
    let answered = false;
    question.render(content, {
      word, choices: pickChoices(word, words), settings, speak,
      onAnswer(result) {
        if (answered || !content.isConnected) return;
        correct = result;
        if (correct && !queue.slice(1).some(step => step.word.id === word.id) && !record(word, false)) return;
        if (!correct && reviewing && !record(word, false, false)) return;
        if (!correct && !reviewing) mistakes.set(word.id, (mistakes.get(word.id) || 0) + 1);
        answered = true;
        updateProgress(Number(correct));
        content.replaceChildren(element('p', correct ? '答对了' : '再记一次，这道题稍后重做。', 'feedback'));
        showWord();
        card.append(next);
        next.focus({ preventScroll: true });
      }
    });
  }

  window.addEventListener('keydown', event => {
    if (!queue.length || event.repeat || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (event.target.closest?.('nav, summary') && ['Enter', ' '].includes(event.key)) return;
    const { word } = queue[0];
    if (event.code === 'Space' || event.key === ' ') {
      event.preventDefault();
      speak(word.kana, { audioUrl: word.audioUrl, rate: settings.speechRate });
      return;
    }
    let button;
    if (event.key === 'Enter') button = card.querySelector('.next');
    if (event.key.toLowerCase() === 'x') button = card.querySelector('.slash');
    if (/^[1-4]$/.test(event.key)) button = card.querySelectorAll('.answers button')[Number(event.key) - 1];
    if (button) {
      event.preventDefault();
      button.click();
    }
  }, { signal });
  draw();
  if (document.activeElement.closest('nav')) {
    container.tabIndex = -1;
    container.focus({ preventScroll: true });
  }
}
