import {
  buildDrillRound, checkDrillAnswer, lessonDrillSummary, pointStatus, summarizeRound
} from '../drill.js';
import { createHistoryNav } from '../historyNav.js';
import { formatLessonScope } from '../scheduler.js';
import { renderSetsView } from '../setsView.js';
import { action, element, lessonButtons, rubyText } from '../visual.js';

const types = { choice: '语境选词', conjugation: '句型变形', order: '词块拼句', dialogue: '情景应答' };

function orderBoard(question, mode, submit) {
  const board = element('div', '', 'order-board');
  const slots = element('div', '', 'order-slots');
  const tiles = element('div', '', 'order-tiles');
  const controls = element('div', '', 'tile-controls');
  const chosen = [];
  const undo = action('退格', () => {
    chosen.pop();
    draw();
  });
  const clear = action('清空', () => {
    chosen.length = 0;
    draw();
  });
  const check = action('检查答案', () => {
    if (!check.disabled) submit(chosen.map(i => question.options[i].text));
  }, 'primary');

  function add(i) {
    if (chosen.includes(i)) return;
    chosen.push(i);
    draw();
  }

  function tile(i, handle) {
    const { text, kana } = question.options[i];
    const button = action('', handle, 'replay');
    button.append(rubyText(text, kana, mode, true));
    return button;
  }

  function draw() {
    slots.replaceChildren();
    chosen.forEach((i, position) => {
      const button = tile(i, () => {
        chosen.splice(position, 1);
        draw();
      });
      button.title = '点按撤回';
      slots.append(button);
    });
    for (let i = chosen.length; i < question.options.length; i++) slots.append(element('span', String(i + 1)));
    [...tiles.children].forEach((button, i) => {
      button.disabled = chosen.includes(i);
      button.draggable = !button.disabled;
    });
    undo.disabled = clear.disabled = !chosen.length;
    check.disabled = chosen.length !== question.options.length;
  }

  let dragging;
  question.options.forEach((option, i) => {
    let moved = false;
    const button = tile(i, event => {
      if (!moved || !event?.detail) add(i);
    });
    button.ondragstart = event => {
      dragging = i;
      event.dataTransfer.setData('text/plain', option.text);
    };
    button.ondragend = () => { dragging = undefined; };

    // 触屏上用手指松开的位置判断是否拖入拼句区。
    let start;
    button.onpointerdown = event => {
      moved = false;
      if (event.pointerType !== 'touch' || button.disabled) return;
      start = { x: event.clientX, y: event.clientY };
      button.setPointerCapture(event.pointerId);
    };

    button.onpointermove = event => {
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.hypot(dx, dy) > 6) moved = true;
      if (moved) button.style.translate = dx + 'px ' + dy + 'px';
    };

    button.onpointercancel = () => {
      start = null;
      button.style.translate = '';
    };

    button.onpointerup = event => {
      if (!start) return;
      button.onpointercancel();
      const rect = slots.getBoundingClientRect();
      const over = event.clientX >= rect.left && event.clientX <= rect.right;
      if (over && event.clientY >= rect.top && event.clientY <= rect.bottom) add(i);
    };
    tiles.append(button);
  });

  slots.ondragenter = slots.ondragover = event => {
    if (dragging !== undefined) event.preventDefault();
  };

  slots.ondrop = event => {
    event.preventDefault();
    if (dragging !== undefined) add(dragging);
    dragging = undefined;
  };

  controls.append(undo, clear, check);
  board.append(element('p', '点按或拖入词块，点已选词块可撤回。', 'kind'), slots, tiles, controls);
  draw();
  return board;
}

