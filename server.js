// CORS 프록시 서버 (Render.com 배포용)
// 브라우저에서 API 호출을 위한 프록시

import express from 'express';
import cors from 'cors';
import fetch from 'node-fetch';
import fs from 'fs';

const app = express();
const PORT = process.env.PORT || 3001;

// 허용할 프론트엔드 도메인 목록
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'https://thewally-admin.vercel.app',
  /\.vercel\.app$/,  // 모든 Vercel 프리뷰 URL 허용
];

// CORS 설정
app.use(cors({
  origin: (origin, callback) => {
    // origin이 없는 경우 (서버 간 요청, curl 등) 허용
    if (!origin) return callback(null, true);

    // 허용된 origin인지 확인
    const isAllowed = allowedOrigins.some(allowed => {
      if (allowed instanceof RegExp) {
        return allowed.test(origin);
      }
      return allowed === origin;
    });

    if (isAllowed) {
      callback(null, true);
    } else {
      console.log(`[CORS] 차단된 origin: ${origin}`);
      callback(null, true); // 일단 모두 허용 (개발 편의)
    }
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: '*',
  credentials: true,
}));

// JSON 파싱
app.use(express.json());

// 프록시 엔드포인트
app.get('/proxy', async (req, res) => {
  const targetUrl = req.query.url;
  const acceptType = req.query.accept || 'auto';

  if (!targetUrl) {
    return res.status(400).json({ error: 'URL parameter is required' });
  }

  console.log(`[프록시] 요청: ${targetUrl.slice(0, 80)}...`);

  try {
    const acceptHeader = acceptType === 'json'
      ? 'application/json'
      : 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7';

    const response = await fetch(targetUrl, {
      headers: {
        'Accept': acceptHeader,
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      timeout: 30000,
    });

    const text = await response.text();

    try {
      const json = JSON.parse(text);
      console.log(`[프록시] JSON 성공 (${text.length}자)`);
      res.json(json);
    } catch {
      console.log(`[프록시] HTML 성공 (${text.length}자)`);
      res.set('Content-Type', 'text/html; charset=utf-8');
      res.send(text);
    }
  } catch (error) {
    console.error(`[프록시] 오류: ${error.message}`);
    res.status(500).json({ error: error.message });
  }
});

// 헬스체크
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 루트 경로
app.get('/', (req, res) => {
  res.json({
    service: 'RE365 Proxy Server',
    status: 'running',
    endpoints: {
      health: '/health',
      proxy: '/proxy?url=<encoded_url>',
      directsend: '/api/directsend/send',
      unsubscribe: '/unsubscribe?email=<email>'
    }
  });
});

// ===========================================
// 다이렉트센드 API 프록시
// ===========================================

// 다이렉트센드 이메일 발송
app.post('/api/directsend/send', async (req, res) => {
  const { userId, apiKey, subject, body, sender, senderName, recipients, replyTo, reserveDate } = req.body;

  console.log(`[다이렉트센드] 발송 요청: ${recipients?.length || 0}명`);
  console.log(`[다이렉트센드] 제목: ${subject}`);

  if (!userId || !apiKey) {
    return res.status(400).json({ status: 2, msg: '인증 정보가 필요합니다.' });
  }

  if (!recipients || recipients.length === 0) {
    return res.status(400).json({ status: 4, msg: '수신자가 없습니다.' });
  }

  try {
    const directSendUrl = 'https://directsend.co.kr/index.php/api_v2/mail_change_word';

    const receiver = recipients.map(r => ({
      email: r.email,
      name: r.name || '',
      ...(r.replace || {}),
    }));

    const formData = new URLSearchParams();
    formData.append('username', userId);
    formData.append('key', apiKey);
    formData.append('sender', sender);
    formData.append('sender_name', senderName);
    formData.append('subject', subject);
    formData.append('body', body);
    formData.append('receiver', JSON.stringify(receiver));
    if (replyTo) formData.append('reply', replyTo);
    if (reserveDate) formData.append('reserve', reserveDate);

    const response = await fetch(directSendUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      body: formData.toString(),
    });

    const result = await response.text();
    console.log(`[다이렉트센드] 응답: ${result}`);

    try {
      const jsonResult = JSON.parse(result);
      res.json(jsonResult);
    } catch {
      const status = parseInt(result, 10);
      if (!isNaN(status)) {
        res.json({ status, msg: status === 0 ? '발송 성공' : `오류 코드: ${status}` });
      } else {
        res.json({ status: -1, msg: result });
      }
    }
  } catch (error) {
    console.error(`[다이렉트센드] 오류: ${error.message}`);
    res.status(500).json({ status: 9, msg: error.message });
  }
});

// 다이렉트센드 연결 테스트
app.post('/api/directsend/test', async (req, res) => {
  const { userId, apiKey } = req.body;

  console.log(`[다이렉트센드] 연결 테스트: ${userId}`);

  if (!userId || !apiKey) {
    return res.status(400).json({ status: 2, msg: '인증 정보가 필요합니다.' });
  }

  try {
    const testUrl = 'https://directsend.co.kr/index.php/api_v2/point';

    const formData = new URLSearchParams();
    formData.append('username', userId);
    formData.append('key', apiKey);

    const response = await fetch(testUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      body: formData.toString(),
    });

    const result = await response.text();
    console.log(`[다이렉트센드] 테스트 응답: ${result}`);

    try {
      const jsonResult = JSON.parse(result);
      res.json(jsonResult);
    } catch {
      const point = parseInt(result, 10);
      if (!isNaN(point) && point >= 0) {
        res.json({ status: 0, point, msg: '연결 성공' });
      } else {
        res.json({ status: 2, msg: '인증 실패' });
      }
    }
  } catch (error) {
    console.error(`[다이렉트센드] 테스트 오류: ${error.message}`);
    res.status(500).json({ status: 9, msg: error.message });
  }
});

