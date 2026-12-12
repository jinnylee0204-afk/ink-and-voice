// 로그인·회원 정보·녹음 저장 (Supabase 온라인 저장소)
// 어느 기기에서 로그인해도 같은 사진·녹음·피드백이 보여요.
// ⚠ 이 파일은 누구나 볼 수 있어요. 아래 키는 공개용(publishable)이라 괜찮아요.
//    비밀 키(secret / service_role)는 절대 여기에 넣지 마세요.
//    누가 무엇을 볼 수 있는지는 Supabase의 권한 규칙(supabase/setup.sql)이 지켜요.
const SB_URL = 'https://ufxtzskjbnuhmrowbvih.supabase.co';
const SB_KEY = 'sb_publishable_3ViuR6cBdcs_0pRuxwcQSQ_EbnUxkjC';

// '로그인 상태 유지'를 체크하면 브라우저를 닫아도 로그인이 남고, 아니면 창을 닫을 때 로그아웃돼요
const REMEMBER_KEY = 'iv:remember';
const remembered = () => { try { return localStorage.getItem(REMEMBER_KEY) !== '0'; } catch { return true; } };
const sb = supabase.createClient(SB_URL, SB_KEY, {
  auth: { storage: remembered() ? window.localStorage : window.sessionStorage, persistSession: true, autoRefreshToken: true },
});

// 아이디로 로그인하지만 Supabase는 이메일 형식이 필요해서 내부용 주소를 만들어요 (메일은 보내지 않아요)
const loginEmail = id => `${id.trim().toLowerCase()}@ink-and-voice.app`;
// Supabase 비밀번호는 6자 이상이어야 해서 앞에 고정 글자를 붙여요 (예전 4자리 비밀번호도 그대로 쓸 수 있게)
const loginPw = pw => 'iv-' + pw;

// Supabase 표의 한 줄 → 화면에서 쓰는 모양
const toAcc = p => p && ({
  uid: p.id, id: p.login_id, role: p.role, name: p.name, nameKo: p.name_ko || '', school: p.school || '', grade: p.grade || '',
  email: p.email || '', phone: p.phone || '', advisor: p.advisor || 'Teacher', level: p.level || '', avatar: p.avatar || null,
  marketing: !!p.marketing, marketingAt: p.marketing_at, joinedAt: p.joined_at,
});
const toRec = r => ({
  id: r.id, student: r.student, date: r.date, title: r.title, script: r.script || '', done: r.done !== false,
  feedback: r.feedback || '', feedbackBy: r.feedback_by || '', feedbackAt: r.feedback_at || '', feedbackSeenAt: r.feedback_seen_at || '',
  videoPath: r.video_path || null, createdAt: r.created_at,
});
const REC_COLS = { title: 'title', script: 'script', done: 'done', date: 'date', feedback: 'feedback', feedbackBy: 'feedback_by',
  feedbackAt: 'feedback_at', feedbackSeenAt: 'feedback_seen_at', videoPath: 'video_path' };
const PROFILE_COLS = { name: 'name', nameKo: 'name_ko', school: 'school', grade: 'grade', email: 'email', phone: 'phone',
  level: 'level', avatar: 'avatar', marketing: 'marketing', marketingAt: 'marketing_at' };
const mapCols = (obj, cols) => Object.fromEntries(Object.entries(obj).filter(([k]) => cols[k]).map(([k, v]) => [cols[k], v]));
const must = ({ data, error }) => { if (error) throw error; return data; };