export async function renderDrillPage(page, {
  books, loadDrill, data, saveDrill, speak, signal, loadSets, loadKana, saveSet
}) {
  let { settings, drill, sets = {} } = data;
  let book = books.find(b => b.deckId === settings.currentDeckId) || books[0];
  let bank;
  let lessons = 0;
  let onKey;
  let round;
  let historyNav;
  let setsTab;
  let refreshSets;
  let resources;

  const tabs = element('div', '', 'sub-tabs');
  const general = action('综合刷题', home);
  const special = action('集合专练', openSets);
  if (loadSets && loadKana && saveSet) tabs.append(general, special);

  function selectTab(inSets) {
    general.setAttribute('aria-pressed', !inSets);
    special.setAttribute('aria-pressed', inSets);
  }

  async function openSets() {
    setsTab?.abort();
    setsTab = new AbortController();
    const viewSignal = AbortSignal.any([signal, setsTab.signal]);
    selectTab(true);
    page.replaceChildren(tabs, element('p', '正在读取集合词汇…'));
    refreshSets = null;

    try {
      resources ??= await Promise.all([loadSets(), loadKana()]);
    } catch {
      if (!viewSignal.aborted) {
        page.replaceChildren(tabs, element('p', '集合词汇读取失败。'), action('重试', openSets));
      }
      return;
    }
    if (viewSignal.aborted) return;

    const [categories, kana] = resources;
    refreshSets = renderSetsView(page, {
      tabs,
      categories,
      kana,
      settings,
      setsSave: sets,
      saveSet(item, correct) {
        sets = saveSet(item, correct);
        return sets;
      },
      speak,
      signal: viewSignal
    });
  }

  function audio(text, label) {
    const button = action('🔊', () => speak(text, { rate: settings.speechRate }));
    button.setAttribute('aria-label', label);
    return button;
  }

  function pointInfo(point) {
    const info = element('section', '', 'drill-point');
    const heading = element('h3', point.title);
    const status = pointStatus(drill.points[point.id]);
    const badge = element('span', status, 'point-status');
    badge.dataset.status = status;
    heading.append(badge);
    info.append(heading, element('p', point.summary));
    for (const { jp, kana, cn } of point.examples) {
      const line = element('p');
      line.append(rubyText(jp, kana, settings.furiganaMode), ' ', audio(jp, '朗读例句'));
      line.append(element('span', cn, 'translation'));
      info.append(line);
    }
    return info;
  }

  function pointMap(rows) {
    const map = element('details', '', 'card notes drill-map');
    map.append(element('summary', '考点掌握度地图与例句'));
    for (const { lesson } of rows) {
      map.append(element('h2', '第 ' + lesson + ' 课'));
      for (const point of bank.points.filter(p => p.lesson === lesson)) {
        const info = pointInfo(point);
        info.append(action('只刷本考点', () => start({ lessons: 0, pointIds: [point.id], count: 0 })));
        map.append(info);
      }
    }
    return map;
  }

  async function changeBook(next) {
    const loading = element('p', '正在读取题库…');
    page.replaceChildren(loading);
    try {
      const loaded = await loadDrill(next);
      if (signal.aborted || !loading.isConnected) return;
      bank = loaded;
      book = next;
      lessons = 0;
      home();
    } catch {
      if (signal.aborted) return;
      page.replaceChildren(element('p', '题库读取失败。'), action('重试', () => changeBook(next)));
    }
  }

  function home() {
    setsTab?.abort();
    setsTab = null;
    refreshSets = null;
    selectTab(false);
    round?.abort();
    historyNav = null;
    onKey = null;
    const heading = element('div', '', 'page-title');
    heading.append(element('h1', '小题狂练'));
    if (books.length > 1) {
      const select = element('select');
      select.setAttribute('aria-label', '选择题库');
      for (const entry of books) select.add(new Option(entry.title, entry.deckId));
      select.value = book.deckId;
      select.onchange = () => changeBook(books.find(b => b.deckId === select.value));
      heading.append(select);
    } else heading.append(element('span', book.title));

    const card = element('section', '', 'card drill-home');
    const stats = element('div', '', 'drill-stats');
    const buttons = element('div', '', 'drill-modes');
    const mix = action('跨课狂练（10 题）', () => start({ lessons }), 'primary');
    const longer = action('狂练 20 题', () => start({ lessons, count: 20 }));
    const weak = action('漏洞专攻', () => start({ lessons, mode: 'weak' }));
    const wrong = action('', () => start({ lessons, mode: 'wrong', count: 20 }));
    buttons.append(mix, longer, weak, wrong);

    const rows = lessonDrillSummary(bank, drill);
    const progress = rows.map(row => ({
      ...row,
      learned: row.mastered,
      total: row.totalPoints
    }));
    const picker = lessonButtons(book.deckId, progress, lessons, (scope, selected) => {
      lessons = scope;
      const sum = key => selected.reduce((total, row) => total + row[key], 0);
      const range = formatLessonScope(scope) + ' · ' + sum('questionCount') + ' 题';
      const mastered = sum('mastered');
      const total = sum('totalPoints');
      stats.replaceChildren(element('strong', range), element('span', '已熟练 ' + mastered + ' / ' + total + ' 个考点'));
      weak.disabled = mastered === total;
      const count = sum('wrongCount');
      wrong.textContent = '错题回炉（' + count + ' 题）';
      wrong.disabled = count === 0;
    });
    card.append(stats, picker, buttons);
    const content = [heading, card, pointMap(rows)];
    if (tabs.children.length) content.unshift(tabs);
    page.replaceChildren(...content);
  }

  function start(options) {
    round?.abort();
    const questions = buildDrillRound(bank, drill, options);
    if (!questions.length) return home();

    const before = drill;
    const results = [];
    let liveCard;
    let liveKey;

    round = new AbortController();
    historyNav = createHistoryNav({
      signal: AbortSignal.any([signal, round.signal]),
      getLabel: ({ question, isCorrect }, i) => {
        const result = isCorrect ? '答对了' : '答错了';
        return `${i + 1} · ${result} · ${question.fullJp}`;
      },
      onChange(item, index, total) {
        if (!item) {
          page.replaceChildren(liveCard);
          onKey = liveKey;
          liveCard = null;
          return;
        }

        if (!liveCard) {
          liveCard = page.firstElementChild;
          liveKey = onKey;
        }

        const { question } = item;
        const card = element('article', '', 'card drill-card drill-review');
        const title = `回看第 ${index + 1} / ${total} 题 · 第 ${question.lesson} 课 · ${types[question.type]}`;
        card.append(historyNav.bar(element('span', title)));
        showPrompt(card, question, false);
        card.append(reveal(item));
        page.replaceChildren(card);

        onKey = event => {
          if (event.key !== ' ') return;
          event.preventDefault();
          speak(question.fullJp, { rate: settings.speechRate });
        };
      }
    });

    function next() {
      if (round.signal.aborted || historyNav.current) return;
      if (results.length) historyNav.push(results.at(-1));
      if (results.length === questions.length) {
        const report = summarizeRound(results, bank, before, drill);
        summary(report, options);
        return;
      }
      const question = questions[results.length];
      ask(question, questions.length, results, next);
    }

    next();
  }

  function showPrompt(card, question, answering) {
    const { type, prompt, kana, hint, cn } = question;
    if (type === 'dialogue' && hint) card.append(element('p', hint, 'drill-scene'));
    if (type === 'order') card.append(element('h2', cn));
    if (prompt) {
      const line = element('h2');
      line.append(rubyText(prompt, kana, settings.furiganaMode, answering));
      if (type === 'dialogue') line.append(' ', audio(prompt, '朗读对方台词'));
      card.append(line);
    }
    if (type !== 'dialogue' && hint) card.append(element('p', hint, 'kind'));
  }

  function ask(question, total, results, next) {
    const { type, lesson, source } = question;
    const mode = settings.furiganaMode;
    const card = element('article', '', 'card drill-card');
    const count = '第 ' + (results.length + 1) + ' / ' + total + ' 题';
    const label = [count, '第 ' + lesson + ' 课', types[type], source].join(' · ');
    const top = historyNav.bar(element('span', label), action('退出本轮', home));
    card.append(top);
    showPrompt(card, question, true);

    const answers = element('div', '', 'answers');
    const error = element('p');
    error.setAttribute('role', 'alert');
    let answered = false;

    function submit(given) {
      if (answered || signal.aborted || !card.isConnected) return;
      if (historyNav.current) return;
      const isCorrect = checkDrillAnswer(question, given);
      try {
        drill = saveDrill(question, isCorrect);
      } catch {
        error.textContent = '本题未能保存，请检查浏览器存储后重新提交。';
        return;
      }
      answered = true;
      const result = { question, given, isCorrect };
      results.push(result);
      const feedback = reveal(result, results.length === total, next);
      card.replaceChildren(top, feedback);
    }

    if (type === 'order') card.append(orderBoard(question, mode, submit));
    else {
      question.options.forEach(({ text, kana }, i) => {
        const button = action('', () => submit(text), 'option');
        button.append(element('small', String(i + 1)), rubyText(text, kana, mode, true));
        answers.append(button);
      });
      card.append(answers);
    }
    card.append(error);
    page.replaceChildren(card);
    card.tabIndex = -1;
    card.focus();

    onKey = event => {
      if (answered || type === 'order' || !/^[1-4]$/.test(event.key)) return;
      event.preventDefault();
      answers.children[Number(event.key) - 1]?.click();
    };
  }

  function reveal({ question, given, isCorrect }, last, next) {
    const { fullJp, fullKana, cn, explanation, relatedWords, pointId } = question;
    const box = element('div', '', 'drill-feedback');
    const answer = Array.isArray(given) ? given.join('') : given;
    const status = isCorrect ? '答对了' : '答错了';
    const result = isCorrect && next ? status : status + '，你的答案是「' + answer + '」';
    box.append(element('strong', result, isCorrect ? 'feedback' : 'drill-miss'));
    const line = element('h2');
    const read = audio(fullJp, '朗读完整原句');
    line.append(rubyText(fullJp, fullKana, settings.furiganaMode), ' ', read);
    box.append(line, element('p', cn, 'translation'), element('p', explanation));

    const tags = element('div', '', 'related-words');
    for (const word of relatedWords) tags.append(element('span', word));
    const details = element('details');
    details.append(element('summary', '对应考点讲解'), pointInfo(bank.points.find(p => p.id === pointId)));
    box.append(tags, details);
    if (!next) return box;

    const forward = action(last ? '查看本轮诊断' : '下一题', next, 'primary next');
    box.append(forward);
    onKey = event => {
      if (event.key === ' ') {
        event.preventDefault();
        read.click();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        forward.click();
      }
    };
    return box;
  }

  function summary(report, options) {
    onKey = null;
    const { total, correct, weakPoints, newlyMastered, byLesson } = report;
    const card = element('article', '', 'card drill-summary');
    const rate = Math.round(correct * 100 / total);
    historyNav.setLiveLabel('返回本轮诊断');
    card.append(historyNav.bar(element('h1', '本轮诊断')));
    card.append(element('h2', '答对 ' + correct + ' / ' + total + ' 题 · 正确率 ' + rate + '%'));
    const scores = element('div', '', 'drill-scores');
    for (const row of byLesson) {
      scores.append(element('span', '第 ' + row.lesson + ' 课　' + row.correct + '/' + row.total));
    }
    card.append(scores);

    if (weakPoints.length) {
      card.append(element('h3', '本轮漏洞'));
      for (const point of weakPoints) {
        const misses = point.wrongCount ? '错 ' + point.wrongCount + ' 题' : '仍有漏洞';
        card.append(element('p', '第 ' + point.lesson + ' 课 · ' + point.title + ' · ' + misses));
      }
      const pointIds = weakPoints.map(p => p.id);
      card.append(action('专刷这些漏洞考点', () => start({ lessons: 0, pointIds }), 'primary'));
    }
    if (newlyMastered.length) {
      card.append(element('h3', '恭喜，新掌握了 ' + newlyMastered.length + ' 个考点'));
      for (const point of newlyMastered) card.append(element('p', point.title));
    }
    const controls = element('div', '', 'exam-actions');
    controls.append(action('再来一轮', () => start(options)), action('返回刷题首页', home));
    card.append(controls);
    page.replaceChildren(card);
  }

  window.addEventListener('keydown', event => {
    if (setsTab) return;
    if (event.repeat || event.isComposing || event.ctrlKey) return;
    if (event.altKey || event.metaKey) return;
    if (event.target.closest?.('nav, summary, select') && ['Enter', ' '].includes(event.key)) return;
    if (historyNav?.handleKey(event, true)) return;
    if (event.target.closest?.('.controls button')) return;
    onKey?.(event);
  }, { signal });

  page.addEventListener('study-update', event => {
    settings = event.detail.settings;
    drill = event.detail.drill || { points: {}, wrong: {} };
    sets = event.detail.sets || {};
    refreshSets?.(sets, settings);
    if (!page.querySelector('.drill-home')) return;
    const open = page.querySelector('.drill-map').open;
    home();
    page.querySelector('.drill-map').open = open;
  });
  await changeBook(book);
}
