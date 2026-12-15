import { prefetchWordAudio, spokenWord } from './audio.js';
import { createHistoryNav } from './historyNav.js';
import { kanaIndex } from './kanaPractice.js';
import { buildSetRound, checkSetAnswer, setItemStatus, setSummary, summarizeSetRound } from './sets.js';
import { action, element, rubyText } from './visual.js';

const modes = { mix: '混合专练', choice: '防坑四选一', listen: '听音闪电选', type: '假名/罗马音直打' };

function wordFor(set, item) {
  const useKana = set.askKind === 'reading' && item.kana.length >= 2;
  return { kanji: useKana ? item.kana : item.jp, kana: item.kana };
}

function statusBadge(status, count) {
  const text = count === undefined ? status : status + ' ' + count;
  const badge = element('span', text, 'point-status');
  badge.dataset.status = status;
  return badge;
}

function trapTag() {
  return element('span', '雷区', 'point-status trap-tag');
}

function switches(labels, selected, change, style) {
  const row = element('div', '', style);
  for (const [name, label] of Object.entries(labels)) {
    const button = action(label, () => {
      for (const other of row.children) other.setAttribute('aria-pressed', other === button);
      change(name);
    });
    button.setAttribute('aria-pressed', name === selected);
    row.append(button);
  }
  return row;
}

function magnet(set, stats, open) {
  const button = action('', open, 'magnet');
  button.dataset.theme = set.theme;
  const header = element('span', '', 'magnet-top');
  header.append(element('span', set.icon, 'magnet-icon'), element('span', set.lessonTag));
  const label = '已熟 ' + stats.mastered + ' / ' + stats.total;
  const progress = element('progress');
  progress.max = stats.total;
  progress.value = stats.mastered;
  progress.setAttribute('aria-label', label);
  const footer = element('span', label, 'magnet-count');
  if (stats.weak) footer.append(element('span', '● 易错 ' + stats.weak, 'drill-miss'));
  button.append(header, element('strong', set.title), footer, progress);
  return button;
}

function instructions() {
  const details = element('details', '', 'card notes');
  details.append(
    element('summary', '练法与快捷键说明'),
    element('p', '混合专练会轮换三种题型。答对比答错多至少 3 次，且连续答对至少 2 次，就算已熟。'),
    element('p', '按 1–4 选答案。直打可用假名或罗马音，按回车提交。听音题和答题后按空格复听。'),
    element('p', '答后按回车继续。点左右箭头回看或前进，长按或右键选题，点「回现题」继续练。')
  );
  return details;
}

