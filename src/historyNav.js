import { action, element } from './visual.js';

export function createHistoryState() {
  const items = [];
  let cursor = null;

  function goTo(index) {
    const inRange = Number.isInteger(index) && index >= 0 && index < items.length;
    if (index === null || inRange) cursor = index;
  }

  function backList() {
    const end = cursor ?? items.length;
    return items.slice(0, end).map((item, index) => ({ index, item })).reverse();
  }

  function forwardList(liveLabel) {
    if (cursor === null) return [];
    const start = cursor + 1;
    const list = items.slice(start).map((item, i) => ({ index: start + i, item }));
    list.push({ index: null, label: liveLabel });
    return list;
  }

  return {
    items,
    get cursor() { return cursor; },
    get current() { return cursor === null ? null : items[cursor]; },
    push(item) { items.push(item); },
    canBack: () => (cursor ?? items.length) > 0,
    canForward: () => cursor !== null,
    backList,
    forwardList,
    goTo,
    goBack: () => goTo((cursor ?? items.length) - 1),
    goForward() {
      if (cursor !== null) goTo(cursor + 1 === items.length ? null : cursor + 1);
    },
    goLive: () => goTo(null)
  };
}

export function createHistoryNav({ liveLabel = '回到现题', getLabel, onChange, signal }) {
  const state = createHistoryState();
  const group = element('div', '', 'history-nav');
  const menu = element('div', '', 'history-menu');
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  let timer;
  let restoreBar;
  const back = arrow('←', '后退', 'history-back', state.goBack, state.backList);
  const forward = arrow('→', '前进', 'history-forward', state.goForward, () => state.forwardList(liveLabel));
  const live = action('回现题', () => move(state.goLive), 'replay history-live');
  group.append(back, forward, live, menu);

  function update() {
    back.disabled = !state.canBack();
    forward.disabled = !state.canForward();
    live.hidden = state.cursor === null;
  }

  function closeMenu() {
    clearTimeout(timer);
    menu.hidden = true;
    back.setAttribute('aria-expanded', 'false');
    forward.setAttribute('aria-expanded', 'false');
  }

  function move(step) {
    closeMenu();
    const before = state.cursor;
    step();
    if (before === state.cursor) return;
    update();
    if (state.cursor === null) restoreBar?.();
    onChange(state.current, state.cursor, state.items.length);
  }

  // 回看时只借走导航按钮，回到现题时放回原顶栏。
  function bar(title, ...buttons) {
    const row = element('div', '', 'controls');
    const actions = element('div', '', 'bar-actions');
    const mount = () => actions.replaceChildren(group, ...buttons);
    if (state.cursor === null) restoreBar = mount;
    mount();
    row.append(title, actions);
    return row;
  }

  function arrow(symbol, name, style, step, list) {
    let suppress = false;
    const button = action(symbol, () => {
      if (!suppress && !button.disabled) move(step);
      suppress = false;
    }, 'replay ' + style);
    button.title = name + '（长按或右键选择历史）';
    button.setAttribute('aria-label', name);
    button.setAttribute('aria-haspopup', 'menu');

    function open() {
      if (button.disabled || signal?.aborted) return;
      closeMenu();
      suppress = true;
      const entries = list().map(({ item, index, label }) => {
        const text = index === null ? label : getLabel(item, index);
        const entry = action(text, () => move(() => state.goTo(index)), 'history-entry');
        entry.setAttribute('role', 'menuitem');
        return entry;
      });
      menu.replaceChildren(...entries);
      menu.hidden = false;
      menu.scrollTop = 0;
      button.setAttribute('aria-expanded', 'true');
    }

    button.onpointerdown = event => {
      if (button.disabled || event.button > 0) return;
      closeMenu();
      suppress = false;
      if (event.isTrusted) button.setPointerCapture?.(event.pointerId);
      timer = setTimeout(open, 450);
      button.onpointermove = pointer => {
        const distance = Math.hypot(pointer.clientX - event.clientX, pointer.clientY - event.clientY);
        if (distance <= 10) return;
        suppress = true;
        // 浏览器可能延后送达移动事件，菜单已经展开时也要收起。
        closeMenu();
      };
    };
    button.onpointerup = button.onpointercancel = () => {
      clearTimeout(timer);
      button.onpointermove = null;
    };
    button.oncontextmenu = event => {
      event.preventDefault();
      open();
    };
    return button;
  }

  function outside(event) {
    if (!menu.hidden && !group.contains?.(event.target)) closeMenu();
  }

  function editing(event) {
    return event.target?.closest?.('input, textarea, select, [contenteditable="true"]');
  }

  function handleKey(event, enter = false) {
    if (event.defaultPrevented || event.isComposing || event.repeat) return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;
    if (editing(event)) return false;
    if (!menu.hidden) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu();
      }
      return true;
    }
    if (group.isConnected === false) return false;
    const advance = event.key === 'ArrowRight' || (enter && event.key === 'Enter');
    if (event.key === 'ArrowLeft' && state.canBack()) move(state.goBack);
    else if (advance && state.canForward()) move(state.goForward);
    else if (event.key === 'Escape' && state.canForward()) move(state.goLive);
    else return false;
    event.preventDefault();
    return true;
  }

  globalThis.document?.addEventListener?.('pointerdown', outside, { signal });
  globalThis.document?.addEventListener?.('click', outside, { signal });
  globalThis.document?.addEventListener?.('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden && !editing(event)) {
      closeMenu();
      event.preventDefault();
      event.stopPropagation();
    }
  }, { signal });
  signal?.addEventListener('abort', closeMenu, { once: true });
  closeMenu();
  update();

  return {
    element: group,
    get length() { return state.items.length; },
    get current() { return state.current; },
    push(item) {
      closeMenu();
      state.push(item);
      update();
    },
    goLive: () => move(state.goLive),
    setLiveLabel(text) { liveLabel = text; },
    bar,
    handleKey,
    closeMenu
  };
}
