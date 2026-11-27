// 배경 10개 + 단색 7개 + 머리띠 4개 (모두 코드로 그린 SVG 일러스트)
(() => {
  const wrap = (inner, defs = '') =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="960" height="720" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${inner}</svg>`;
  const grad = (id, stops, vertical = true) =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops.map((c, i) =>
      `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  const seeded = seed => () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  const cloud = (x, y, s = 1) => `<g fill="#fff" opacity=".95"><circle cx="${x}" cy="${y}" r="${14 * s}"/><circle cx="${x + 16 * s}" cy="${y - 8 * s}" r="${17 * s}"/><circle cx="${x + 34 * s}" cy="${y}" r="${13 * s}"/><rect x="${x}" y="${y}" width="${34 * s}" height="${12 * s}" rx="${6 * s}"/></g>`;

  function newYork() {
    const r = seeded(7); let s = '';
    for (let x = -10; x < 410;) { const w = 18 + r() * 18, h = 80 + r() * 90; s += `<rect x="${x}" y="${290 - h}" width="${w}" height="${h}" fill="#a9bad3"/>`; x += w + 2; }
    for (let x = -5; x < 410;) {
      const w = 26 + r() * 22, h = 60 + r() * 110, y = 300 - h;
      if (x > 165 && x < 235) { x = 236; continue; }
      s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#4d5d7c"/>`;
      for (let wy = y + 8; wy < 285; wy += 12) for (let wx = x + 4; wx < x + w - 6; wx += 8)
        if (r() > .35) s += `<rect x="${wx}" y="${wy}" width="4" height="6" fill="#ffe08a" opacity=".85"/>`;
      x += w + 3;
    }
    s += `<g fill="#3a4762"><rect x="182" y="120" width="36" height="180"/><rect x="190" y="92" width="20" height="30"/><rect x="196" y="66" width="8" height="28"/><rect x="199" y="34" width="2" height="34"/></g>`;
    for (let wy = 128; wy < 290; wy += 10) for (let wx = 186; wx < 214; wx += 7) if (r() > .3) s += `<rect x="${wx}" y="${wy}" width="3" height="5" fill="#ffe08a" opacity=".85"/>`;
    return wrap(`<rect width="400" height="300" fill="url(#g)"/>${cloud(40, 50)}${cloud(300, 40, .8)}${s}<rect y="290" width="400" height="10" fill="#2e3a52"/>`,
      grad('g', ['#86bff0', '#cfe6fa', '#f8e3cc']));
  }

  function flowerField() {
    const r = seeded(3); let s = '';
    const cols = ['#ff8fb1', '#ffd54f', '#ff6f61', '#ffffff', '#c39bff', '#ffa94d'];
    for (let i = 0; i < 170; i++) {
      const y = 175 + r() * 130, x = r() * 410 - 5, k = .4 + (y - 175) / 90, c = pick(r, cols), p = 4 * k;
      s += `<g><circle cx="${x - p}" cy="${y}" r="${p}" fill="${c}"/><circle cx="${x + p}" cy="${y}" r="${p}" fill="${c}"/><circle cx="${x}" cy="${y - p}" r="${p}" fill="${c}"/><circle cx="${x}" cy="${y + p}" r="${p}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${p * .7}" fill="#ffcc33"/></g>`;
    }
    return wrap(`<rect width="400" height="300" fill="url(#g)"/><circle cx="330" cy="60" r="28" fill="#fff2a8"/>${cloud(50, 55)}${cloud(180, 35, .7)}
      <ellipse cx="90" cy="200" rx="200" ry="50" fill="#a5dc8f"/><ellipse cx="330" cy="205" rx="200" ry="55" fill="#93d27d"/><rect y="200" width="400" height="100" fill="#7cc46a"/>${s}`,
      grad('g', ['#a8dcff', '#f2fbff']));
  }

  function bookstore() {
    const r = seeded(11); let s = '';
    const cols = ['#c0392b', '#2e86de', '#f6b93b', '#38ada9', '#8e44ad', '#e58e26', '#f8f1e5', '#1e3799', '#78e08f', '#e55039'];
    for (let row = 0; row < 4; row++) {
      const base = 66 + row * 72;
      for (let x = 12; x < 388;) {
        const w = 7 + r() * 9, h = 38 + r() * 20;
        if (x + w > 388) break;
        s += `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${pick(r, cols)}"/><rect x="${x + 1.5}" y="${base - h + 6}" width="${w - 3}" height="2" fill="#fff" opacity=".35"/>`;
        x += w + (r() > .9 ? 6 : 1);
      }
      s += `<rect x="0" y="${base}" width="400" height="9" fill="#4a2f1b"/>`;
    }
    return wrap(`<rect width="400" height="300" fill="#7a5233"/><rect x="0" y="0" width="12" height="300" fill="#4a2f1b"/><rect x="388" y="0" width="12" height="300" fill="#4a2f1b"/>${s}<rect width="400" height="300" fill="url(#l)"/>`,
      `<radialGradient id="l" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#ffe7b0" stop-opacity=".35"/><stop offset="1" stop-color="#2b1a0e" stop-opacity=".35"/></radialGradient>`);
  }

  function sea() {
    let w = ''; for (let i = 0; i < 7; i++) { const y = 165 + i * 11; w += `<path d="M${-20 + (i % 2) * 20} ${y} q15 -5 30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0" stroke="#fff" stroke-width="1.5" fill="none" opacity=".45"/>`; }
    return wrap(`<rect width="400" height="300" fill="url(#g)"/><circle cx="320" cy="62" r="30" fill="#fff3a0"/>${cloud(60, 60)}${cloud(200, 45, .7)}
      <rect y="150" width="400" height="100" fill="url(#s)"/>${w}
      <g transform="translate(110 132)"><path d="M0 18 h40 l-6 8 h-28z" fill="#e74c3c"/><path d="M20 -16 v32 h-16z" fill="#fff"/><path d="M22 -10 v26 h12z" fill="#fbe7a1"/></g>
      <path d="M0 240 q100 -18 200 -4 t200 -6 v70 h-400z" fill="#f3dca2"/>`,
      grad('g', ['#6ec1f3', '#d5efff']) + grad('s', ['#2a8fd8', '#62c6ea']));
  }

  function space() {
    const r = seeded(5); let s = '';
    for (let i = 0; i < 140; i++) s += `<circle cx="${r() * 400}" cy="${r() * 300}" r="${r() * 1.3 + .3}" fill="#fff" opacity="${.4 + r() * .6}"/>`;
    return wrap(`<rect width="400" height="300" fill="url(#g)"/>${s}
      <circle cx="315" cy="85" r="36" fill="#ff9f68"/><path d="M290 70 q25 10 50 5" stroke="#e57c45" stroke-width="5" fill="none"/>
      <ellipse cx="315" cy="85" rx="62" ry="14" fill="none" stroke="#ffd8a8" stroke-width="5" transform="rotate(-18 315 85)"/>
      <circle cx="60" cy="230" r="22" fill="#cfd8ff"/><circle cx="54" cy="224" r="5" fill="#aab6f0"/><circle cx="68" cy="238" r="4" fill="#aab6f0"/>
      <path d="M90 50 l70 30" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".8"/>`,
      grad('g', ['#0b0f3a', '#2a1a5e', '#4b2a7a']));
  }

  function forest() {
    const r = seeded(9); let s = '';
    const layer = (n, base, h, col) => { for (let i = 0; i < n; i++) { const x = (i + r() * .6) * (420 / n) - 10, hh = h * (.8 + r() * .4), w = hh * .45;
      s += `<rect x="${x - 3}" y="${base - 8}" width="6" height="20" fill="#6b4a2f"/><polygon points="${x},${base - hh} ${x - w},${base} ${x + w},${base}" fill="${col}"/>`; } };
    layer(14, 190, 80, '#9fd1a8'); layer(10, 240, 110, '#5ea56c'); layer(7, 300, 150, '#3c7d4c');
    return wrap(`<rect width="400" height="300" fill="url(#g)"/><circle cx="80" cy="60" r="26" fill="#fffbd1"/>${s}`, grad('g', ['#cdeccf', '#f4fff2']));
  }

  function winter() {
    const r = seeded(13); let s = '';
    const house = (x, w, h, roof) => `<rect x="${x}" y="${250 - h}" width="${w}" height="${h}" fill="${roof}"/><polygon points="${x - 6},${250 - h} ${x + w / 2},${250 - h - w * .55} ${x + w + 6},${250 - h}" fill="#fff"/><rect x="${x + w * .3}" y="${250 - h * .7}" width="${w * .4}" height="${h * .35}" fill="#ffd56b"/>`;
    s += house(40, 60, 50, '#c0392b') + house(150, 50, 40, '#2e86de') + house(290, 70, 55, '#8e44ad');
    for (const x of [120, 230, 260, 375]) s += `<polygon points="${x},150 ${x - 22},250 ${x + 22},250" fill="#2f6b4f"/><polygon points="${x},150 ${x - 10},190 ${x + 10},190" fill="#fff"/>`;
    for (let i = 0; i < 90; i++) s += `<circle cx="${r() * 400}" cy="${r() * 300}" r="${r() * 2 + .8}" fill="#fff" opacity=".9"/>`;
    return wrap(`<rect width="400" height="300" fill="url(#g)"/><path d="M0 240 q120 -20 220 0 t180 -5 v65 h-400z" fill="#fff"/>${s}`, grad('g', ['#9dbde6', '#e9f2fb']));
  }

  function amusement() {
    let s = ''; const cx = 110, cy = 140, R = 85, cols = ['#ff6b81', '#ffd32a', '#1e90ff', '#2ed573', '#a55eea', '#ff9f43'];
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
      s += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#fff" stroke-width="2"/><rect x="${x - 7}" y="${y}" width="14" height="12" rx="3" fill="${cols[i % 6]}"/>`; }
    let tent = ''; for (let i = 0; i < 8; i++) tent += `<polygon points="300,120 ${240 + i * 15},175 ${255 + i * 15},175" fill="${i % 2 ? '#fff' : '#ff4757'}"/>`;
    const balloon = (x, y, c) => `<line x1="${x}" y1="${y + 14}" x2="${x - 4}" y2="${y + 50}" stroke="#555"/><ellipse cx="${x}" cy="${y}" rx="11" ry="14" fill="${c}"/>`;
    return wrap(`<rect width="400" height="300" fill="url(#g)"/>${cloud(250, 45)}${cloud(30, 30, .7)}
      <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#fff" stroke-width="5"/>${s}<circle cx="${cx}" cy="${cy}" r="8" fill="#ff6b81"/>
      <path d="M${cx} ${cy} L60 260 M${cx} ${cy} L160 260" stroke="#fff" stroke-width="6"/>
      ${tent}<rect x="248" y="175" width="104" height="60" fill="#ffeaa7"/><rect x="262" y="185" width="10" height="50" fill="#ff4757"/><rect x="295" y="185" width="10" height="50" fill="#ff4757"/><rect x="328" y="185" width="10" height="50" fill="#ff4757"/>
      ${balloon(220, 120, '#ff6b81')}${balloon(370, 100, '#1e90ff')}${balloon(385, 140, '#ffd32a')}
      <rect y="250" width="400" height="50" fill="#9ad48a"/>`, grad('g', ['#ffcfe4', '#fff2d6']));
  }

  function paris() {
    return wrap(`<rect width="400" height="300" fill="url(#g)"/><circle cx="90" cy="200" r="40" fill="#ffe2a0" opacity=".8"/>
      <g fill="#4a3b5c"><path d="M197 30 h6 l12 110 l20 80 l20 80 h-26 c-8 -36 -50 -36 -58 0 h-26 l20 -80 l20 -80z"/><rect x="180" y="135" width="40" height="8"/><rect x="164" y="215" width="72" height="9"/></g>
      <g fill="#5d4c72"><rect x="0" y="262" width="60" height="38"/><rect x="60" y="250" width="40" height="50"/><rect x="290" y="255" width="50" height="45"/><rect x="340" y="245" width="60" height="55"/><rect x="100" y="270" width="200" height="30"/></g>`,
      grad('g', ['#c9b6e4', '#ffc4a8', '#ffe0a3']));
  }

  function rainbow() {
    const cols = ['#ff9aa2', '#ffc8a2', '#fff1a6', '#b5ead7', '#a0d2f7', '#c7b3f5'];
    const arcs = cols.map((c, i) => { const R = 210 - i * 14; return `<path d="M${200 - R} 300 A${R} ${R} 0 0 1 ${200 + R} 300" stroke="${c}" stroke-width="14" fill="none"/>`; }).join('');
    return wrap(`<rect width="400" height="300" fill="url(#g)"/>${arcs}${cloud(-5, 280, 2)}${cloud(320, 280, 2)}${cloud(60, 60)}${cloud(280, 50, .8)}`, grad('g', ['#bde3ff', '#fde7f3']));
  }

  const scenes = [
    ['newyork', '뉴욕', newYork], ['flower', '꽃밭', flowerField], ['books', '서점', bookstore], ['sea', '바다', sea],
    ['space', '우주', space], ['forest', '숲', forest], ['winter', '눈 마을', winter], ['park', '놀이공원', amusement],
    ['paris', '파리', paris], ['rainbow', '무지개', rainbow],
  ];
  const colors = [
    ['white', '하얀색', '#ffffff'], ['yellow', '노란색', '#fff176'], ['sky', '하늘색', '#9fd3f5'], ['red', '빨강색', '#e53935'],
    ['pink', '연핑크', '#ffd1dc'], ['purple', '연보라', '#dcc6f0'], ['green', '연초록', '#c8ecc4'],
  ];

  // 머리띠: viewBox 200x140, 머리 위에 닿는 기준점 = (100, 130)
  const hb = inner => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 140" width="400" height="280">${inner}</svg>`;
  const band = c => `<path d="M18 132 Q100 96 182 132" stroke="${c}" stroke-width="11" fill="none" stroke-linecap="round"/>`;
  const headbands = [
    ['bunny', '토끼', hb(`<g transform="rotate(-14 66 70)"><ellipse cx="66" cy="62" rx="17" ry="52" fill="#fff" stroke="#e9d3da" stroke-width="3"/><ellipse cx="66" cy="66" rx="8" ry="38" fill="#ffb6c9"/></g>
      <g transform="rotate(14 134 70)"><ellipse cx="134" cy="62" rx="17" ry="52" fill="#fff" stroke="#e9d3da" stroke-width="3"/><ellipse cx="134" cy="66" rx="8" ry="38" fill="#ffb6c9"/></g>
      ${band('#ffffff')}<path d="M100 112 l-18 -10 v20z M100 112 l18 -10 v20z" fill="#ff7aa2"/><circle cx="100" cy="112" r="5" fill="#ff5c8d"/>`)],
    ['alien', '외계인', hb(`<path d="M72 116 Q60 70 50 34" stroke="#6ccf4a" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M128 116 Q140 70 150 34" stroke="#6ccf4a" stroke-width="5" fill="none" stroke-linecap="round"/>
      <circle cx="50" cy="30" r="15" fill="#b6ff6b" stroke="#6ccf4a" stroke-width="3"/><circle cx="150" cy="30" r="15" fill="#b6ff6b" stroke="#6ccf4a" stroke-width="3"/>
      <circle cx="45" cy="28" r="3.5" fill="#222"/><circle cx="55" cy="28" r="3.5" fill="#222"/><circle cx="145" cy="28" r="3.5" fill="#222"/><circle cx="155" cy="28" r="3.5" fill="#222"/>
      ${band('#6ccf4a')}`)],
    ['tiara', '공주 티아라', hb(`${band('#e3e3ef')}<path d="M38 128 L52 100 L66 114 L82 80 L100 52 L118 80 L134 114 L148 100 L162 128 Q100 108 38 128Z" fill="#f7f7ff" stroke="#c4c4dc" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="100" cy="86" r="10" fill="#ff6fa8" stroke="#fff" stroke-width="2"/><circle cx="80" cy="102" r="5" fill="#8fd3ff"/><circle cx="120" cy="102" r="5" fill="#8fd3ff"/>
      <circle cx="100" cy="52" r="4" fill="#fff" stroke="#c4c4dc"/><circle cx="52" cy="100" r="3.5" fill="#fff" stroke="#c4c4dc"/><circle cx="148" cy="100" r="3.5" fill="#fff" stroke="#c4c4dc"/>`)],
    ['crown', '왕관', hb(`<defs><linearGradient id="gd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe066"/><stop offset="1" stop-color="#e0a800"/></linearGradient></defs>
      <path d="M32 132 L32 66 L64 98 L100 40 L136 98 L168 66 L168 132Z" fill="url(#gd)" stroke="#b8860b" stroke-width="3" stroke-linejoin="round"/>
      <rect x="32" y="112" width="136" height="20" fill="#d49b00" stroke="#b8860b" stroke-width="3"/>
      <circle cx="100" cy="122" r="7" fill="#e53935"/><circle cx="66" cy="122" r="6" fill="#1e88e5"/><circle cx="134" cy="122" r="6" fill="#43a047"/>
      <circle cx="32" cy="64" r="7" fill="#fff3b0" stroke="#b8860b" stroke-width="2"/><circle cx="100" cy="38" r="8" fill="#fff3b0" stroke="#b8860b" stroke-width="2"/><circle cx="168" cy="64" r="7" fill="#fff3b0" stroke="#b8860b" stroke-width="2"/>`)],
  ];

  // 머리 곡선에 붙이는 부품: [svg 내용, viewBox 가로, 세로, { angle: 정수리 기준 각도, w: 머리폭 대비 크기, ay: 아래쪽 기준점, tilt, front }]
  const earL = `<ellipse cx="30" cy="78" rx="21" ry="66" fill="#fff" stroke="#e9d3da" stroke-width="4"/><ellipse cx="30" cy="84" rx="10" ry="48" fill="#ffb6c9"/>`;
  const bow = `<path d="M30 17 L6 4 V30Z M30 17 L54 4 V30Z" fill="#ff7aa2"/><circle cx="30" cy="17" r="7" fill="#ff5c8d"/>`;
  const antenna = flip => { const X = x => flip ? 60 - x : x;
    return `<path d="M${X(34)} 128 Q${X(32)} 70 ${X(22)} 30" stroke="#6ccf4a" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="${X(22)}" cy="22" r="17" fill="#b6ff6b" stroke="#6ccf4a" stroke-width="3"/><circle cx="${X(16)}" cy="20" r="4" fill="#222"/><circle cx="${X(28)}" cy="20" r="4" fill="#222"/>`; };
  const tiara = `<g transform="translate(-30 -42)"><path d="M38 128 L52 100 L66 114 L82 80 L100 52 L118 80 L134 114 L148 100 L162 128 Q100 108 38 128Z" fill="#f7f7ff" stroke="#c4c4dc" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="100" cy="86" r="10" fill="#ff6fa8" stroke="#fff" stroke-width="2"/><circle cx="80" cy="102" r="5" fill="#8fd3ff"/><circle cx="120" cy="102" r="5" fill="#8fd3ff"/>
      <circle cx="100" cy="52" r="4" fill="#fff" stroke="#c4c4dc"/><circle cx="52" cy="100" r="3.5" fill="#fff" stroke="#c4c4dc"/><circle cx="148" cy="100" r="3.5" fill="#fff" stroke="#c4c4dc"/></g>`;
  const crown = `<defs><linearGradient id="gd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe066"/><stop offset="1" stop-color="#e0a800"/></linearGradient></defs><g transform="translate(-30 -32)">
      <path d="M32 132 L32 66 L64 98 L100 40 L136 98 L168 66 L168 132Z" fill="url(#gd)" stroke="#b8860b" stroke-width="3" stroke-linejoin="round"/>
      <rect x="32" y="112" width="136" height="20" fill="#d49b00" stroke="#b8860b" stroke-width="3"/>
      <circle cx="100" cy="122" r="7" fill="#e53935"/><circle cx="66" cy="122" r="6" fill="#1e88e5"/><circle cx="134" cy="122" r="6" fill="#43a047"/>
      <circle cx="32" cy="64" r="7" fill="#fff3b0" stroke="#b8860b" stroke-width="2"/><circle cx="100" cy="38" r="8" fill="#fff3b0" stroke="#b8860b" stroke-width="2"/><circle cx="168" cy="64" r="7" fill="#fff3b0" stroke="#b8860b" stroke-width="2"/></g>`;
  const rigs = {
    bunny: { bandColor: '#ffffff', bandEdge: '#e2c7d0', parts: [
      [earL, 60, 150, { angle: -30, w: 0.3, ay: 0.9, tilt: -6 }], [earL, 60, 150, { angle: 30, w: 0.3, ay: 0.9, tilt: 6 }],
      [bow, 60, 34, { angle: 0, w: 0.22, ay: 0.5, front: true }]] },
    alien: { bandColor: '#6ccf4a', bandEdge: '#3f9a2a', parts: [
      [antenna(false), 60, 130, { angle: -32, w: 0.26, ay: 0.97, tilt: -4 }], [antenna(true), 60, 130, { angle: 32, w: 0.26, ay: 0.97, tilt: 4 }]] },
    tiara: { bandColor: '#e3e3ef', bandEdge: '#b4b4cc', parts: [[tiara, 140, 90, { angle: 0, w: 0.62, ay: 0.93, front: true }]] },
    crown: { bandColor: null, parts: [[crown, 140, 104, { angle: 0, w: 0.74, ay: 0.9, front: true }]] },
  };

  const toUrl = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const toImg = url => { const i = new Image(); i.src = url; return i; };

  window.EFFECTS = {
    backgrounds: [
      { id: 'none', name: '원본', type: 'none' },
      ...scenes.map(([id, name, fn]) => { const url = toUrl(fn()); return { id, name, type: 'scene', url, img: toImg(url) }; }),
      ...colors.map(([id, name, color]) => ({ id, name, type: 'color', color })),
    ],
    headbands: [
      { id: 'none', name: '없음' },
      ...headbands.map(([id, name, svg]) => {
        const rig = rigs[id];
        const parts = rig.parts.map(([inner, vw, vh, o]) => ({ ...o, ratio: vh / vw,
          img: toImg(toUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw * 3}" height="${vh * 3}">${inner}</svg>`)) }));
        return { id, name, url: toUrl(svg), bandColor: rig.bandColor, bandEdge: rig.bandEdge, parts };
      }),
    ],
  };
})();
