// Test-only synthetic media and an in-browser Supabase double. Never contacts a real project.
module.exports = function fixture(seed) {
  const student = { id: '11111111-1111-4111-8111-111111111111', login_id: 'test-student', role: 'student', name: 'Test Student' };
  const teacher = { id: '22222222-2222-4222-8222-222222222222', login_id: 'test-teacher', role: 'teacher', name: 'Test Teacher' };
  const initial = ['mp4', 'webm'].map(ext => ({ id: `legacy-${ext}`, student: student.id, title: `Legacy ${ext}`, date: '12. 10. 26', script: 'Synthetic test only.', feedback: 'Existing teacher feedback.', feedback_at: '2026-12-01', video_path: `legacy.${ext}`, created_at: '2026-12-01' }));
  const kept = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const keep = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  // Login state survives page navigation like a real session (test-only keys, synthetic accounts only).
  const state = window.testState = { session: kept('testSession') !== '0', expires: false, refreshes: 0, uploads: 0, rowWrites: 0, fail: '', devices: [], mediaMode: '', role: kept('testRole') || (/teacher|admin/.test(location.pathname) ? 'teacher' : 'student'), delayPermission: false, heldSave: null };
  const records = () => JSON.parse(localStorage.getItem('testRecords') || JSON.stringify(initial));
  const saveRecords = rows => localStorage.setItem('testRecords', JSON.stringify(rows));
  const blobs = new Map(Object.entries(seed).map(([ext, data]) => [`legacy.${ext}`, new Blob([Uint8Array.from(atob(data), c=>c.charCodeAt(0))], {type:`video/${ext}`})]));
  const blobFor = async key => {
    if (blobs.has(key)) return blobs.get(key);
    const str=localStorage.getItem('testBlob:'+key); if (!str) return null;
    return (await fetch(str)).blob();
  };
  const fail = () => ({ data: null, error: { status: 503, code: 'network', message: 'Sensitive data must never be logged' } });
  function query(table) {
    let filters=[], operation='select', value;
    const q={ select(){return q}, eq(k,v){filters.push([k,v]);return q}, order(){return q},
      upsert(v,opts){operation='upsert';value=v;state.lastUpsert=opts;return q}, update(v){operation='update';value=v;return q},
      delete(){operation='delete';return q}, maybeSingle(){return execute(true)}, single(){return execute(true)}, then(ok,no){return execute(false).then(ok,no)} };
    async function execute(single) {
      if (table==='profiles') {const profiles=[student,teacher].filter(r=>filters.every(([k,v])=>r[k]===v)); return {data:single?profiles[0]:profiles,error:null};}
      if (state.fail==='list' && operation==='select') return fail();
      let rows=records();
      if(operation==='upsert') {
        state.rowWrites++;
        if (state.fail==='row') {state.fail='';return fail();}
        if (state.fail==='hold') await new Promise(r=>state.heldSave=r);
        if(!rows.some(r=>r.id===value.id))rows.push({...value,created_at:new Date().toISOString(),feedback:''});
        saveRecords(rows);
        if(state.fail==='afterCommit'){state.fail='';return fail();}
        return {data:null,error:null};
      }
      if(operation==='update'){rows=rows.map(r=>filters.every(([k,v])=>r[k]===v)?{...r,...value}:r);saveRecords(rows);return {data:null,error:null};}
      if(operation==='delete'){rows=rows.filter(r=>!filters.every(([k,v])=>r[k]===v));saveRecords(rows);return {data:null,error:null};}
      rows=rows.filter(r=>filters.every(([k,v])=>r[k]===v));return {data:single?rows[0]||null:rows,error:null};
    }
    return q;
  }
  const session=()=>({user:{id:state.role==='teacher'?teacher.id:student.id},expires_at:state.expires?1:Date.now()/1000+3600});
  const client={ from:query, auth:{
    async getSession(){return {data:{session:state.session?session():null},error:null}},
    async refreshSession(){state.refreshes++;state.expires=false;return {data:{session:state.session?session():null},error:null}},
    async signInWithPassword({email,password}={}){if(email&&!/^test-(student|teacher)@/.test(email)||password==='iv-wrong')return {data:{user:null,session:null},error:{status:400,code:'invalid_credentials',message:'Invalid login credentials'}};if(email){state.role=email.startsWith('test-teacher')?'teacher':'student';keep('testRole',state.role);}state.session=true;keep('testSession','1');return {data:{user:session().user,session:session()},error:null}},
    async signOut(){state.session=false;keep('testSession','0');return {error:null}}
  },storage:{from:()=>({
    async upload(key,blob,opts){
      state.uploads++;state.lastUpload={key,type:blob.type,opts};
      if(state.fail==='upload'){state.fail='';return fail();}
      if(await blobFor(key))return {error:{statusCode:'409',code:'Duplicate'}};
      blobs.set(key,blob);
      const data=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob)});
      localStorage.setItem('testBlob:'+key,data);return {data:{path:key},error:null};
    },
    async download(key){if(!state.session)return {error:{status:401}};const blob=await blobFor(key);return blob?{data:blob,error:null}:fail()},
    async createSignedUrl(key){const blob=await blobFor(key);return blob&&state.session?{data:{signedUrl:URL.createObjectURL(blob)},error:null}:fail()},
    async remove(){return {data:[],error:null}}
  })}};
  window.supabase={createClient:()=>client};
  state.getRecords=records;state.putRecords=saveRecords;state.blobFor=blobFor;
  const supports = MediaRecorder.isTypeSupported.bind(MediaRecorder);
  MediaRecorder.isTypeSupported = mime => state.forceWebm && mime.startsWith('video/mp4') ? false : supports(mime);
  navigator.mediaDevices.getUserMedia=async()=>{
    if(state.delayPermission)await new Promise(r=>state.releasePermission=r);
    if(state.mediaMode==='denied')throw new DOMException('test only','NotAllowedError');
    const [W,H]=state.camSize||[640,360];const c=document.createElement('canvas');c.width=W;c.height=H;const ctx=c.getContext('2d');let n=0;
    const paint=()=>{ctx.fillStyle=`hsl(${n++%360} 60% 50%)`;ctx.fillRect(0,0,W,H);ctx.fillStyle='#fff';ctx.fillRect(n%(W-40),100,40,80)};
    paint();const timer=setInterval(paint,33), media=c.captureStream(30);
    const audio=new AudioContext();await audio.resume();const tone=audio.createOscillator(),gain=audio.createGain(),dest=audio.createMediaStreamDestination();
    tone.frequency.value=440;gain.gain.value=.2;tone.connect(gain).connect(dest);tone.start();
    if(state.mediaMode!=='missing-audio')media.addTrack(dest.stream.getAudioTracks()[0]);
    const tracks=media.getTracks();state.devices.push(tracks);
    tracks.forEach(t=>{const stop=t.stop.bind(t);t.stop=()=>{stop();if(tracks.every(x=>x.readyState==='ended')){clearInterval(timer);audio.close().catch(()=>{})}}});
    return media;
  };
};
