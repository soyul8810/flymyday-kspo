import React, { useEffect, useMemo, useRef, useState } from 'react';

const STEP = {
  INTRO: 'INTRO',
  GATE: 'GATE',
  QUEUE: 'QUEUE',
  CAPTCHA: 'CAPTCHA',
  SEAT: 'SEAT',
  RESULT: 'RESULT',
};

const STATUS = {
  AVAILABLE: 'available',
  SOLD_OUT: 'sold_out',
  DISABLED: 'disabled',
};

const standingZones = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
const firstFloorZones = Array.from({ length: 22 }, (_, i) => String(i + 1));
const secondFloorZones = Array.from({ length: 30 }, (_, i) => String(i + 23));

// 연습용 기준값: 실제 사이트와 연결되지 않는 독립 시뮬레이터입니다.
const STANDING_CAPACITY = 1000;
const SEATING_SECTION_CAPACITY = 160;
const TOTAL_SEATS = standingZones.length * STANDING_CAPACITY + (firstFloorZones.length + secondFloorZones.length) * SEATING_SECTION_CAPACITY;
// 지옥맛 컷: 총 좌석 수보다 더 빡세게 잡아, 실제 변수(동시접속/잔여/오픈구역)를 훈련용으로 반영합니다.
const QUEUE_PASS_LIMIT = Math.floor(TOTAL_SEATS * 0.88);
const OPEN_ACTIVATION_DELAY_MS = 520;

const soldOutZones = new Set(['1F-3', '1F-8', '1F-14', '1F-19', '2F-24', '2F-29', '2F-35', '2F-41', '2F-47', '2F-52']);
const disabledZones = new Set(['CONSOLE']);

function polarToCartesian(cx, cy, r, angleDeg) {
  const angleRad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
}

