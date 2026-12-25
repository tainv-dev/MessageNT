// Vietnamese lunar date, after Hồ Ngọc Đức (informatik.uni-leipzig.de/~duc/amlich). The browser only
// knows the Chinese calendar, which counts in Beijing time and is a day off in some months.
const lunar = (() => {
  const { floor, PI } = Math;
  const sin = (degrees) => Math.sin(degrees * PI / 180);
  const day = (y, m, d) => Date.UTC(y, m - 1, d) / 864e5 + 2440588; // Julian day number

  function newMoon(k) {
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T;
    const mean = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3
      + 0.00033 * sin(166.56 + 132.87 * T - 0.009173 * T2);
    const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
    const N = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
    const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
    const change = (0.1734 - 0.000393 * T) * sin(M) + 0.0021 * sin(2 * M) - 0.4068 * sin(N) + 0.0161 * sin(2 * N)
      - 0.0004 * sin(3 * N) + 0.0104 * sin(2 * F) - 0.0051 * sin(M + N) - 0.0074 * sin(M - N) + 0.0004 * sin(2 * F + M)
      - 0.0004 * sin(2 * F - M) - 0.0006 * sin(2 * F + N) + 0.001 * sin(2 * F - N) + 0.0005 * sin(2 * N + M);
    const delta = -0.000278 + 0.000265 * T + 0.000262 * T2;
    return floor(mean + change - delta + 0.5 + 7 / 24);
  }

  // Which twelfth of its yearly path the sun is in when the day starts in Vietnam.
  function sun(jd) {
    const T = (jd - 2451545.5 - 7 / 24) / 36525, T2 = T * T;
    const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
    const L = 280.46645 + 36000.76983 * T + 0.0003032 * T2 + (1.9146 - 0.004817 * T - 0.000014 * T2) * sin(M)
      + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.00029 * sin(3 * M);
    return floor((L - 360 * floor(L / 360)) / 30);
  }

  // The eleventh month is the one with the winter solstice.
  function month11(year) {
    const k = floor((day(year, 12, 31) - 2415021) / 29.530588853);
    const start = newMoon(k);
    return sun(start) >= 9 ? newMoon(k - 1) : start;
  }

  // The leap month is the first after the eleventh in which the sun stays in one twelfth.
  function leapAfter(start11) {
    const k = floor((start11 - 2415021.076998695) / 29.530588853 + 0.5);
    let i = 1;
    while (i < 14 && sun(newMoon(k + i)) !== sun(newMoon(k + i + 1))) i++;
    return i;
  }

  return (y, m, d) => {
    const today = day(y, m, d);
    const k = floor((today - 2415021.076998695) / 29.530588853);
    let start = newMoon(k + 1);
    if (start > today) start = newMoon(k);
    const before = month11(y) >= start ? y - 1 : y;
    const [from, to] = [month11(before), month11(before + 1)];
    const passed = floor((start - from) / 29);
    let month = passed + 11;
    let leap = false;
    if (to - from > 365) {
      const at = leapAfter(from);
      if (passed >= at) month--;
      leap = passed === at;
    }
    if (month > 12) month -= 12;
    const year = month >= 11 && passed < 4 ? before : before + 1;
    const name = "Giáp Ất Bính Đinh Mậu Kỷ Canh Tân Nhâm Quý".split(" ")[(year + 6) % 10] + " "
      + "Tý Sửu Dần Mão Thìn Tỵ Ngọ Mùi Thân Dậu Tuất Hợi".split(" ")[(year + 8) % 12];
    return { day: today - start + 1, month, leap, year, name };
  };
})();
