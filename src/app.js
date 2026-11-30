import { speak } from './audio.js';
import { loadSave, saveSave } from './store.js';
import { renderKanaPage } from './pages/kana.js';

const main = document.querySelector('#app-main');
const nav = document.querySelector('nav');
const readyAt = { study: 2, decks: 3, grammar: 4, settings: 3 };

function showPage(button) {
  nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
  button.setAttribute('aria-current', 'page');
  const page = document.createElement('section');
  main.replaceChildren(page);
  if (button.dataset.page === 'kana') {
    let settings = { speechRate: 1.0 };
    try {
      settings = loadSave().settings;
    } catch {
      console.warn('本地存档读取失败，本次使用默认语速。');
    }
    renderKanaPage(page, { settings, speak });
  } else {
    page.className = 'card placeholder';
    page.textContent = `阶段 ${readyAt[button.dataset.page]} 完成后可用`;
  }
}

nav.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button && !button.hasAttribute('aria-current')) showPage(button);
});

main.addEventListener('change', event => {
  if (event.target.name !== 'speechRate') return;
  try {
    const data = loadSave();
    data.settings.speechRate = Number(event.target.value);
    saveSave(data);
  } catch {
    console.warn('本次语速已切换，但未能保存。');
  }
});

showPage(nav.querySelector('[data-page="kana"]'));