// ===========================================
// 수신거부 페이지
// ===========================================

app.get('/unsubscribe', (req, res) => {
  const email = req.query.email || '';
  const name = decodeURIComponent(req.query.name || '고객');

  // 이메일 마스킹: ksb3171@gmail.com → ksb****@gmail.com
  const maskedEmail = email && !email.includes('$')
    ? email.replace(/^(.{3})(.*)(@.*)$/, '$1****$3')
    : '(이메일 정보 없음)';

  const html = `
<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Re:365 광고성 정보 메일 수신 거절 신청</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Malgun Gothic', sans-serif;
      background: #f5f5f5;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .container {
      background: white;
      border-radius: 8px;
      box-shadow: 0 2px 10px rgba(0,0,0,0.1);
      max-width: 450px;
      width: 100%;
      overflow: hidden;
    }
    .header {
      background: #f8f9fa;
      padding: 20px;
      border-bottom: 1px solid #e9ecef;
    }
    .header h1 {
      font-size: 16px;
      font-weight: 600;
      color: #333;
    }
    .content {
      padding: 30px 20px;
      text-align: center;
    }
    .name {
      color: #333;
      margin-bottom: 15px;
    }
    .question {
      font-size: 15px;
      color: #333;
      margin-bottom: 10px;
    }
    .email {
      font-size: 14px;
      color: #666;
      margin-bottom: 25px;
    }
    .btn {
      padding: 12px 40px;
      border: none;
      border-radius: 4px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      background: #ec4899;
      color: white;
    }
    .btn:hover {
      background: #db2777;
    }
    .notice {
      padding: 15px 20px;
      background: #f9fafb;
      border-top: 1px solid #e9ecef;
      font-size: 12px;
      color: #666;
      line-height: 1.5;
    }
    .result {
      display: none;
      padding: 30px 20px;
      text-align: center;
    }
    .result.show {
      display: block;
    }
    .result-icon {
      font-size: 48px;
      margin-bottom: 15px;
    }
    .result-message {
      font-size: 16px;
      color: #333;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Re:365 광고성 정보 메일 수신 거절 신청</h1>
    </div>
    <div class="content" id="confirmContent">
      <p class="name">${name}님</p>
      <p class="question"><strong>Re:365 광고성 정보 메일</strong> 수신을 거절 하시겠습니까?</p>
      <p class="email">메일 주소 : <strong>${maskedEmail}</strong></p>
      <button class="btn" onclick="processUnsubscribe()">수신 거절</button>
    </div>
    <div class="result" id="resultContent">
      <div class="result-icon" id="resultIcon">✅</div>
      <p class="result-message" id="resultMessage">수신거부 처리가 완료되었습니다.</p>
    </div>
    <div class="notice">
      · 광고성 정보 메일 수신을 거절하시면, Re:365에서 제공하는 행사 및 할인 정보가 제공되지 않습니다.
    </div>
  </div>

  <script>
    function processUnsubscribe() {
      const email = '${email}';
      if (!email || email.includes('$')) {
        alert('이메일 정보가 없습니다.');
        return;
      }

      fetch('/api/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email })
      })
      .then(res => res.json())
      .then(data => {
        document.getElementById('confirmContent').style.display = 'none';
        document.getElementById('resultContent').classList.add('show');

        if (data.success) {
          document.getElementById('resultIcon').textContent = '✅';
          document.getElementById('resultMessage').textContent = '수신거부 처리가 완료되었습니다.';
        } else {
          document.getElementById('resultIcon').textContent = 'ℹ️';
          document.getElementById('resultMessage').textContent = data.message || '이미 수신거부 처리되었습니다.';
        }
      })
      .catch(err => {
        alert('오류가 발생했습니다: ' + err.message);
      });
    }
  </script>
</body>
</html>
  `;

  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// 수신거부 로그 (메모리 + 파일)
const UNSUBSCRIBE_LOG_FILE = './unsubscribe_log.json';

const readUnsubscribeLog = () => {
  try {
    if (fs.existsSync(UNSUBSCRIBE_LOG_FILE)) {
      return JSON.parse(fs.readFileSync(UNSUBSCRIBE_LOG_FILE, 'utf-8'));
    }
  } catch (e) {
    console.error('[수신거부] 로그 읽기 오류:', e.message);
  }
  return { unsubscribed: [] };
};

const saveUnsubscribeLog = (log) => {
  try {
    fs.writeFileSync(UNSUBSCRIBE_LOG_FILE, JSON.stringify(log, null, 2), 'utf-8');
  } catch (e) {
    console.error('[수신거부] 로그 저장 오류:', e.message);
  }
};

app.post('/api/unsubscribe', (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ success: false, message: '이메일이 필요합니다.' });
  }

  console.log(`[수신거부] 요청: ${email}`);

  const log = readUnsubscribeLog();
  const exists = log.unsubscribed.some(
    item => item.email.toLowerCase() === email.toLowerCase()
  );

  if (exists) {
    return res.json({
      success: false,
      message: '이미 수신거부 처리되었습니다.'
    });
  }

  log.unsubscribed.push({
    email: email,
    timestamp: new Date().toISOString()
  });
  saveUnsubscribeLog(log);

  console.log(`[수신거부] 완료: ${email}`);

  res.json({
    success: true,
    message: '수신거부 처리되었습니다.'
  });
});

app.get('/api/unsubscribe/list', (req, res) => {
  const log = readUnsubscribeLog();
  res.json(log);
});

app.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`  RE365 프록시 서버 실행 중`);
  console.log(`  Port: ${PORT}`);
  console.log(`========================================\n`);
});