let mePromise = null;
const Auth = {
  sb,
  // 지금 로그인한 사람 (없으면 null)
  ready() {
    return mePromise ??= (async () => {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return null;
      const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
      if (error) throw error;
      if (!data) { await sb.auth.signOut(); return null; }   // 삭제된 회원
      return toAcc(data);
    })();
  },
  // 페이지 문지기: 로그인 안 했으면 로그인 화면으로, 역할이 다르면 맞는 페이지로 보내요
  async guard(role) {
    const de = document.documentElement; de.style.visibility = 'hidden';
    try {
      const me = await this.ready();
      if (!me) { location.replace('login.html'); return new Promise(() => {}); }
      if (role && me.role !== role) { location.replace(this.home(me)); return new Promise(() => {}); }
      return me;
    } catch (e) {
      Recording.log('auth');
      document.body.innerHTML = '<p style="padding:40px;font-size:18px;line-height:1.8">서버에 연결하지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.</p>';
      return new Promise(() => {});
    } finally { de.style.visibility = ''; }
  },
  // 저장 직전 세션을 갱신하되, 다른 학생의 세션으로 초안을 업로드하지 않아요.
  async ensureUser(uid) {
    let { data, error } = await sb.auth.getSession();
    if (error) throw error;
    let session = data.session;
    if (session && session.expires_at && session.expires_at * 1000 < Date.now() + 60000) {
      const refreshed = await sb.auth.refreshSession();
      if (refreshed.error) throw refreshed.error;
      session = refreshed.data.session;
    }
    if (!session) throw Recording.fault('AUTH_REQUIRED');
    if (session.user.id !== uid) throw Recording.fault('WRONG_ACCOUNT');
    return session;
  },
  async reauthenticate(uid, id, pw) {
    // 아이디는 편집할 수 없고 원래 학생의 세션으로만 재개해요.
    const { data, error } = await sb.auth.signInWithPassword({ email: loginEmail(id), password: loginPw(pw) });
    if (error) throw Recording.fault('AUTH_REQUIRED');
    if (data.user.id !== uid) { await sb.auth.signOut(); throw Recording.fault('WRONG_ACCOUNT'); }
    mePromise = null;
  },
  // 학년 표시: { school: '초등', grade: 2 } → '초등학교 2학년'
  gradeText(a) { const s = { '초등': '초등학교', '중등': '중학교', '고등': '고등학교' }[a && a.school]; return s ? `${s} ${a.grade}학년` : ''; },
  // 목록용 이름: 'Bomi (보미)'
  label(a) { return a.nameKo ? `${a.name} (${a.nameKo})` : a.name; },
  // 로그인 후 이동할 때 주소 뒤에 시간을 붙여요 → 브라우저가 예전에 저장해 둔 화면 대신 항상 최신 화면을 불러와요
  home(acc) { return (acc && acc.role === 'teacher' ? 'teacher.html' : 'index.html') + '?t=' + Date.now(); },

  async exists(id) { return !!must(await sb.rpc('login_id_taken', { lid: id.trim().toLowerCase() })); },
  async register(info) {
    const id = info.id.trim().toLowerCase();
    try { if (await this.exists(id)) return { ok: false, error: '이미 사용 중인 아이디예요.' }; }
    catch { return { ok: false, error: '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' }; }
    const { error } = await sb.auth.signUp({ email: loginEmail(id), password: loginPw(info.pw), options: { data: {
      login_id: id, name: info.nameEn.trim(), name_ko: info.nameKo.trim(), school: info.school, grade: info.grade,
      email: info.email.trim(), phone: info.phone.trim(), marketing: !!info.marketing } } });
    if (error) return { ok: false, error: /registered|exists/i.test(error.message) ? '이미 사용 중인 아이디예요.' : '가입하지 못했어요: ' + error.message };
    await sb.auth.signOut();   // 가입 후에는 로그인 화면에서 직접 로그인해요
    return { ok: true, acc: { id } };
  },
  async login(id, pw, remember) {
    try {
      localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
      // 다른 저장 공간에 남은 예전 로그인 정보는 지워요 (다른 사람으로 로그인되는 일 방지)
      const other = remember ? sessionStorage : localStorage;
      Object.keys(other).filter(k => k.startsWith('sb-')).forEach(k => other.removeItem(k));
    } catch {}
    // 로그인 유지 여부에 맞는 저장 공간을 쓰는 새 연결로 로그인해요
    const client = supabase.createClient(SB_URL, SB_KEY, { auth: { storage: remember ? localStorage : sessionStorage, persistSession: true } });
    const { data, error } = await client.auth.signInWithPassword({ email: loginEmail(id), password: loginPw(pw) });
    if (error) return { error: /invalid/i.test(error.message) ? '아이디 또는 비밀번호가 맞지 않아요.' : '로그인하지 못했어요: ' + error.message };
    const { data: p } = await client.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
    if (!p) { await client.auth.signOut(); return { error: '삭제되었거나 준비되지 않은 계정이에요. 선생님께 문의해 주세요.' }; }
    return { acc: toAcc(p) };
  },
  // 비밀번호 바꾸기 (로그인한 본인)
  async changePassword(pw) {
    const { error } = await sb.auth.updateUser({ password: loginPw(pw) });
    if (error) throw error;
  },
  async logout() {
    try { await sb.auth.signOut(); } catch {}
    location.href = 'login.html';
  },

  // ----- 회원 정보 -----
  async students() {
    return must(await sb.from('profiles').select('*').eq('role', 'student').order('joined_at', { ascending: false })).map(toAcc);
  },
  async updateProfile(uid, changes) { must(await sb.from('profiles').update(mapCols(changes, PROFILE_COLS)).eq('id', uid)); },
  // 회원 완전 삭제 (선생님만): 영상 파일 → 계정(회원 정보·녹음 기록도 함께) 순서로 지워요
  async removeMember(uid) {
    const files = must(await sb.storage.from('videos').list(uid, { limit: 1000 })) || [];
    if (files.length) must(await sb.storage.from('videos').remove(files.map(f => `${uid}/${f.name}`)));
    must(await sb.rpc('delete_member', { target: uid }));
    return true;
  },
};

