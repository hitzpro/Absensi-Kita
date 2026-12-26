/**
 * Open Attendance — k6 Load & Slow-Network Scenario Test (10 Virtual Users)
 *
 * Run with:
 *   BASE_URL=http://localhost:3000 k6 run tests/k6-attendance-slow-net.js
 *
 * Simulates 10 concurrent users under mixed real-world network conditions:
 *  - VU 1–4: Normal fast connection (100–350ms latency)
 *  - VU 5–7: Borderline shift cutoff + slow mobile connection (1.8s–4.5s jitter)
 *  - VU 8–10: High-latency reconnect / degraded 3G (4.5s–6.5s jitter)
 *
 * Note: For real `/user/qr-attend` submission tests, set TEST_QR_TOKEN and
 * TEST_MEMBER_BEARERS (comma-separated JWTs) from a staging environment so no
 * fake rows pollute production data.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const TEST_QR_TOKEN = __ENV.TEST_QR_TOKEN || '';
const TEST_MEMBER_BEARERS = (__ENV.TEST_MEMBER_BEARERS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const errorRate = new Rate('oa_http_errors');
const bootstrapDuration = new Trend('oa_bootstrap_ms');
const qrTokenDuration = new Trend('oa_qr_token_ms');
const attendDuration = new Trend('oa_attend_ms');

export const options = {
  vus: 10,
  iterations: 10,
  thresholds: {
    http_req_failed: ['rate<0.05'],
    oa_bootstrap_ms: ['p(95)<2500'],
    oa_qr_token_ms: ['p(95)<1500'],
  },
};

function getSimulatedNetworkProfile(vuId) {
  if (vuId <= 4) {
    return { label: 'fast_wifi', delaySec: 0.1 + Math.random() * 0.25, scanOffsetMs: 150 };
  }
  if (vuId <= 7) {
    // Borderline scenario: started scan before late cutoff (e.g. 09:38),
    // packet arrives after cutoff due to slow internet (e.g. 09:41)
    return { label: 'borderline_slow_net', delaySec: 1.8 + Math.random() * 2.5, scanOffsetMs: 3 * 60 * 1000 };
  }
  return { label: 'degraded_3g', delaySec: 4.5 + Math.random() * 2.0, scanOffsetMs: 5 * 60 * 1000 };
}

export default function () {
  const profile = getSimulatedNetworkProfile(__VU);
  const deviceId = `k6-vu-${__VU}`;

  // 1. Concurrent startup bootstrap check
  const bootRes = http.get(`${BASE_URL}/api/v1/bootstrap?deviceId=${deviceId}`, {
    tags: { scenario: profile.label, step: 'bootstrap' },
  });
  bootstrapDuration.add(bootRes.timings.duration);
  const bootOk = check(bootRes, {
    'bootstrap HTTP 200': (r) => r.status === 200,
    'bootstrap ok=true': (r) => {
      try {
        return JSON.parse(r.body).ok === true;
      } catch {
        return false;
      }
    },
  });
  errorRate.add(!bootOk);

  // 2. Fetch live rotating kiosk QR token
  const qrRes = http.get(`${BASE_URL}/api/v1/kiosk/qr-token`, {
    tags: { scenario: profile.label, step: 'qr_token' },
  });
  qrTokenDuration.add(qrRes.timings.duration);
  const qrOk = check(qrRes, {
    'qr-token HTTP 200': (r) => r.status === 200,
  });
  errorRate.add(!qrOk);

  // Simulate realistic network lag before submit arrives at server
  sleep(profile.delaySec);

  // 3. Optional authenticated QR attend test (staging only)
  const bearer = TEST_MEMBER_BEARERS[(__VU - 1) % Math.max(1, TEST_MEMBER_BEARERS.length)];
  if (bearer && TEST_QR_TOKEN) {
    const scanStartedAt = Date.now() - profile.scanOffsetMs;
    const attendRes = http.post(
      `${BASE_URL}/api/v1/user/qr-attend`,
      JSON.stringify({
        token: TEST_QR_TOKEN,
        deviceId,
        scanStartedAt,
      }),
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearer}`,
        },
        tags: { scenario: profile.label, step: 'qr_attend' },
      }
    );
    attendDuration.add(attendRes.timings.duration);
    check(attendRes, {
      'qr-attend valid status (200/400/403/409)': (r) =>
        [200, 400, 403, 409].includes(r.status),
    });
  }
}
