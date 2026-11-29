# Ink & Voice AI 서버

녹음 창의 **🔊 선생님 읽어주세요**(AI 선생님 음성)와 **📚 단어 복습하기**(단어 카드·Flash Review)를 위한 작은 서버예요.
API 비밀키는 이 서버의 `.env`에만 있고, 웹페이지(브라우저)로는 보내지 않아요.

| 기능 | 쓰는 서비스 | 필요한 키 |
|---|---|---|
| AI 선생님 음성 | Azure Speech (신경망 TTS, 기본 `en-US-JennyNeural`) | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` |
| 단어 카드·퀴즈 | Claude API (`claude-opus-5-5`) | `ANTHROPIC_API_KEY` |

## 1. 키 넣기

```bash
cd server
cp .env.example .env      # 그리고 .env 를 열어 키를 채워요
npm install
```

- **Claude API 키**: https://console.anthropic.com → API Keys
- **Azure Speech 키**: Azure Portal → "Speech service" 리소스 만들기 → *Keys and Endpoint*의 Key 1과 Location(Region)
  - 무료 등급(F0)은 한 달에 신경망 음성 50만 글자까지 무료예요.

## 2. 실행

```bash
npm start            # http://localhost:8787/login.html 에서 사이트 전체가 열려요
npm run mock         # 키 없이 화면만 확인: 가짜 소리·가짜 뜻 (화면에 "테스트 모드"로 표시)
npm test             # 검증 로직 테스트
```

## 3. GitHub Pages 사이트와 연결하기

GitHub Pages는 파일만 보여 주는 곳이라 이 서버를 돌릴 수 없어요. 서버를 Node가 되는 곳(Render, Railway, Fly.io 등)에 올린 다음:

1. 그곳의 환경변수에 `.env`와 같은 값을 넣어요. `ALLOWED_ORIGINS=https://jinnylee0204-afk.github.io`
2. 프로젝트 맨 위의 `config.js`에서 `apiBase`에 서버 주소를 넣어요. 예: `'https://ink-and-voice-ai.onrender.com'`

서버가 연결되지 않으면 사이트에는 "AI 서버가 연결되지 않았어요"라고 나오고 버튼이 꺼져 있어요. (성공한 척하지 않아요)

## 음성 바꾸기

- 서버 전체 기본값: `.env`의 `AZURE_TTS_VOICE`
- 사이트에서 바꾸기: `config.js`의 `ttsVoice`
- 추천: `en-US-JennyNeural`(친근함), `en-US-AvaNeural`(따뜻하고 자연스러움), `en-US-AriaNeural`, `en-US-SaraNeural`

## 안전장치

- 같은 글·음성·속도의 음성은 서버와 브라우저 양쪽에서 다시 쓰고, 대본이 바뀌면 새로 만들어요
- 한 번에 1,500자까지 (긴 대본은 브라우저가 문단 단위로 나눠서 차례로 요청)
- 주소(IP)별 1분 요청 수 제한 (음성 60회, 단어 10회), 허용한 사이트에서 온 요청만 받음
- AI가 준 단어는 서버에서 다시 검사: 형식, 중복, 관사·대명사, 고유명사, **대본에 실제로 있는 문장인지**, 뜻 겹침, 퀴즈 보기 4개를 만들 수 있는지
- 지금 로그인은 브라우저 안에서만 확인하는 방식이라, 이 서버 자체에는 로그인 검사가 없어요. 대신 위의 요청 수 제한과 사이트 주소 제한으로 남용을 막아요.
