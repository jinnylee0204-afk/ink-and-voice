// 계정 목록 (임시: 서버가 생기면 서버 인증으로 교체)
// role: 'student' → 학생 페이지(index.html), 'teacher' → 선생님 페이지(teacher.html)
// ⚠ 이 파일은 누구나 볼 수 있어요. 테스트용 비밀번호만 넣어 주세요.
const ACCOUNTS = [
  { id: 'teacher', pw: 'teacher1234', role: 'teacher', name: 'Teacher' },
  // name = 영어 이름(크게 보여요), nameKo = 한국 이름
  { id: 'bomi', pw: 'bomi1234', role: 'student', name: 'Bomi', nameKo: '보미', school: '초등', grade: 2, advisor: 'Teacher' },
  { id: 'demo', pw: '0000', role: 'student', name: 'Demo', nameKo: '데모', school: '초등', grade: 3, advisor: 'Teacher' },
];

// 회원가입한 학생 (지금은 이 브라우저에만 저장돼요 — 서버가 생기면 서버로 옮겨야 해요)
const REG_KEY = 'accounts:registered';
const readRegistered = () => { try { return JSON.parse(localStorage.getItem(REG_KEY)) || []; } catch { return []; } };

const Auth = {
  all() { return [...ACCOUNTS, ...readRegistered()]; },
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
  home(acc) { return acc && acc.role === 'teacher' ? 'teacher.html' : 'index.html'; },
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