// ----- 녹음 -----
const Cloud = {
  async list(studentUid) {
    let q = sb.from('records').select('*').order('created_at', { ascending: false });
    if (studentUid) q = q.eq('student', studentUid);
    return must(await q).map(toRec);
  },
  // 새 녹음: 영상 파일 먼저 올리고, 성공하면 목록에 추가해요
  async add(studentUid, rec, blob, onProgress) {
    await Auth.ensureUser(studentUid);
    // An acknowledged record is immutable here: retries must not erase teacher feedback.
    const existing = must(await sb.from('records').select('*').eq('id', rec.id).eq('student', studentUid).maybeSingle());
    if (existing) return toRec(existing);
    let videoPath = null;
    if (blob) {
      if (!blob.size) throw Recording.fault('NO_DATA');
      if (blob.size > 52428800) throw Recording.fault('TOO_LARGE');
      const normalized = await Recording.normalize(blob);
      blob = normalized.blob;
      const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await value.arrayBuffer())), n => n.toString(16).padStart(2, '0')).join('');
      const hash = await digest(blob);
      videoPath = `${studentUid}/${rec.id}-${hash}.${normalized.info.extension}`;
      onProgress?.('영상 올리는 중…');
      const bucket = sb.storage.from('videos');
      const { error } = await bucket.upload(videoPath, blob, { contentType: blob.type, upsert: false });
      if (error) {
        // A response may be lost after the upload succeeded. Verify bytes, never overwrite.
        const saved = await bucket.download(videoPath);
        if (saved.error || !saved.data || saved.data.size !== blob.size || await digest(saved.data) !== hash) throw error;
      }
    }
    onProgress?.('저장 확인 중…');
    const row = { id: rec.id, student: studentUid, ...mapCols({ title: rec.title, script: rec.script, date: rec.date, done: rec.done, videoPath }, REC_COLS) };
    if (rec.createdAt) row.created_at = rec.createdAt;
    must(await sb.from('records').upsert(row, { onConflict: 'id', ignoreDuplicates: true }));
    return toRec(must(await sb.from('records').select('*').eq('id', rec.id).eq('student', studentUid).single()));
  },
  // Fresh authenticated download on every click; no expired signed URL or extension guessing.
  async download(path) {
    if (!path) throw Recording.fault('NO_DATA');
    const blob = must(await sb.storage.from('videos').download(path));
    return Recording.normalize(blob);
  },

  async update(id, changes) { must(await sb.from('records').update(mapCols(changes, REC_COLS)).eq('id', id)); },
  async remove(rec) {
    if (rec.videoPath) await sb.storage.from('videos').remove([rec.videoPath]).catch(() => {});
    must(await sb.from('records').delete().eq('id', rec.id));
  },
  // 영상 보기용 임시 주소 (1시간 동안 유효). download에 파일 이름을 주면 내려받기 주소가 돼요
  async videoUrl(path, download) {
    if (!path) return null;
    const { data, error } = await sb.storage.from('videos').createSignedUrl(path, 3600, download ? { download } : undefined);
    return error ? null : data.signedUrl;
  },
};
