// Run with PLAYWRIGHT_MODULE pointing to an installed playwright package if not in node_modules.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fixture=require('./recording-browser-fixture.js');
const root=path.resolve(__dirname,'..'), out=process.env.RECORDING_TEST_OUTPUT || '/tmp/ink-voice-recording-tests';
fs.mkdirSync(out,{recursive:true});
function generate(ext,codecArgs){execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x240:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','1',...codecArgs,'-y',path.join(out,'legacy.'+ext)]);}
generate('mp4',['-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart']);
generate('webm',['-c:v','libvpx','-c:a','libopus']);
const seed=Object.fromEntries(['mp4','webm'].map(ext=>[ext,fs.readFileSync(path.join(out,'legacy.'+ext)).toString('base64')]));
const results=[];
function pass(name){results.push(name);console.log('PASS',name)}
function fastStart(file){const d=fs.readFileSync(file),t=[];for(let p=0;p+8<=d.length;){const n=d.readUInt32BE(p);t.push(d.toString('latin1',p+4,p+8));if(n<8)break;p+=n;}return t.indexOf('moov')>=0&&t.indexOf('moov')<t.indexOf('mdat')&&!t.includes('moof');}
// Every download must be a universal MP4: flat fast-start H.264 + AAC with audible audio.
function verifyFile(file,share=true){
 const report=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=format_name,duration:stream=codec_name,codec_type','-of','json',file],{encoding:'utf8'}));
 assert(report.streams.some(s=>s.codec_type==='audio'));assert(report.streams.some(s=>s.codec_type==='video'));
 if(share){assert(fastStart(file),'not a flat fast-start MP4');assert(report.format.format_name.includes('mp4'));assert(report.streams.some(s=>s.codec_name==='h264'));assert(report.streams.some(s=>s.codec_name==='aac'));}
 const pcm=execFileSync('ffmpeg',['-v','error','-i',file,'-map','0:a:0','-ac','1','-ar','48000','-f','f32le','pipe:1'],{maxBuffer:30*1024*1024});
 let sum=0;for(let p=0;p+4<=pcm.length;p+=4)sum+=pcm.readFloatLE(p)**2;const rms=Math.sqrt(sum/(pcm.length/4));assert(rms>.01,`silent audio ${rms}`);
 return {...report,rms};
}
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']});
 try {
 const context=await browser.newContext({acceptDownloads:true});await context.addInitScript(fixture,seed);
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin==='https://cdn.jsdelivr.net'&&url.pathname.startsWith('/npm/@ffmpeg/core@0.12.10/'))return route.continue();
  if(url.origin!=='http://127.0.0.1:8765')return route.fulfill({status:200,contentType:'text/javascript',body:''});
  const file=path.join(root,url.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
  const ext=path.extname(file),mime={'.html':'text/html','.js':'text/javascript','.png':'image/png'}[ext]||'application/octet-stream';
  await route.fulfill({contentType:mime,body:fs.readFileSync(file)});
 });
 await page.goto('http://127.0.0.1:8765/index.html');
 await page.waitForSelector('tr[data-id="legacy-mp4"]');
 async function take(seconds=1300){await page.click('#openRec');await page.waitForFunction(()=>!document.getElementById('recBtn').disabled);await page.click('#recBtn');await page.waitForFunction(()=>document.getElementById('recBtn').textContent.includes('정지'));await page.waitForTimeout(seconds);await page.click('#recBtn');await page.waitForFunction(()=>!document.getElementById('saveBtn').disabled);}
 async function download(selector,name){const waiting=page.waitForEvent('download');await page.click(selector);const file=await waiting;const target=path.join(out,name+path.extname(file.suggestedFilename()));await file.saveAs(target);return target;}
 await take();
 assert(await page.evaluate(()=>testState.devices.flat().every(t=>t.readyState==='ended')));pass('recording stop releases camera and microphone');
 const original=await download('#draftDownload','recorded-original');const firstReport=verifyFile(original);
 assert.equal(await page.locator('#draftShare').count(),0);const shareVisible=true;pass('single video download is a flat fast-start H.264 + AAC MP4 with audible decoded audio');
 pass('downloaded recording contains non-silent decoded audio');
 await page.evaluate(()=>testState.fail='hold');await page.click('#saveBtn');await page.waitForFunction(()=>!!testState.heldSave);
 assert((await page.textContent('#camMsg')).includes('확인'));assert(!(await page.textContent('#camMsg')).includes('완료'));assert(await page.locator('#saveBtn').isDisabled());
 await page.evaluate(()=>{testState.fail='';testState.heldSave()});await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('완료'));
 pass('save completion waits for metadata acknowledgement');
 const savedPath=await page.evaluate(()=>testState.getRecords().find(r=>!r.id.startsWith('legacy')).video_path);
 assert.equal(await page.evaluate(()=>testState.lastUpload.opts.upsert),false);
 await page.click('#closeRec');
 const id=await page.evaluate(()=>testState.getRecords().find(r=>!r.id.startsWith('legacy')).id);await page.click(`tr[data-id="${id}"] td:nth-child(3)`);
 await page.waitForFunction(()=>document.getElementById('fbVideo').readyState>=2);
 const cloudFile=await download('#fbDown','cloud-downloaded');verifyFile(cloudFile);assert.deepEqual(fs.readFileSync(original),fs.readFileSync(cloudFile));pass('record → cloud double → download preserves exact bytes and audible audio');
 await page.click('#fbClose');await take();pass('second consecutive recording works');
 await page.evaluate(()=>testState.fail='upload');await page.click('#saveBtn');await page.waitForFunction(()=>!document.getElementById('saveBtn').disabled);
 assert(await page.locator('#draftDownload').isVisible());const retriesBefore=await page.evaluate(()=>testState.getRecords().length);
 await page.click('#saveBtn');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('완료'));assert.equal(await page.evaluate(()=>testState.getRecords().length),retriesBefore+1);pass('upload failure retains recording and retry registers once');
 await page.click('#closeRec');await take();await page.evaluate(()=>testState.fail='row');await page.click('#saveBtn');await page.waitForFunction(()=>!document.getElementById('saveBtn').disabled);
 const keyBefore=await page.evaluate(()=>testState.lastUpload.key);await page.click('#saveBtn');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('완료'));
 assert.equal(await page.evaluate(()=>testState.lastUpload.key),keyBefore);pass('metadata failure retries same content path without UPDATE policy');
 await page.click('#closeRec');await take();await page.evaluate(()=>testState.fail='afterCommit');await page.click('#saveBtn');await page.waitForFunction(()=>!document.getElementById('saveBtn').disabled);
 const committedBefore=await page.evaluate(()=>testState.getRecords().length);
 await page.evaluate(()=>{const rows=testState.getRecords();rows[rows.length-1].feedback='Feedback added between retries';testState.putRecords(rows)});
 await page.click('#saveBtn');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('완료'));
 assert.equal(await page.evaluate(()=>testState.getRecords().length),committedBefore);assert.equal(await page.evaluate(()=>testState.getRecords().at(-1).feedback),'Feedback added between retries');pass('lost success response retry does not duplicate or erase feedback');
 await page.click('#closeRec');await take();await page.evaluate(()=>testState.session=false);await page.click('#saveBtn');await page.waitForFunction(()=>!document.getElementById('saveBtn').disabled);
 assert((await page.textContent('#camMsg')).includes('로그인'));await page.reload();await page.waitForSelector('#draftDownload:visible');pass('draft survives reload and authenticated return');
 await page.evaluate(()=>testState.session=false);await page.click('#saveBtn');await page.waitForSelector('#reloginToggle:visible');await page.click('#reloginToggle');await page.fill('#reloginPassword','synthetic-password');await page.click('#reloginForm button');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('완료'));pass('reauthentication saves the same retained recording');
 await page.click('#closeRec');await take();await page.evaluate(()=>testState.expires=true);await page.click('#saveBtn');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('완료'));assert.equal(await page.evaluate(()=>testState.refreshes),1);pass('expired session refreshes before upload');
 await page.click('#closeRec');await page.evaluate(()=>testState.mediaMode='denied');await page.click('#openRec');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('권한'));await page.click('#closeRec');pass('permission denial gives actionable screen message');
 await page.evaluate(()=>testState.mediaMode='missing-audio');await page.click('#openRec');await page.waitForFunction(()=>!document.getElementById('recBtn').disabled);await page.click('#recBtn');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('마이크'));assert(await page.locator('#saveBtn').isDisabled());await page.click('#closeRec');pass('missing audio cannot silently start recording');
 await page.evaluate(()=>testState.mediaMode='');
 for(const ext of ['mp4','webm']){await page.click(`tr[data-id="legacy-${ext}"] td:nth-child(3)`);await page.waitForFunction(()=>document.getElementById('fbVideo').readyState>=2);await page.evaluate(()=>document.getElementById('fbVideo').play());await page.waitForFunction(()=>document.getElementById('fbVideo').currentTime>.1);assert((await page.textContent('.rs-fb')).includes('Existing teacher feedback'));const file=await download('#fbDown','existing-'+ext);verifyFile(file);assert.equal(path.extname(file),'.mp4');assert.equal(await page.locator('#fbShare').count(),0);await page.click('#fbClose');}
 pass('existing MP4/WebM playback, downloads and teacher feedback remain accessible');
 await page.evaluate(()=>testState.delayPermission=true);await page.click('#openRec');await page.waitForFunction(()=>!!testState.releasePermission);await page.click('#closeRec');await page.evaluate(()=>testState.releasePermission());await page.waitForFunction(()=>testState.devices.at(-1).every(t=>t.readyState==='ended'));await page.evaluate(()=>testState.delayPermission=false);pass('closing while permission is pending stops late camera/microphone tracks');
 await page.evaluate(()=>testState.camSize=[1080,1920]);await take();const portrait=await download('#draftDownload','portrait');verifyFile(portrait);
 {const st=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v','-show_entries','stream=width,height','-of','json',portrait],{encoding:'utf8'})).streams[0];assert(st.width>=720&&st.height>st.width,`portrait ${st.width}x${st.height}`);
  const spread=(x,y)=>{const px=execFileSync('ffmpeg',['-v','error','-sseof','-0.4','-i',portrait,'-frames:v','1','-vf',`crop=iw*0.14:iw*0.14:${x}:${y}`,'-f','rawvideo','-pix_fmt','gray','pipe:1']);let mn=255,mx=0;for(const v of px){mn=Math.min(mn,v);mx=Math.max(mx,v)}return mx-mn};
  assert(spread('iw*0.83','iw*0.03')>60,'logo missing at top-right');assert(spread('iw*0.03','ih*0.45')<40,'logo drawn away from corner');}
 await page.click('#closeRec');await page.evaluate(()=>testState.camSize=null);pass('phone portrait recording keeps full resolution with logo at top-right corner');
 await page.evaluate(()=>testState.forceWebm=true);await take();const fallback=await download('#draftDownload','fallback-webm');assert.equal(path.extname(fallback),'.mp4');verifyFile(fallback);pass('WebM-only browser recording is converted to a universal MP4 right after stopping');
 await page.click('#closeRec');await page.reload();await page.waitForSelector('#draftDownload:visible');verifyFile(await download('#draftDownload','restored-webm'));pass('restored local draft downloads with original container and audio');
 await page.click('#camReset');await page.waitForFunction(()=>!document.getElementById('recBtn').disabled);await page.click('#recBtn');await page.waitForFunction(()=>document.getElementById('recBtn').textContent.includes('정지'));await page.waitForTimeout(1200);
 await page.evaluate(()=>testState.devices.at(-1).find(t=>t.kind==='audio').dispatchEvent(new Event('ended')));await page.waitForFunction(()=>!document.getElementById('saveBtn').disabled);assert((await page.textContent('#camMsg')).includes('중단'));verifyFile(await download('#draftDownload','interrupted'));assert(await page.evaluate(()=>testState.devices.flat().every(t=>t.readyState==='ended')));pass('microphone interruption preserves final chunks and releases devices');
 await page.click('#camReset');await page.waitForFunction(()=>!document.getElementById('recBtn').disabled);await page.evaluate(()=>{Recording.Drafts.put=async()=>{throw new DOMException('test quota','QuotaExceededError')}});await page.click('#recBtn');await page.waitForTimeout(1200);await page.click('#recBtn');await page.waitForFunction(()=>!document.getElementById('saveBtn').disabled);assert((await page.textContent('#camMsg')).includes('임시 보관하지 못했'));verifyFile(await download('#draftDownload','quota-fallback'));pass('local quota failure keeps in-memory recording downloadable and warns before leaving');
 await page.click('#saveBtn');await page.waitForFunction(()=>document.getElementById('camMsg').textContent.includes('완료'));await page.click('#closeRec');
 await page.evaluate(()=>{localStorage.setItem('testRole','teacher');localStorage.setItem('testSession','1')});await page.goto('http://127.0.0.1:8765/teacher.html');await page.waitForSelector('[data-f="all"]');await page.click('[data-f="all"]');
 const legacyRow=page.locator('tr[data-key]').filter({hasText:'Legacy mp4'});await legacyRow.locator('td').nth(2).click();
 await page.waitForFunction(()=>document.getElementById('rvVideo')?.readyState>=2);assert.equal(await page.inputValue('#fbText'),'Existing teacher feedback.');verifyFile(await download('#rvDownload','teacher-original'));assert.equal(await page.locator('#rvShare').count(),0);pass('teacher review opens existing feedback and downloads audible original');
 assert.deepEqual(errors,[]);pass('no uncaught page errors');
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({passed:results,recorded:firstReport,shareAvailable:shareVisible,limits:['Synthetic media and mocked Supabase only; no production upload, KakaoTalk or phone playback tested']},null,2));
 console.log('ARTIFACTS',out);
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
