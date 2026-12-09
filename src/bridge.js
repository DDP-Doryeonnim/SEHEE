/**
 * [비서 확장] 무료 Open-Meteo 실시간 날씨 조회 어댑터
 * - API 키 불필요 (과금 0원)
 * - 위치 미허용 시 서울 기본 좌표로 조회, 오프라인/오류 시 로컬 기본 안내 폴백
 */

const DEFAULT_COORDS = { lat: 37.5665, lon: 126.9780, city: '서울 (기본)' };

const WMO_LABELS = {
  0: '맑음',
  1: '대체로 맑음',
  2: '구름 조금',
  3: '흐림',
  45: '안개',
  48: '짙은 안개',
  51: '가벼운 이슬비',
  53: '이슬비',
  55: '강한 이슬비',
  61: '약한 비',
  63: '비',
  65: '강한 비',
  71: '약한 눈',
  73: '눈',
  75: '폭설',
  80: '소나기',
  81: '강한 소나기',
  95: '천둥번개'
};

function getCurrentCoords(timeoutMs = 3200) {
  return new Promise(resolve => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(DEFAULT_COORDS);
      return;
    }

    let settled = false;
    const done = val => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = setTimeout(() => done(DEFAULT_COORDS), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      pos => {
        clearTimeout(timer);
        done({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          city: '현재 위치'
        });
      },
      () => {
        clearTimeout(timer);
        done(DEFAULT_COORDS);
      },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 600000 }
    );
  });
}

/**
 * 실시간 날씨 조회 (실패 시 로컬 폴백 반환)
 */
export async function fetchWeather() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      city: '오프라인',
      temp: null,
      condition: '오프라인 상태라 날씨를 불러오지 못했어요',
      summary: '현재 오프라인 상태라 실시간 날씨는 확인하지 못했지만, 오늘도 기분 좋게 출발해 봐요!'
    };
  }

  const coords = await getCurrentCoords();
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat.toFixed(4)}` +
    `&longitude=${coords.lon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,weather_code&timezone=auto`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const cur = data?.current;
    if (!cur) throw new Error('Empty weather');

    const temp = Math.round(cur.temperature_2m);
    const humidity = Math.round(cur.relative_humidity_2m ?? 50);
    const condition = WMO_LABELS[cur.weather_code] || '무난한 날씨';

    return {
      ok: true,
      city: coords.city,
      temp,
      humidity,
      condition,
      summary: `${coords.city} 기준 기온은 ${temp}도, 날씨는 ${condition}이에요.`
    };
  } catch {
    clearTimeout(timer);
    return {
      ok: false,
      city: coords.city,
      temp: null,
      condition: '날씨 정보 일시 지연',
      summary: '실시간 날씨 서버가 잠깐 바쁜가 봐요. 창밖 날씨를 한 번 확인하고 옷 따뜻하게 챙겨요!'
    };
  }
}
