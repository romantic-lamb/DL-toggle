// 채팅별 토글 (DL-toggle) — 본체
// 이 파일만 설치해도 동작하고, DL-toggle.js(껍데기)로 설치하면 켤 때마다 최신 본체를 받아 온다.
// 프리셋 프롬프트 블록의 켬/끔을 채팅마다 따로 기억한다.
//  - 프리셋 편집 화면의 토글 = 기본값 (모든 채팅 공통)
//  - 장면 패널 › "채팅별 토글"에서 바꾼 것 = 이 채팅에서만

export const manifest = {
  id: 'dl-toggle',
  name: '채팅별 토글',
  version: '0.1.1',
  author: 'romantic-lamb',
  description: '프리셋 프롬프트 토글을 채팅마다 따로 켜고 끕니다.',
};

export async function activate(api) {
  const S = api.data;
  const store = api.store;

  // base[프리셋id][블록id]  = 기본 켬/끔
  // chats[채팅id][프리셋id][블록id] = 이 채팅에서만 다른 값
  const base = (await store.get('base', {})) || {};
  const chats = (await store.get('chats', {})) || {};
  const applied = {}; // 지금 프리셋에 실제로 넣어 둔 값 (메모리)
  let curId = null;
  let saveT = null;

  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { store.set('base', base); store.set('chats', chats); }, 150);
  };

  const asChat = (x) => {
    if (!x) return null;
    if (typeof x === 'string') return S.get('chats', x) || null;
    if (x.chat) return asChat(x.chat);
    if (x.id && Array.isArray(x.charIds)) return x;
    return null;
  };
  const current = () => { try { return asChat(api.chat.current()); } catch { return null; } };
  const presetOf = (chat) => { try { return chat ? S.presetFor(chat) : null; } catch { return null; } };
  const blocksOf = (p) => (Array.isArray(p?.blocks) ? p.blocks.filter((b) => b && b.id) : []);

  // 처음 보는 프리셋·블록의 기본값을 적어 둔다
  function ensureBase(p) {
    const m = base[p.id] || (base[p.id] = {});
    const seen = new Set();
    let dirty = false;
    for (const b of blocksOf(p)) {
      seen.add(b.id);
      if (!(b.id in m)) { m[b.id] = !!b.enabled; dirty = true; }
    }
    for (const k of Object.keys(m)) if (!seen.has(k)) { delete m[k]; dirty = true; }
    if (dirty) save();
    return m;
  }

  // 모든 프리셋을 기본값으로 돌리고, 지금 채팅의 프리셋에만 채팅 값을 덮는다
  function sync(chat) {
    chat = asChat(chat);
    curId = chat ? chat.id : null;
    const mine = presetOf(chat);
    for (const p of S.presets || []) {
      if (!p || !p.id) continue;
      const b0 = ensureBase(p);
      const ov = (mine && mine.id === p.id && chats[chat.id] && chats[chat.id][p.id]) || {};
      const ap = (applied[p.id] = {});
      for (const b of blocksOf(p)) {
        const want = b.id in ov ? !!ov[b.id] : !!b0[b.id];
        if (!!b.enabled !== want) b.enabled = want;
        ap[b.id] = want;
      }
    }
  }

  // 프리셋 편집 화면에서 직접 바꾼 토글은 기본값으로 받아들인다
  function onPresetSaved(p) {
    if (!p || !p.id || !Array.isArray(p.blocks)) {
      const alive = new Set((S.presets || []).map((x) => x.id));
      for (const k of Object.keys(base)) if (!alive.has(k)) { delete base[k]; delete applied[k]; }
      save();
      return;
    }
    const known = !!base[p.id];
    const b0 = ensureBase(p);
    const ap = applied[p.id] || (applied[p.id] = {});
    const ov = curId && chats[curId] && chats[curId][p.id];
    if (known) {
      for (const b of blocksOf(p)) {
        const now = !!b.enabled;
        if (b.id in ap && ap[b.id] !== now) {
          b0[b.id] = now;
          if (ov) delete ov[b.id];
        }
        ap[b.id] = now;
      }
      save();
    }
  }

  function setOne(chat, p, b, on) {
    const b0 = ensureBase(p);
    const c = chats[chat.id] || (chats[chat.id] = {});
    const ov = c[p.id] || (c[p.id] = {});
    if (on === !!b0[b.id]) delete ov[b.id]; else ov[b.id] = on;
    if (!Object.keys(ov).length) delete c[p.id];
    if (!Object.keys(c).length) delete chats[chat.id];
    save();
    sync(chat);
  }

  // ───────── 이벤트
  const later = (fn) => setTimeout(fn, 0);
  api.on('ready', () => sync(current()));
  api.on('chat:open', (x) => { sync(asChat(x) || current()); later(() => sync(current())); });
  api.on('route', () => later(() => sync(current())));
  api.on('generate:start', (x) => sync(asChat(x) || current() || curId));
  api.on('presets', onPresetSaved);
  api.on('chat:deleted', (id) => { if (id && chats[id]) { delete chats[id]; save(); } });
  api.on('data:imported', () => later(() => sync(current())));
  sync(current());

  // ───────── 패널
  const el = (tag, props, ...kids) => {
    const [t, ...cls] = tag.split('.');
    const n = document.createElement(t || 'div');
    if (cls.length) n.className = cls.join(' ');
    for (const [k, v] of Object.entries(props || {})) {
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k in n) n[k] = v; else n.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
    return n;
  };

  api.style(`
.dlt{display:flex;flex-direction:column;gap:8px;font-size:.92em}
.dlt-head{display:flex;justify-content:space-between;gap:8px;align-items:baseline;opacity:.8}
.dlt-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.dlt-in{flex:1;min-width:0;padding:6px 8px;border-radius:8px;border:1px solid color-mix(in srgb,currentColor 22%,transparent);background:transparent;color:inherit;font:inherit}
.dlt-list{display:flex;flex-direction:column;max-height:46vh;overflow:auto;border:1px solid color-mix(in srgb,currentColor 16%,transparent);border-radius:10px}
.dlt-item{display:flex;gap:8px;align-items:center;padding:7px 10px;cursor:pointer;border-bottom:1px solid color-mix(in srgb,currentColor 9%,transparent)}
.dlt-item:last-child{border-bottom:0}
.dlt-item input{flex:none;width:17px;height:17px}
.dlt-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dlt-item.off .dlt-name{opacity:.5}
.dlt-tag{flex:none;font-size:.78em;padding:1px 6px;border-radius:99px;border:1px solid currentColor;opacity:.75;visibility:hidden}
.dlt-item.diff .dlt-tag{visibility:visible}
.dlt-btn{padding:6px 10px;border-radius:8px;border:1px solid color-mix(in srgb,currentColor 25%,transparent);background:transparent;color:inherit;font:inherit;cursor:pointer}
.dlt-hint{opacity:.65;font-size:.88em;margin:0}
`);

  function renderPanel(chat) {
    chat = asChat(chat) || current();
    const root = el('div.dlt');
    const draw = () => {
      root.replaceChildren();
      const p = presetOf(chat);
      if (!chat || !p) { root.append(el('p.dlt-hint', {}, '채팅을 열면 여기에 프리셋 토글이 보여요.')); return; }
      sync(chat);
      const b0 = ensureBase(p);
      const ov = () => (chats[chat.id] && chats[chat.id][p.id]) || {};
      const blocks = blocksOf(p);
      const count = el('span');
      const list = el('div.dlt-list');
      let q = '', onlyDiff = false;

      const fill = () => {
        const n = Object.keys(ov()).length;
        count.textContent = n ? `이 채팅만 다름 ${n}개` : '기본값 그대로';
        list.replaceChildren();
        const rows = blocks.filter((b) => {
          const name = String(b.name || b.kind || '').toLowerCase();
          return (!q || name.includes(q)) && (!onlyDiff || b.id in ov());
        });
        if (!rows.length) { list.append(el('p.dlt-hint', { style: 'padding:10px' }, '보여 줄 토글이 없어요.')); return; }
        for (const b of rows) {
          const box = el('input', { type: 'checkbox', checked: !!b.enabled });
          const row = el('label.dlt-item', {}, box, el('span.dlt-name', { title: b.name || b.kind || '' }, b.name || b.kind || '(이름 없음)'), el('span.dlt-tag', {}, '이 채팅만'));
          const mark = () => { row.classList.toggle('diff', b.id in ov()); row.classList.toggle('off', !b.enabled); };
          box.addEventListener('change', () => {
            setOne(chat, p, b, box.checked);
            mark();
            const m = Object.keys(ov()).length;
            count.textContent = m ? `이 채팅만 다름 ${m}개` : '기본값 그대로';
          });
          mark();
          list.append(row);
        }
      };

      const search = el('input.dlt-in', { type: 'search', placeholder: '토글 이름 찾기', oninput: () => { q = search.value.trim().toLowerCase(); fill(); } });
      const diffBox = el('input', { type: 'checkbox', onchange: () => { onlyDiff = diffBox.checked; fill(); } });

      const others = Object.keys(chats).filter((id) => id !== chat.id && chats[id][p.id] && Object.keys(chats[id][p.id]).length && S.get('chats', id));
      const pick = el('select.dlt-in', {
        onchange: () => {
          const src = chats[pick.value] && chats[pick.value][p.id];
          if (!src) return;
          const c = chats[chat.id] || (chats[chat.id] = {});
          c[p.id] = {};
          for (const b of blocks) if (b.id in src && !!src[b.id] !== !!b0[b.id]) c[p.id][b.id] = !!src[b.id];
          save(); sync(chat); draw();
          api.toast('토글을 가져왔어요.', 'ok');
        },
      }, el('option', { value: '' }, '다른 채팅에서 가져오기…'), others.map((id) => el('option', { value: id }, S.get('chats', id).name || id)));

      const reset = el('button.dlt-btn', {
        type: 'button',
        onclick: () => {
          if (chats[chat.id]) { delete chats[chat.id][p.id]; if (!Object.keys(chats[chat.id]).length) delete chats[chat.id]; }
          save(); sync(chat); draw();
        },
      }, '기본값으로 되돌리기');

      const makeBase = el('button.dlt-btn', {
        type: 'button',
        onclick: async () => {
          if (!(await api.confirm('지금 켜진 상태를 이 프리셋의 기본값으로 저장할까요? 따로 설정하지 않은 다른 채팅도 이 상태를 따라요.', '저장'))) return;
          for (const b of blocks) b0[b.id] = !!b.enabled;
          if (chats[chat.id]) { delete chats[chat.id][p.id]; if (!Object.keys(chats[chat.id]).length) delete chats[chat.id]; }
          save(); sync(chat);
          try { await S.save('presets', p, true); } catch (e) { console.warn('[채팅별 토글]', e); }
          draw();
        },
      }, '지금 상태를 기본값으로');

      fill();
      root.append(
        el('div.dlt-head', {}, el('strong', {}, p.name || '프리셋'), count),
        el('div.dlt-row', {}, search, el('label.dlt-row', {}, diffBox, '다른 것만')),
        list,
        el('div.dlt-row', {}, reset, makeBase),
        others.length ? pick : null,
        el('p.dlt-hint', {}, '여기서 바꾼 토글은 이 채팅에서만 적용돼요. 프리셋 편집 화면에서 바꾼 토글은 기본값이 돼요.'),
      );
    };
    draw();
    return root;
  }

  api.panel({ id: 'toggles', title: '채팅별 토글', icon: 'note', render: (chat) => renderPanel(chat) });

  // 끌 때: 프리셋을 기본값으로 돌려놓는다
  return () => {
    clearTimeout(saveT);
    store.set('base', base); store.set('chats', chats);
    for (const p of S.presets || []) {
      const b0 = base[p && p.id];
      if (!b0) continue;
      let changed = false;
      for (const b of blocksOf(p)) if (b.id in b0 && !!b.enabled !== !!b0[b.id]) { b.enabled = !!b0[b.id]; changed = true; }
      if (changed) { try { S.save('presets', p, true); } catch { /* 메모리만 되돌림 */ } }
    }
  };
}