export function renderSetsView(page, { tabs, categories, kana, settings, setsSave, saveSet, speak, signal }) {
  const index = kanaIndex(kana);
  let set;
  let mode;
  let filter;
  let round;

  function play(item) {
    const word = wordFor(set, item);
    const text = set.askKind === 'reading' ? item.kana : spokenWord(word);
    return speak(text, { word, rate: settings.speechRate });
  }

  function audio(item) {
    const button = action('🔊', () => play(item));
    button.setAttribute('aria-label', '朗读' + item.jp);
    return button;
  }

  function spelling(item) {
    const line = element('strong');
    line.append(rubyText(item.jp, item.kana, settings.furiganaMode), '（' + item.kana + '）');
    return line;
  }

  function wall() {
    round?.abort();
    set = null;
    const section = element('section', '', 'sets-wall');
    const title = element('div', '', 'page-title');
    const grid = element('div', '', 'magnet-grid');
    let mastered = 0;
    let total = 0;
    for (const category of categories) {
      const stats = setSummary(category, setsSave);
      mastered += stats.mastered;
      total += stats.total;
      grid.append(magnet(category, stats, () => {
        set = category;
        mode = 'mix';
        filter = 'all';
        overview();
        tabs.scrollIntoView?.({ block: 'nearest' });
      }));
    }
    title.append(element('h1', '冰箱贴墙'), element('span', '总已熟 ' + mastered + ' / ' + total));
    section.append(title, grid);
    page.replaceChildren(tabs, section);
  }

  function referenceTable() {
    const block = element('section', '', 'card set-reference');
    const top = element('div', '', 'controls');
    const table = element('table', '', 'set-table');
    table.setAttribute('aria-label', '整组速查对照表');

    function showRows(value) {
      filter = value;
      table.replaceChildren();
      for (const item of set.items) {
        const status = setItemStatus(setsSave[item.id]);
        if (filter === 'weak' && !item.trap && status !== '易错') continue;

        const row = element('tr');
        const cue = element('th', item.cue);
        cue.scope = 'row';
        const tags = element('div', '', 'set-tags');
        tags.append(statusBadge(status));
        if (item.trap) tags.append(trapTag());
        cue.append(tags);

        const info = element('td');
        info.append(spelling(item), element('div', item.tip, 'translation'));
        const read = element('td');
        read.append(audio(item));
        row.append(cue, info, read);
        table.append(row);
      }
    }

    const labels = { all: '全部', weak: '只看雷区/易错' };
    top.append(element('h2', '整组速查对照表'), switches(labels, filter, showRows, 'exam-actions'));
    showRows(filter);
    block.append(top, table);
    return block;
  }

  function overview() {
    round?.abort();
    prefetchWordAudio(set.items.slice(0, 12).map(item => wordFor(set, item)));
    const section = element('section', '', 'set-overview');
    const header = element('div', '', 'page-title');
    header.append(element('h1', set.icon + ' ' + set.title), element('span', set.lessonTag));
    const card = element('div', '', 'card');
    const stats = setSummary(set, setsSave);
    const counts = element('div', '', 'set-tags');
    counts.append(statusBadge('已熟', stats.mastered), statusBadge('练习中', stats.practicing));
    counts.append(statusBadge('易错', stats.weak), statusBadge('未练', stats.unseen));

    const picker = switches(modes, mode, value => { mode = value; }, 'drill-modes');
    const buttons = element('div', '', 'exam-actions set-start');
    const weak = '只刷雷区/易错（' + stats.trapWeak + ' 项）';
    const practice = action(weak, () => start({ mode, weakOnly: true, count: 0 }));
    practice.disabled = !stats.trapWeak;
    buttons.append(action('开始练习（10 题）', () => start({ mode }), 'primary'), practice);
    card.append(counts, picker, buttons);

    section.append(action('← 返回冰箱贴墙', wall), header, element('p', set.summary), card);
    section.append(referenceTable(), instructions());
    page.replaceChildren(tabs, section);
  }

  function feedback({ question, given, isCorrect }) {
    const { item, options } = question;
    const box = element('div', '', 'drill-feedback');
    const answer = options.find(option => option.value === given)?.text ?? given;
    const result = isCorrect ? '答对了' : '答错了，你的答案是「' + answer + '」';
    box.append(element('strong', result, isCorrect ? 'feedback' : 'drill-miss'));
    const heading = element('h2');
    heading.append(spelling(item), ' ', audio(item));
    box.append(heading);
    if (item.alts?.length) box.append(element('p', '也可以读作 ' + item.alts.join('、')));
    const cue = element('p', item.cue, 'translation');
    if (item.trap) cue.append(' ', trapTag());
    box.append(cue, element('p', item.tip, 'drill-scene'));
    return box;
  }

  function prompt(card, question, submit) {
    const { kind, item, options, askKind } = question;
    if (kind === 'listen') {
      const listen = element('div', '', 'set-listen');
      listen.append(element('h2', '听音选含义'), action('🔊 重听', () => play(item)));
      card.append(listen);
    } else {
      card.append(element('h2', item.cue));
      if (askKind === 'reading') card.append(element('div', item.jp, 'word'));
    }

    if (kind === 'type') {
      const form = element('form', '', 'set-type');
      const input = element('input');
      input.type = 'text';
      input.placeholder = '输入假名或罗马音，回车提交';
      input.setAttribute('aria-label', input.placeholder);
      input.autocomplete = 'off';
      input.spellcheck = false;
      const button = element('button', '提交', 'primary');
      button.type = 'submit';
      form.onsubmit = event => {
        event.preventDefault();
        submit(input.value);
      };
      form.append(input, button);
      card.append(form);
      return input;
    }

    const answers = element('div', '', 'answers');
    options.forEach(({ text, value, kana }, i) => {
      const button = action('', () => submit(value), 'option');
      const label = kana ? rubyText(text, kana, settings.furiganaMode, true) : text;
      button.append(element('small', String(i + 1)), label);
      answers.append(button);
    });
    card.append(answers);
    return card;
  }

  function summary(nav, report, options) {
    const { correct, total, wrongItems, newlyMastered } = report;
    const card = element('article', '', 'card drill-summary set-summary');
    nav.setLiveLabel('返回本轮小结');
    card.append(nav.bar(element('h1', '本轮小结')));
    const rate = Math.round(100 * correct / total);
    card.append(element('h2', '答对 ' + correct + ' / ' + total + ' 题 · 正确率 ' + rate + '%'));

    if (wrongItems.length) {
      card.append(element('h3', '本轮错题'));
      for (const item of wrongItems) {
        const row = element('p', item.cue + '　');
        row.append(spelling(item), ' ', audio(item));
        card.append(row);
      }
      const itemIds = wrongItems.map(item => item.id);
      const label = '再刷本轮错题（' + itemIds.length + ' 项）';
      card.append(action(label, () => start({ mode, itemIds, count: 0 }), 'primary next'));
    }

    if (newlyMastered.length) {
      card.append(element('h3', '恭喜，本轮新掌握 ' + newlyMastered.length + ' 项'));
      card.append(element('p', newlyMastered.map(item => item.jp).join('、')));
    }
    const controls = element('div', '', 'exam-actions');
    controls.append(action('再来一轮', () => start(options)), action('返回本类总览', overview));
    controls.append(action('返回冰箱贴墙', wall));
    card.append(controls);
    return card;
  }

  function start(options) {
    round?.abort();
    const questions = buildSetRound(set, setsSave, options);
    if (!questions.length) return overview();
    prefetchWordAudio(questions.map(q => wordFor(set, q.item)));

    round = new AbortController();
    const roundSignal = AbortSignal.any([signal, round.signal]);
    const before = setsSave;
    const results = [];
    let liveCard;
    let onKey;

    function title(question, number) {
      const label = '第 ' + number + ' / ' + questions.length + ' 题';
      return label + ' · ' + set.title + ' · ' + modes[question.kind];
    }

    const nav = createHistoryNav({
      signal: roundSignal,
      getLabel({ question, isCorrect }, i) {
        return (i + 1) + (isCorrect ? ' · 答对了 · ' : ' · 答错了 · ') + question.item.jp;
      },
      onChange(result, i) {
        if (!result) {
          page.replaceChildren(liveCard);
          liveCard.querySelector('input')?.focus();
          return;
        }
        const review = element('article', '', 'card drill-card set-card set-review');
        const label = '回看' + title(result.question, i + 1);
        review.append(nav.bar(element('span', label)), feedback(result));
        page.replaceChildren(review);
      }
    });

    function next() {
      if (roundSignal.aborted || nav.current) return;
      if (results.length) nav.push(results.at(-1));
      if (results.length === questions.length) {
        onKey = null;
        const report = summarizeSetRound(results, set, before, setsSave);
        liveCard = summary(nav, report, options);
        page.replaceChildren(liveCard);
        return;
      }

      const question = questions[results.length];
      const card = element('article', '', 'card drill-card set-card');
      const label = element('span', title(question, results.length + 1));
      const top = nav.bar(label, action('退出本轮', overview));
      const error = element('p');
      error.setAttribute('role', 'alert');
      let answered = false;

      function submit(given) {
        if (answered || nav.current || roundSignal.aborted) return;
        const isCorrect = checkSetAnswer(question, given, index);
        try {
          setsSave = saveSet(question.item, isCorrect);
        } catch {
          error.textContent = '本题未能保存，请检查浏览器存储后重新提交。';
          return;
        }
        answered = true;
        const result = { question, given, isCorrect };
        results.push(result);
        const box = feedback(result);
        const last = results.length === questions.length;
        box.append(action(last ? '查看本轮小结' : '下一题', next, 'primary next'));
        card.replaceChildren(top, box);
        card.focus();
      }

      liveCard = card;
      card.tabIndex = -1;
      card.append(top);
      const focus = prompt(card, question, submit);
      card.append(error);
      page.replaceChildren(card);
      focus.focus();
      if (question.kind === 'listen') play(question.item);

      onKey = event => {
        const { key } = event;
        if (key === ' ' && (answered || question.kind === 'listen')) play(question.item);
        else if (answered && key === 'Enter') next();
        else if (!answered && /^[1-4]$/.test(key) && question.options.length) {
          submit(question.options[Number(key) - 1].value);
        } else return;
        event.preventDefault();
      };
    }

    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest?.('input, textarea, select, nav')) return;
      if (nav.handleKey(event, true)) return;
      if (event.target.closest?.('.controls button')) return;
      if (nav.current) {
        if (event.key === ' ') {
          event.preventDefault();
          play(nav.current.question.item);
        }
      } else onKey?.(event);
    }, { signal: roundSignal });
    next();
  }

  wall();
  return (latest, preferences) => {
    if (page.querySelector('.drill-card')) return;
    settings = preferences;
    setsSave = latest;
    if (page.querySelector('.sets-wall')) wall();
    if (page.querySelector('.set-overview')) overview();
  };
}
