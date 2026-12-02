// 对比度计算：给颜色改动的每一步提供可核对的数字
const h2r = (h) => {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const lum = ([r, g, b]) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const R = (a, b) => {
  const l1 = lum(h2r(a)), l2 = lum(h2r(b));
  return +(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
};

const pad = (s, n) => String(s).padEnd(n);
const line = (label, ...vals) => console.log('  ' + pad(label, 22) + vals.map((v) => pad(v, 12)).join(''));

console.log('=== A. 白字 on 品牌底色（主按钮）===');
line('底色', 'on #ffffff', '判定 4.5');
for (const c of ['#fe2c55', '#e62649', '#d91e42', '#cc1f43', '#c2183a', '#b81436']) {
  const r = R('#ffffff', c);
  line(c, r, r >= 4.5 ? '✓ 达标' : '✗ 不达标');
}

console.log('\n=== B. 品牌色作为「文字」色（来源 chip / 链接 / 选中态）===');
line('颜色', 'on #fff', 'on #ffedf1', 'on #f2f3f5');
for (const c of ['#fe2c55', '#e62649', '#d91e42', '#cc1f43', '#c2183a']) {
  line(c, R(c, '#ffffff'), R(c, '#ffedf1'), R(c, '#f2f3f5'));
}

console.log('\n=== C. 灰阶文字（单位后缀 / 脚注 / 时间戳）===');
line('颜色', 'on #fff', 'on #f2f3f5', 'on #f7f8fa');
for (const c of ['#9ca3af', '#86909c', '#6b7280', '#5c6779', '#4e5969']) {
  line(c, R(c, '#ffffff'), R(c, '#f2f3f5'), R(c, '#f7f8fa'));
}

console.log('\n=== D. Tab 未选中文字（foreground #1d2129 加透明度）===');
const mix = (fg, bg, a) => {
  const f = h2r(fg), b = h2r(bg);
  return '#' + f.map((v, i) => Math.round(v * a + b[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
};
for (const a of [0.6, 0.65, 0.7, 0.75]) {
  const c = mix('#1d2129', '#f7f8fa', a);
  line(`opacity ${a}`, c, R(c, '#f7f8fa'), R(c, '#f7f8fa') >= 4.5 ? '✓' : '✗');
}

console.log('\n=== E. 深色模式：卡片 #171717 上的灰阶 ===');
line('颜色', 'on #171717', '判定 4.5');
for (const c of ['#9ca3af', '#a3a3a3', '#d4d4d4', '#e5e5e5']) {
  const r = R(c, '#171717');
  line(c, r, r >= 4.5 ? '✓' : '✗');
}