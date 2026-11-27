// 학생 계정 목록 (임시: 서버가 생기면 서버 인증으로 교체)
const ACCOUNTS = [
  { id: 'demo', pw: '0000', name: 'DEMO', advisor: 'Teacher', level: 'Intermediate (Raz kids I–Q)' },
];

const Auth = {
  current() {
    try {
      const id = sessionStorage.getItem('loginId') || localStorage.getItem('loginId');
      return ACCOUNTS.find(a => a.id === id) || null;
    } catch { return null; }
  },
  login(id, pw, remember) {
    const acc = ACCOUNTS.find(a => a.id === id.trim().toLowerCase() && a.pw === pw);
    if (!acc) return false;
    try { (remember ? localStorage : sessionStorage).setItem('loginId', acc.id); } catch {}
    return true;
  },
  logout() {
    try { sessionStorage.removeItem('loginId'); localStorage.removeItem('loginId'); } catch {}
    location.href = 'login.html';
  },
};
