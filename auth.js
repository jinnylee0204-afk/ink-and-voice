// 계정 목록 (임시: 서버가 생기면 서버 인증으로 교체)
// role: 'student' → 학생 페이지(index.html), 'teacher' → 선생님 페이지(teacher.html)
// ⚠ 이 파일은 누구나 볼 수 있어요. 테스트용 비밀번호만 넣어 주세요.
const ACCOUNTS = [
  { id: 'teacher', pw: 'teacher1234', role: 'teacher', name: 'Teacher' },
  // name = 영어 이름(크게 보여요), nameKo = 한국 이름
  { id: 'demo', pw: '0000', role: 'student', name: 'Demo', nameKo: '데모', school: '초등', grade: 3, advisor: 'Teacher' },
];

// 회원가입한 학생 (지금은 이 브라우저에만 저장돼요 — 서버가 생기면 서버로 옮겨야 해요)
const REG_KEY = 'accounts:registered';
const readRegistered = () => { try { return JSON.parse(localStorage.getItem(REG_KEY)) || []; } catch { return []; } };
// 선생님이 삭제한 기본(테스트) 계정 아이디 — 위 ACCOUNTS 목록에서 빼고 보여줘요
const DEL_KEY = 'accounts:deleted';
const readDeleted = () => { try { return JSON.parse(localStorage.getItem(DEL_KEY)) || []; } catch { return []; } };

const Auth = {
  all() { const del = new Set(readDeleted()); return [...ACCOUNTS.filter(a => !del.has(a.id)), ...readRegistered()]; },
  current() {
    try {
      const id = sessionStorage.getItem('loginId') || localStorage.getItem('loginId');
      const acc = this.all().find(a => a.id === id);
      if (!acc) return null;
      // 선생님이 바꾼 Speaking Grade가 있으면 그걸 보여줘요
      const level = localStorage.getItem(`profile:${acc.id}:level`);
      return level ? { ...acc, level } : acc;
    } catch { return null; }
  },
  students() { return this.all().filter(a => a.role === 'student'); },
  // 학년 표시: { school: '초등', grade: 2 } → '초등학교 2학년'
  gradeText(a) { const s = { '초등': '초등학교', '중등': '중학교', '고등': '고등학교' }[a && a.school]; return s ? `${s} ${a.grade}학년` : ''; },
  // 목록용 이름: 'Bomi (보미)'
  label(a) { return a.nameKo ? `${a.name} (${a.nameKo})` : a.name; },
  registered() { return readRegistered(); },
  updateRegistered(id, changes) {
    const list = readRegistered(), acc = list.find(a => a.id === id); if (!acc) return false;
    Object.assign(acc, changes); localStorage.setItem(REG_KEY, JSON.stringify(list)); return true;
  },
  removeRegistered(id) { localStorage.setItem(REG_KEY, JSON.stringify(readRegistered().filter(a => a.id !== id))); },
  // 회원 완전 삭제 (선생님만): 계정 + 녹음 기록 + 영상 파일 + 프로필 설정을 모두 지워요
  async removeMember(id) {
    const me = this.current(); if (!me || me.role !== 'teacher') return false;
    const acc = this.all().find(a => a.id === id); if (!acc || acc.role !== 'student') return false;
    let recIds = [];
    try { recIds = (JSON.parse(localStorage.getItem(`${id}:records`)) || []).map(r => r.id); } catch {}
    if (readRegistered().some(a => a.id === id)) this.removeRegistered(id);
    if (ACCOUNTS.some(a => a.id === id)) localStorage.setItem(DEL_KEY, JSON.stringify([...new Set([...readDeleted(), id])]));
    Object.keys(localStorage).filter(k => k.startsWith(`${id}:`) || k.startsWith(`profile:${id}:`)).forEach(k => localStorage.removeItem(k));
    if (recIds.length) await new Promise(res => {
      try {
        const r = indexedDB.open('reading-rec', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('videos');
        r.onsuccess = () => { const t = r.result.transaction('videos', 'readwrite'); recIds.forEach(k => t.objectStore('videos').delete(k));
          t.oncomplete = t.onerror = () => { r.result.close(); res(); }; };
        r.onerror = () => res();
      } catch { res(); }
    });
    return true;
  },
  // 로그인 후 이동할 때 주소 뒤에 시간을 붙여요 → 브라우저가 예전에 저장해 둔 화면 대신 항상 최신 화면을 불러와요
  home(acc) { return (acc && acc.role === 'teacher' ? 'teacher.html' : 'index.html') + '?t=' + Date.now(); },
  exists(id) { return this.all().some(a => a.id === id.trim().toLowerCase()); },
  register(info) {
    const id = info.id.trim().toLowerCase();
    if (this.exists(id)) return { ok: false, error: '이미 사용 중인 아이디예요.' };
    const acc = { id, pw: info.pw, role: 'student', name: info.nameEn.trim(), nameKo: info.nameKo.trim(), school: info.school, grade: info.grade,
      email: info.email.trim(), phone: info.phone.trim(), advisor: 'Teacher', level: '', joinedAt: new Date().toISOString(),
      privacyAgreedAt: new Date().toISOString(), marketing: !!info.marketing, marketingAt: info.marketing ? new Date().toISOString() : null };
    try { localStorage.setItem(REG_KEY, JSON.stringify([...readRegistered(), acc])); }
    catch { return { ok: false, error: '저장에 실패했어요. 브라우저 저장 공간을 확인해 주세요.' }; }
    return { ok: true, acc };
  },
  login(id, pw, remember) {
    const acc = this.all().find(a => a.id === id.trim().toLowerCase() && a.pw === pw);
    if (!acc) return null;
    try {
      sessionStorage.removeItem('loginId'); localStorage.removeItem('loginId');
      (remember ? localStorage : sessionStorage).setItem('loginId', acc.id);
    } catch {}
    return acc;
  },
  logout() {
    try { sessionStorage.removeItem('loginId'); localStorage.removeItem('loginId'); } catch {}
    location.href = 'login.html';
  },
};
