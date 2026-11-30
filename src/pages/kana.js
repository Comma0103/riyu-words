const types = ['清音', '浊音·半浊音', '拗音'];
const modes = ['平片同显', '只看平假名', '只看片假名'];

function switches(label, name, choices, selected) {
  const buttons = choices.map(([value, title]) => `
    <label>
      <input type="radio" name="${name}" value="${value}" ${value === selected ? 'checked' : ''}>
      <span>${title}</span>
    </label>`);
  return `<div class="switches" role="radiogroup" aria-label="${label}">${buttons.join('')}</div>`;
}

export async function renderKanaPage(container, { settings, speak }) {
  let kana;
  try {
    const response = await fetch(new URL('../../data/kana.json', import.meta.url));
    if (!response.ok) throw new Error('读取失败');
    kana = await response.json();
  } catch {
    container.textContent = '五十音表读取失败，请刷新页面重试。';
    return;
  }

  const rate = settings.speechRate === 0.75 ? '0.75' : '1';
  const rates = [['1', '1.0x'], ['0.75', '0.75x']];
  const typeChoices = types.map(type => [type, type]);
  const modeChoices = ['both', 'hira', 'kata'].map((value, index) => [value, modes[index]]);
  container.innerHTML = `
    <div class="page-title">
      <h1>五十音随身表</h1>
      <div class="rate">语速 ${switches('语速', 'speechRate', rates, rate)}</div>
    </div>
    <div class="card chart">
      <div class="controls">
        ${switches('假名分类', 'type', typeChoices, types[0])}
        ${switches('显示模式', 'mode', modeChoices, 'both')}
      </div>
      <div class="kana-grid" lang="ja" data-mode="both"></div>
      <div class="selection" hidden>
        <div class="reading" aria-live="polite"></div>
        <button class="replay" aria-label="重播选中的假名">🔊 重播</button>
      </div>
    </div>
    <details class="card notes">
      <summary>汉字字源速记总表与拼读小贴士</summary>
      <p>平假名来自汉字的草书，片假名多取自汉字的局部笔画。</p>
      <p>长音把元音延长一拍，如「おばあさん」中的「あ」。</p>
      <p>促音「っ」占一拍，准备好下一个辅音再发出来，如「きって」。</p>
      <p>拨音「ん」也占一拍，读鼻音，口形会随下一个音变化，如「さんぽ」。</p>
      <div class="origins"></div>
    </details>`;

  const grid = container.querySelector('.kana-grid');
  const selection = container.querySelector('.selection');
  const reading = container.querySelector('.reading');
  let selected;
  let speechRate = Number(rate);

  function drawGrid(type) {
    const items = kana.filter(item => item.type === type);
    const rows = [...new Set(items.map(item => item.row))];
    grid.classList.toggle('contracted', type === '拗音');
    grid.replaceChildren();
    selection.hidden = true;
    selected = null;
    for (const item of items) {
      const button = document.createElement('button');
      button.style.gridRow = rows.indexOf(item.row) + 1;
      button.style.gridColumn = type === '拗音' ? item.col / 2 + 1 : item.col + 1;
      button.setAttribute('aria-pressed', 'false');
      button.innerHTML = `
        <span class="glyphs"><b class="hira">${item.hira}</b><b class="kata">${item.kata}</b></span>
        <small>${item.romaji}</small>`;
      button.onclick = () => {
        speak(item.hira, { rate: speechRate });
        grid.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        selected = item;
        selection.hidden = false;
        reading.innerHTML = `
          <strong lang="ja">${item.hira} ${item.kata}</strong> <small>${item.romaji}</small>
          <span>${item.origin}</span>`;
      };
      grid.append(button);
    }
  }

  container.querySelector('.replay').onclick = () => speak(selected.hira, { rate: speechRate });
  container.addEventListener('change', ({ target }) => {
    if (target.name === 'type') drawGrid(target.value);
    if (target.name === 'mode') grid.dataset.mode = target.value;
    if (target.name === 'speechRate') speechRate = Number(target.value);
  });

  container.querySelector('.origins').innerHTML = types.map(type => {
    const entries = kana.filter(item => item.type === type);
    const lines = entries.map(item => `<li><b lang="ja">${item.hira}</b> · ${item.origin}</li>`);
    return `<h2>${type}</h2><ul>${lines.join('')}</ul>`;
  }).join('');
  drawGrid(types[0]);
}