function ringSectorPath(cx, cy, innerR, outerR, startAngle, endAngle) {
  const outerStart = polarToCartesian(cx, cy, outerR, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerR, endAngle);
  const innerEnd = polarToCartesian(cx, cy, innerR, endAngle);
  const innerStart = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? 0 : 1;

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${outerR} ${outerR} 0 ${largeArcFlag} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${innerR} ${innerR} 0 ${largeArcFlag} 0 ${innerStart.x} ${innerStart.y}`,
    'Z',
  ].join(' ');
}

function makeCaptcha(length = 7) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function simpleHash(text) {
  return text.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
}

function pseudoRandom01(seed) {
  const x = Math.sin(seed * 999.137) * 10000;
  return x - Math.floor(x);
}

function formatMs(ms) {
  if (ms === null || ms === undefined) return '-';
  return `${Math.round(ms)}ms`;
}

function formatSeconds(ms) {
  if (ms === null || ms === undefined) return '-';
  return `${(ms / 1000).toFixed(1)}초`;
}

function makeQueueNumber(reactionTime) {
  // 지옥맛 훈련용 대기열 모델: 200ms를 넘으면 위험권, 300ms대는 탈락 가능성이 크게 올라갑니다.
  const ms = Math.round(reactionTime ?? 999);
  let min = 1;
  let max = 68000;

  if (ms <= 100) {
    min = 1;
    max = 450;
  } else if (ms <= 150) {
    min = 400;
    max = 2200;
  } else if (ms <= 210) {
    min = 1800;
    max = 7800;
  } else if (ms <= 280) {
    min = 6500;
    max = 15000;
  } else if (ms <= 380) {
    min = 12500;
    max = 28000;
  } else if (ms <= 550) {
    min = 24000;
    max = 48000;
  } else {
    min = 42000;
    max = 68000;
  }

  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function queueCanProceed(queueNumber) {
  return queueNumber > 0 && queueNumber <= QUEUE_PASS_LIMIT;
}

function getSectionTier(sectionId) {
  if (sectionId?.startsWith('1F')) return '1F';
  if (sectionId?.startsWith('2F')) return '2F';
  if (sectionId?.startsWith('S')) return 'STANDING';
  return 'OTHER';
}

function getSectionCapacity(sectionId) {
  return getSectionTier(sectionId) === 'STANDING' ? STANDING_CAPACITY : SEATING_SECTION_CAPACITY;
}

function getQueueSoldOutRate(queueNumber, sectionId) {
  // 토롯코가 없다고 가정한 훈련용 버전: 스탠딩 → 1층 → 2층 순으로 더 빠르게 마릅니다.
  const q = Math.max(1, queueNumber || 1);
  const progress = Math.min(q / QUEUE_PASS_LIMIT, 1);
  const tier = getSectionTier(sectionId);

  let start = 0.42;
  let end = 0.985;
  let curve = 0.72;

  if (tier === 'STANDING') {
    start = 0.72;
    end = 0.999;
    curve = 0.34;
  } else if (tier === '1F') {
    start = 0.56;
    end = 0.995;
    curve = 0.52;
  } else if (tier === '2F') {
    start = 0.40;
    end = 0.982;
    curve = 0.78;
  }

  let base = start + (end - start) * Math.pow(progress, curve);

  if (['S1', 'S3', 'S4', 'S6'].includes(sectionId)) base += 0.075;
  if (['1F-1', '1F-2', '1F-21', '1F-22', '2F-23', '2F-24', '2F-51', '2F-52'].includes(sectionId)) base += 0.045;

  return Math.max(0.28, Math.min(base, 0.999));
}

function getTrainingScore({ reactionTime, queueNumber, leeSunCount, seatSelectionTime }) {
  let score = 100;
  if (reactionTime > 180) score -= 8;
  if (reactionTime > 260) score -= 10;
  if (reactionTime > 380) score -= 12;
  if (queueNumber > 5000) score -= 8;
  if (queueNumber > 9000) score -= 12;
  if (queueNumber > 12000) score -= 10;
  score -= Math.min(leeSunCount * 4, 20);
  if (seatSelectionTime > 8000) score -= 8;
  if (seatSelectionTime > 13000) score -= 10;

  score = Math.max(0, Math.min(100, Math.round(score)));
  if (score >= 92) return { score, grade: 'S', message: '손가락 컨디션 미쳤다' };
  if (score >= 82) return { score, grade: 'A', message: '실전 투입 가능권' };
  if (score >= 70) return { score, grade: 'B', message: '조금만 더 빨라지면 됨' };
  if (score >= 55) return { score, grade: 'C', message: '보안문자와 이선좌에서 흔들림' };
  return { score, grade: 'D', message: '다시 손가락 예열 필요' };
}

function statusFor(zoneId) {
  if (disabledZones.has(zoneId)) return STATUS.DISABLED;
  if (soldOutZones.has(zoneId)) return STATUS.SOLD_OUT;
  return STATUS.AVAILABLE;
}

function zoneClass(status, selected) {
  if (selected) return 'zone selected';
  if (status === STATUS.SOLD_OUT) return 'zone soldout';
  if (status === STATUS.DISABLED) return 'zone disabled';
  return 'zone available';
}

function generateSeats(section, queueNumber) {
  if (!section) return [];
  const isStanding = section.id.startsWith('S');
  const count = getSectionCapacity(section.id);
  const prefix = isStanding ? `${section.id}-입장` : section.id;
  const seed = simpleHash(section.id) + Math.floor((queueNumber || 1) / 37);
  const soldOutRate = getQueueSoldOutRate(queueNumber || 1, section.id);

  return Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    const row = String.fromCharCode(65 + Math.floor(index / 16));
    const col = (index % 16) + 1;
    const noise = pseudoRandom01(seed + n * 17 + n * n * 0.13);
    const isPreTaken = noise < soldOutRate;

    return {
      id: `${section.id}-${n}`,
      label: isStanding ? `${n}` : `${row}${col}`,
      detail: isStanding
        ? `${prefix}${n}번 / ${STANDING_CAPACITY}명 중 ${n}번`
        : `${section.detail} ${row}열 ${col}번 / ${SEATING_SECTION_CAPACITY}석 중 ${n}번`,
      preTaken: isPreTaken,
    };
  });
}

function InfoChip({ label, value }) {
  return (
    <div className="info-chip">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function StatCard({ icon, label, value, helper }) {
  return (
    <div className="stat-card">
      <div className="stat-icon">{icon}</div>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        {helper && <small>{helper}</small>}
      </div>
    </div>
  );
}

function MiniFeature({ icon, title, body }) {
  return (
    <div className="mini-feature">
      <span>{icon}</span>
      <strong>{title}</strong>
      <p>{body}</p>
    </div>
  );
}

function SettingRow({ label, value }) {
  return (
    <div className="setting-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Layout({ children, reactionTime, clickCount, queueNumber, leeSunCount }) {
  return (
    <main className="app-shell">
      <div className="glow glow-a" />
      <div className="glow glow-b" />
      <div className="glow glow-c" />
      <div className="app-container">
        <header className="top-header">
          <div>
            <p className="pill">🎸 MY DAY NIGHT · KSPO DOME 360°</p>
            <h1>Welcome to the 피켓팅 Show</h1>
            <p className="subcopy">손 떨림, 심장 박동, 이선좌까지 전부 예행연습</p>
          </div>
          <div className="header-stats">
            <InfoChip label="반응속도" value={formatMs(reactionTime)} />
            <InfoChip label="클릭" value={`${clickCount}회`} />
            <InfoChip label="대기열" value={queueNumber ? `${queueNumber.toLocaleString()}번` : '-'} />
            <InfoChip label="이선좌" value={`${leeSunCount}회`} />
          </div>
        </header>
        {children}
      </div>
    </main>
  );
}

function Intro({ onStart, bestRecord }) {
  return (
    <section className="grid two fade-in">
      <div className="panel hero-panel">
        <p className="pill purple">가상 공연 · 공식 이미지 없이 청량 밴드 무드만 · 연습 전용</p>
        <h2>오늘도 한 페이지<br />피켓팅으로 남겨보자</h2>
        <p className="lead">
          공식 로고나 이미지는 쓰지 않고, 푸른 밤 공연장과 밴드 사운드가 떠오르는 무드로 만든 연습장이야. 오픈 버튼을 누르고, 대기열을 견디고, 보안문자를 뚫고, 스탠딩부터 순식간에 하얘지는 눈밭 속 하늘색 포도알을 잡아보자. 이번 버전은 거의 손가락 서바이벌이다.
        </p>
        <div className="features">
          <MiniFeature icon="⏱️" title="5초 전 정적" body="숨 참고 0초만 기다리기" />
          <MiniFeature icon="🔐" title="보안문자 스테이지" body="오타 나면 바로 Sweet Chaos" />
          <MiniFeature icon="⚡" title="지옥맛 스탠딩" body="망설이면 바로 백지" />
        </div>
        <div className="actions">
          <button className="primary-btn" onClick={onStart}>입장 준비 완료</button>
          {bestRecord && <p className="best-copy">현재 최고 기록: <strong>{formatMs(bestRecord.bestReaction)}</strong></p>}
        </div>
      </div>
      <div className="panel side-panel">
        <h3>오늘의 세트리스트</h3>
        <SettingRow label="Track 1" value="오픈 버튼 앞에서 심장 예열" />
        <SettingRow label="Track 2" value="0초 클릭 · 반응속도 기록" />
        <SettingRow label="Track 3" value="보안문자 오타 없이 통과" />
        <SettingRow label="Track 4" value="KSPO 360° 구역 진입" />
        <SettingRow label="Encore" value="초고속 눈밭 속 이선좌 탈출" />
        <div className="warning-note">여긴 매크로 없는 손가락 체육관. 자동 클릭, 자동 좌석 선택, 캡차·대기열 우회, 로그인/결제 자동화 없이 직접 누르고 직접 입력하는 연습만 가능해.</div>
      </div>
    </section>
  );
}

function BookingGate({ countdown, canClick, onBook, clickCount, reactionTime }) {
  const isArming = countdown <= 0 && !canClick;

  return (
    <section className="panel centered fade-in">
      <p className="pill">OPENING COUNTDOWN</p>
      <h2>0초가 뜨면 망설임 없이 클릭</h2>
      <p className="lead narrow">카운트는 버튼 안에서 흐르고, 0까지 센 뒤 아주 짧은 텀이 지나야 버튼이 열려. 손가락은 준비, 마음은 침착, 클릭은 한 번에.</p>
      <div className="booking-box">
        <div className="grid two compact">
          <StatCard icon="👆" label="클릭 횟수" value={`${clickCount}회`} />
          <StatCard icon="⏱️" label="반응속도" value={formatMs(reactionTime)} />
        </div>
        <button className={`booking-button ${canClick ? 'open' : 'locked'}`} onClick={onBook} disabled={!canClick}>
          {canClick ? '지금 예매하기' : isArming ? 'OPEN 0 · 대기' : `OPEN ${countdown}`}
        </button>
        <p className="hint">5 → 4 → 3 → 2 → 1 → 0, 그리고 아주 짧은 정적. 버튼 색이 바뀌는 순간 눌러봐.</p>
      </div>
    </section>
  );
}

function QueueCheck({ queueNumber, reactionTime, onRestart }) {
  const canProceed = queueCanProceed(queueNumber);

  return (
    <section className={`panel centered fade-in ${canProceed ? '' : 'danger-panel'}`}>
      <div className={`big-status ${canProceed ? 'pass' : 'fail'}`}>{canProceed ? '✓' : '!'}</div>
      <p className="pill">QUEUE CHECK</p>
      <h2 className="queue-number">{queueNumber?.toLocaleString()}번</h2>
      <p className="lead narrow">반응속도 {formatMs(reactionTime)} · 총 좌석 수 {TOTAL_SEATS.toLocaleString()}석 · 헬모드 컷 {QUEUE_PASS_LIMIT.toLocaleString()}번 기준</p>
      {canProceed ? (
        <div className="success-box">
          <strong>입장권 근처까지 왔어</strong>
          <p>아직 끝난 거 아님. 이제 보안문자 스테이지로 넘어간다.</p>
          <p className="loading">이동 중...</p>
        </div>
      ) : (
        <div className="fail-box">
          <strong>오늘의 한 페이지는 여기까지</strong>
          <p>좌석 수를 훌쩍 넘긴 대기열은 실전처럼 다음 단계로 보내지 않아. 다시 손가락 예열하고 재도전!</p>
          <button className="danger-btn" onClick={onRestart}>다시 도전하기</button>
        </div>
      )}
    </section>
  );
}

function CaptchaStep({ captcha, input, setInput, error }) {
  const isComplete = input.length >= captcha.length;
  const isCorrect = input.trim().toUpperCase() === captcha;

  return (
    <section className="panel centered fade-in">
      <p className="pill">SECURITY CODE</p>
      <h2>보안문자, 여기서 멘탈 흔들리면 안 돼</h2>
      <p className="lead narrow">정확히 입력하면 자동으로 좌석 선택 화면으로 넘어가. 오타는 바로 시간 손실!</p>
      <div className="captcha-card">{captcha}</div>
      <input
        autoFocus
        value={input}
        maxLength={captcha.length}
        onChange={(e) => setInput(e.target.value.toUpperCase())}
        placeholder="대문자로 빠르게 입력"
        className="captcha-input"
        inputMode="text"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck="false"
      />
      <div className="captcha-message">
        {isComplete && isCorrect && <span className="success-text">통과! 좌석맵으로 뛰어가는 중</span>}
        {error && <span className="error-text">{error}</span>}
        {!error && !isCorrect && <span>한 글자라도 틀리면 멈춤. 침착하게 다시 맞춰봐.</span>}
      </div>
    </section>
  );
}

function SeatingMap({ activeSection, onSectionSelect, hoveredZone, setHoveredZone }) {
  const cx = 300;
  const cy = 300;

  const standing = useMemo(() => {
    const gap = 5;
    return standingZones.map((label, index) => {
      const start = index * 60 + gap / 2;
      const end = (index + 1) * 60 - gap / 2;
      return {
        id: label,
        label,
        detail: `${label} 스탠딩 · 예상 인원 약 1000명`,
        path: ringSectorPath(cx, cy, 68, 138, start, end),
        textAngle: start + (end - start) / 2,
        textRadius: 104,
      };
    });
  }, []);

  const first = useMemo(() => {
    const gap = 1.5;
    const startBase = -78;
    const total = 276;
    const step = total / firstFloorZones.length;
    return firstFloorZones.map((label, index) => {
      const start = startBase + index * step + gap / 2;
      const end = startBase + (index + 1) * step - gap / 2;
      return {
        id: `1F-${label}`,
        label,
        detail: `1F ${label}구역`,
        path: ringSectorPath(cx, cy, 158, 207, start, end),
        textAngle: start + (end - start) / 2,
        textRadius: 184,
      };
    });
  }, []);

  const second = useMemo(() => {
    const gap = 1.2;
    const startBase = -82;
    const total = 336;
    const step = total / secondFloorZones.length;
    return secondFloorZones.map((label, index) => {
      const start = startBase + index * step + gap / 2;
      const end = startBase + (index + 1) * step - gap / 2;
      return {
        id: `2F-${label}`,
        label,
        detail: `2F ${label}구역`,
        path: ringSectorPath(cx, cy, 222, 275, start, end),
        textAngle: start + (end - start) / 2,
        textRadius: 250,
      };
    });
  }, []);

  const consoleZone = {
    id: 'CONSOLE',
    label: 'CONSOLE',
    detail: '콘솔 구역 · 선택 불가',
    path: ringSectorPath(cx, cy, 222, 275, -36, 36),
    textAngle: 0,
    textRadius: 250,
  };

  const zones = [...second, consoleZone, ...first, ...standing];
  const activeZone = hoveredZone || activeSection?.id;
  const active = zones.find((z) => z.id === activeZone);

  const renderZone = (zone) => {
    const status = statusFor(zone.id);
    const selected = activeSection?.id === zone.id;
    const textPoint = polarToCartesian(cx, cy, zone.textRadius, zone.textAngle);
    const clickable = status === STATUS.AVAILABLE;
    return (
      <g
        key={zone.id}
        onMouseEnter={() => setHoveredZone(zone.id)}
        onMouseLeave={() => setHoveredZone(null)}
        onClick={() => clickable && onSectionSelect(zone)}
        className={clickable ? 'clickable-zone' : 'blocked-zone'}
      >
        <path d={zone.path} className={zoneClass(status, selected)} />
        <text x={textPoint.x} y={textPoint.y} textAnchor="middle" dominantBaseline="middle" className="zone-label">
          {zone.label}
        </text>
      </g>
    );
  };

  return (
    <div className="map-panel fade-in">
      <svg viewBox="0 0 600 600" className="seat-map">
        <circle cx={cx} cy={cy} r="292" className="map-bg" />
        {second.map(renderZone)}
        {renderZone(consoleZone)}
        {first.map(renderZone)}
        {standing.map(renderZone)}
        <circle cx={cx} cy={cy} r="50" className="stage-circle" />
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" className="stage-text">STAGE</text>
        <text x={cx} y="30" textAnchor="middle" className="map-title">KSPO DOME 360° MAP</text>
      </svg>
      <div className="legend-grid">
        <LegendItem color="sky" label="살아있는 포도알" />
        <LegendItem color="violet" label="내가 잡은 자리" />
        <LegendItem color="snow" label="눈밭" />
        <LegendItem color="gray" label="콘솔/선택 불가" />
      </div>
      {active && (
        <div className="zone-info">
          <strong>{active.label}</strong>
          <span>{active.detail}</span>
          <em>{statusFor(active.id) === STATUS.SOLD_OUT ? '매진' : statusFor(active.id) === STATUS.DISABLED ? '선택 불가' : '선택 가능'}</em>
        </div>
      )}
    </div>
  );
}

function LegendItem({ color, label }) {
  return (
    <div className="legend-item">
      <span className={`dot ${color}`} />
      {label}
    </div>
  );
}

function SeatGrapes({ section, queueNumber, selectedSeat, takenSeatIds, onSeatClick }) {
  const seats = useMemo(() => generateSeats(section, queueNumber), [section, queueNumber]);
  const soldOutCount = seats.filter((seat) => seat.preTaken || takenSeatIds.has(seat.id)).length;
  const soldOutRate = seats.length ? Math.round((soldOutCount / seats.length) * 100) : 0;

  if (!section) {
    return <div className="empty-seat-box">먼저 구역을 찍어줘. 어느 구역이든 들어가면 바로 눈밭 탐험 시작!</div>;
  }

  return (
    <div className="grape-panel">
      <div className="grape-header">
        <strong>{section.detail}</strong>
        <p>대기열 {queueNumber?.toLocaleString()}번 · 눈밭 지수 {soldOutRate}%. 이 구역 기준 {getSectionCapacity(section.id).toLocaleString()}자리 중 하늘색 포도알만 살아있어.</p>
      </div>
      <div className="grape-scroll">
        <div className="grape-grid">
          {seats.map((seat) => {
            const isTaken = seat.preTaken || takenSeatIds.has(seat.id);
            const isSelected = selectedSeat?.id === seat.id;
            if (isTaken) {
              return <span key={seat.id} title={`${seat.detail} · 이미 예매됨`} className="dead-seat" aria-label={`${seat.detail} 이미 예매됨`} />;
            }
            return (
              <button
                key={seat.id}
                onClick={() => onSeatClick(seat, false)}
                title={seat.detail}
                className={`grape-seat ${isSelected ? 'picked' : ''}`}
              >
                {seat.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function LeeSunModal({ alert, onClose }) {
  if (!alert) return null;
  return (
    <div className="modal-backdrop">
      <div className="modal-card pop-in">
        <div className="modal-icon">!</div>
        <h3>이선좌 떴다!</h3>
        <p>{alert.message}</p>
        {alert.seat && <small>놓친 자리: {alert.seat}</small>}
        <button className="danger-btn full" onClick={onClose}>다음 포도알 찾기</button>
      </div>
    </div>
  );
}

function SeatSelection({ activeSection, setActiveSection, selectedSeat, setSelectedSeat, takenSeatIds, setTakenSeatIds, onFinish, leeSunCount, setLeeSunCount, queueNumber, seatStartedAt }) {
  const [hoveredZone, setHoveredZone] = useState(null);
  const [message, setMessage] = useState('구역부터 골라줘. 들어가면 그 구역 포도알만 바로 열린다!');
  const [messageType, setMessageType] = useState('info');
  const [leeSunAlert, setLeeSunAlert] = useState(null);
  const [now, setNow] = useState(() => performance.now());
  const topRef = useRef(null);
  const elapsedSeatTime = seatStartedAt ? now - seatStartedAt : null;

  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(timer);
  }, []);

  const handleSectionSelect = (zone) => {
    setActiveSection(zone);
    setSelectedSeat(null);
    setTakenSeatIds(new Set());
    setMessage(`${zone.detail} 입장! 이제 이 구역 포도알만 보고 잡으면 돼.`);
    setMessageType('info');
    setTimeout(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const resetSection = () => {
    setActiveSection(null);
    setSelectedSeat(null);
    setTakenSeatIds(new Set());
    setMessage('구역부터 골라줘. 들어가면 그 구역 포도알만 바로 열린다!');
    setMessageType('info');
    setTimeout(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  useEffect(() => {
    if (!activeSection || selectedSeat) return;
    const timer = setInterval(() => {
      const seats = generateSeats(activeSection, queueNumber).filter((seat) => !seat.preTaken);
      const available = seats.filter((seat) => !takenSeatIds.has(seat.id));
      if (available.length <= 3) return;
      const stealCount = queueNumber > 12000 ? 14 : queueNumber > 9000 ? 10 : queueNumber > 6000 ? 7 : 4;
      const nextTaken = [];
      for (let i = 0; i < stealCount; i += 1) {
        const picked = available[Math.floor(Math.random() * available.length)];
        if (picked) nextTaken.push(picked.id);
      }
      if (nextTaken.length) setTakenSeatIds((prev) => new Set([...prev, ...nextTaken]));
    }, queueNumber > 12000 ? 320 : queueNumber > 9000 ? 450 : queueNumber > 6000 ? 620 : 780);
    return () => clearInterval(timer);
  }, [activeSection, queueNumber, selectedSeat, takenSeatIds, setTakenSeatIds]);

  const handleSeatClick = (seat, isTaken) => {
    if (isTaken) {
      setLeeSunCount((prev) => prev + 1);
      setMessage('이선좌! 다른 포도알로 바로 갈아타!');
      setMessageType('error');
      setLeeSunAlert({ message: '방금 누른 포도알, 누군가가 한 박자 빨랐어. 숨 고를 틈 없이 바로 다음 자리로!', seat: seat.detail });
      return;
    }

    const tier = getSectionTier(activeSection?.id);
    const baseRaceChance = tier === 'STANDING' ? 0.72 : tier === '1F' ? 0.56 : 0.46;
    const raceChance = Math.min(0.975, baseRaceChance + (queueNumber / QUEUE_PASS_LIMIT) * 0.36);
    if (Math.random() < raceChance) {
      setTakenSeatIds((prev) => new Set([...prev, seat.id]));
      setLeeSunCount((prev) => prev + 1);
      setMessage('이선좌 발생! 한 박자 늦었다. 바로 다음 포도알!');
      setMessageType('error');
      setLeeSunAlert({ message: '방금 누른 순간 누군가가 먼저 가져갔어. 멘탈 붙잡고 다음 하늘색 포도알로 이동!', seat: seat.detail });
      return;
    }

    setSelectedSeat(seat);
    setMessage(`${seat.detail} 잡았다! 결제 직전 성공창으로 바로 이동!`);
    setMessageType('success');
    setTimeout(() => onFinish(seat), 450);
  };

  if (!activeSection) {
    return (
      <section ref={topRef} className="grid fade-in">
        <div className="panel seat-intro-panel">
          <p className="pill">ZONE SELECT</p>
          <h2>먼저 들어갈 구역을 찍어줘</h2>
          <p className="lead">구역을 누르면 바로 해당 구역 포도알 화면으로 넘어가. 폰에서는 이 방식이 제일 덜 답답해.</p>
        </div>
        <SeatingMap activeSection={activeSection} onSectionSelect={handleSectionSelect} hoveredZone={hoveredZone} setHoveredZone={setHoveredZone} />
      </section>
    );
  }

  return (
    <section ref={topRef} className="grid fade-in section-seat-only">
      <div className="seat-sticky-card">
        <div>
          <p className="pill compact">GRAPE BATTLE · {activeSection.label}</p>
          <h2>{activeSection.detail} 포도알만 표시 중</h2>
          <p>성공 포도알을 누르면 바로 성공창으로 넘어가. 지옥맛은 고민하는 동안 포도알이 훨씬 빨리 사라진다.</p>
        </div>
        <button className="ghost-btn" onClick={resetSection}>구역 다시 고르기</button>
      </div>

      <div className={`message-card ${messageType}`}>
        <strong>현재 상황</strong>
        <p>{message}</p>
        <small>이선좌 {leeSunCount}회 · 좌석 탐색 {formatSeconds(elapsedSeatTime)} · 포도알은 초고속으로 눈밭이 됨</small>
      </div>

      <SeatGrapes section={activeSection} queueNumber={queueNumber} selectedSeat={selectedSeat} takenSeatIds={takenSeatIds} onSeatClick={handleSeatClick} />
      <LeeSunModal alert={leeSunAlert} onClose={() => setLeeSunAlert(null)} />
    </section>
  );
}

function Result({ reactionTime, clickCount, queueNumber, activeSection, selectedSeat, bestRecord, leeSunCount, seatSelectionTime, onRestart }) {
  const [copied, setCopied] = useState(false);
  const training = getTrainingScore({ reactionTime, queueNumber, leeSunCount, seatSelectionTime });
  const resultText = `Welcome to the 피켓팅 Show 결과\n등급: ${training.grade} (${training.score}점)\n반응속도: ${formatMs(reactionTime)}\n대기열: ${queueNumber?.toLocaleString()}번\n이선좌: ${leeSunCount}회\n좌석 탐색: ${formatSeconds(seatSelectionTime)}\n잡은 자리: ${activeSection?.label} / ${selectedSeat?.detail}`;

  const copyResult = async () => {
    try {
      await navigator.clipboard.writeText(resultText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const shareResult = async () => {
    if (!navigator.share) return copyResult();
    try {
      await navigator.share({ title: 'Welcome to the 피켓팅 Show', text: resultText });
    } catch {
      // 사용자가 공유를 취소한 경우 조용히 무시합니다.
    }
  };

  return (
    <section className="grid fade-in">
      <div className="panel result-hero">
        <div>
          <p className="pill">ENCORE CLEAR</p>
          <h2>한 페이지 완성!</h2>
          <p>보안문자, 대기열, 눈밭, 이선좌까지 버티고 결국 하나 잡았다. 오늘의 훈련 등급은 {training.grade}.</p>
        </div>
        <div className="result-actions">
          <button className="ghost-btn" onClick={copyResult}>{copied ? '복사 완료' : '기록 복사'}</button>
          <button className="ghost-btn" onClick={shareResult}>공유하기</button>
          <button className="primary-btn" onClick={onRestart}>다시 도전하기</button>
        </div>
      </div>

      <div className="result-stats">
        <StatCard icon="✨" label="훈련 등급" value={`${training.grade} · ${training.score}점`} helper={training.message} />
        <StatCard icon="⏱️" label="반응속도" value={formatMs(reactionTime)} helper={bestRecord?.bestReaction === reactionTime ? '현재 최고 기록' : '이번 기록'} />
        <StatCard icon="👆" label="클릭 횟수" value={`${clickCount}회`} />
        <StatCard icon="👥" label="대기열 번호" value={`${queueNumber.toLocaleString()}번`} />
        <StatCard icon="⚠️" label="이선좌" value={`${leeSunCount}회`} />
        <StatCard icon="🔐" label="좌석 탐색" value={formatSeconds(seatSelectionTime)} />
      </div>

      <div className="panel result-detail">
        <div>
          <p>잡은 구역</p>
          <strong>{activeSection?.label}</strong>
          <span>{activeSection?.detail}</span>
        </div>
        <div>
          <p>잡은 자리/입장번호</p>
          <strong>{selectedSeat?.label}</strong>
          <span>{selectedSeat?.detail}</span>
        </div>
        <div>
          <p>최고 기록</p>
          <strong>{formatMs(bestRecord?.bestReaction)}</strong>
          <span>이 기기 안에 저장됨</span>
        </div>
      </div>
    </section>
  );
}

export default function App() {
  const [step, setStep] = useState(STEP.INTRO);
  const [countdown, setCountdown] = useState(5);
  const [canClick, setCanClick] = useState(false);
  const [activeAt, setActiveAt] = useState(null);
  const [reactionTime, setReactionTime] = useState(null);
  const [clickCount, setClickCount] = useState(0);
  const [queueNumber, setQueueNumber] = useState(null);
  const [captcha, setCaptcha] = useState('');
  const [captchaInput, setCaptchaInput] = useState('');
  const [captchaError, setCaptchaError] = useState('');
  const [captchaSuccess, setCaptchaSuccess] = useState(false);
  const [activeSection, setActiveSection] = useState(null);
  const [selectedSeat, setSelectedSeat] = useState(null);
  const [takenSeatIds, setTakenSeatIds] = useState(new Set());
  const [leeSunCount, setLeeSunCount] = useState(0);
  const [seatStartedAt, setSeatStartedAt] = useState(null);
  const [seatSelectionTime, setSeatSelectionTime] = useState(null);
  const [bestRecord, setBestRecord] = useState(null);

  useEffect(() => {
    const saved = localStorage.getItem('kspo-ticket-practice-best-mobile-v1');
    if (saved) {
      try {
        setBestRecord(JSON.parse(saved));
      } catch {
        localStorage.removeItem('kspo-ticket-practice-best-mobile-v1');
      }
    }
  }, []);

  useEffect(() => {
    if (step !== STEP.GATE) return;
    if (countdown <= 0) {
      const openTimer = setTimeout(() => {
        setCanClick(true);
        setActiveAt((prev) => prev ?? performance.now());
      }, OPEN_ACTIVATION_DELAY_MS);
      return () => clearTimeout(openTimer);
    }
    const timer = setTimeout(() => setCountdown((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [step, countdown]);

  useEffect(() => {
    if (step !== STEP.QUEUE || !queueNumber) return;
    if (!queueCanProceed(queueNumber)) return;
    const timer = setTimeout(() => setStep(STEP.CAPTCHA), 1400);
    return () => clearTimeout(timer);
  }, [step, queueNumber]);

  useEffect(() => {
    if (step !== STEP.CAPTCHA) return;
    const normalized = captchaInput.trim().toUpperCase();
    if (!normalized) {
      setCaptchaError('');
      return;
    }
    if (normalized.length >= captcha.length && normalized !== captcha) {
      setCaptchaError('문자가 일치하지 않습니다. 다시 입력해주세요.');
      return;
    }
    setCaptchaError('');
    if (normalized === captcha) {
      setCaptchaSuccess(true);
      const timer = setTimeout(() => {
        setSeatStartedAt(performance.now());
        setStep(STEP.SEAT);
        setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
      }, 650);
      return () => clearTimeout(timer);
    }
  }, [captchaInput, captcha, step]);

  const startPractice = () => {
    setStep(STEP.GATE);
    setCountdown(5);
    setCanClick(false);
    setActiveAt(null);
    setReactionTime(null);
    setClickCount(0);
    setQueueNumber(null);
    setCaptcha(makeCaptcha(Math.random() > 0.5 ? 7 : 8));
    setCaptchaInput('');
    setCaptchaError('');
    setCaptchaSuccess(false);
    setActiveSection(null);
    setSelectedSeat(null);
    setTakenSeatIds(new Set());
    setLeeSunCount(0);
    setSeatStartedAt(null);
    setSeatSelectionTime(null);
    setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const handleBookClick = () => {
    if (!canClick || !activeAt) return;
    const measured = performance.now() - activeAt;
    setReactionTime(measured);
    setClickCount((prev) => prev + 1);
    setQueueNumber(makeQueueNumber(measured));
    setStep(STEP.QUEUE);
  };

  const finishPractice = (directSelectedSeat = null) => {
    const finalSelectedSeat = directSelectedSeat || selectedSeat;
    const finalSeatTime = seatStartedAt ? performance.now() - seatStartedAt : null;
    setSeatSelectionTime(finalSeatTime);

    const nextRecord = {
      bestReaction: reactionTime,
      queueNumber,
      selectedSection: activeSection?.label,
      selectedSeat: finalSelectedSeat?.label,
      leeSunCount,
      seatSelectionTime: finalSeatTime,
      savedAt: new Date().toISOString(),
    };

    if (!bestRecord || reactionTime < bestRecord.bestReaction) {
      setBestRecord(nextRecord);
      localStorage.setItem('kspo-ticket-practice-best-mobile-v1', JSON.stringify(nextRecord));
    }
    setStep(STEP.RESULT);
    setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  return (
    <Layout reactionTime={reactionTime} clickCount={clickCount} queueNumber={queueNumber} leeSunCount={leeSunCount}>
      {step === STEP.INTRO && <Intro onStart={startPractice} bestRecord={bestRecord} />}
      {step === STEP.GATE && <BookingGate countdown={countdown} canClick={canClick} onBook={handleBookClick} clickCount={clickCount} reactionTime={reactionTime} />}
      {step === STEP.QUEUE && <QueueCheck queueNumber={queueNumber} reactionTime={reactionTime} onRestart={startPractice} />}
      {step === STEP.CAPTCHA && <CaptchaStep captcha={captcha} input={captchaInput} setInput={setCaptchaInput} error={captchaError} />}
      {step === STEP.SEAT && (
        <SeatSelection
          activeSection={activeSection}
          setActiveSection={setActiveSection}
          selectedSeat={selectedSeat}
          setSelectedSeat={setSelectedSeat}
          takenSeatIds={takenSeatIds}
          setTakenSeatIds={setTakenSeatIds}
          onFinish={finishPractice}
          leeSunCount={leeSunCount}
          setLeeSunCount={setLeeSunCount}
          queueNumber={queueNumber}
          seatStartedAt={seatStartedAt}
        />
      )}
      {step === STEP.RESULT && (
        <Result
          reactionTime={reactionTime}
          clickCount={clickCount}
          queueNumber={queueNumber}
          activeSection={activeSection}
          selectedSeat={selectedSeat}
          bestRecord={bestRecord}
          captchaSuccess={captchaSuccess}
          leeSunCount={leeSunCount}
          seatSelectionTime={seatSelectionTime}
          onRestart={startPractice}
        />
      )}
    </Layout>
  );
}
