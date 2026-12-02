// 计算对比度，给出精确的可替换十六进制值
const hex2rgb = (h) => {
  h = h.replace('#', '');
  return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
};
const lum = ([r,g,b]) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
  return 0.2126*f(r) + 0.7152*f(g) + 0.0722*f(b);
};
const ratio = (a, b) => {
  const l1 = lum(hex2rgb(a)), l2 = lum(hex2rgb(b));
  return +(((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)).toFixed(2));
};
const mix = (fg, bg, alpha) => {
  const f = hex2rgb(fg), b = hex2rgb(bg);
  return '#' + f.map((v,i) => Math.round(v*alpha + b[i]*(1-alpha)).toString(16).padStart(2,'0')).join('');
};

console.log('=== 当前失败项 vs 建议值 ===\n');
const bgWhite = '#ffffff';
const bgPage = '#f2f3f5';

// 1. slate-400 后缀文字 on white
console.log('1) 单位后缀 "元/单" (slate-400 #9ca3af on #fff)');
console.log('   当前:', ratio('#9ca3af', bgWhite));
for (const c of ['#8b93a1','#828b9b','#7d8797','#6b7280','#667085']) {
  console.log(`   ${c}: ${ratio(c, bgWhite)}`);
}

// 2. 白字 on brand #fe2c55
console.log('\n2) 主按钮白字 (on brand #fe2c55)');
console.log('   当前:', ratio('#ffffff', '#fe2c55'));
for (const c of ['#e62649','#d91e42','#cc1f43','#c2183a','#b81436','#ad1233']) {
  console.log(`   bg ${c}: ${ratio('#ffffff', c)}`);
}

// 3. tab 未选中 text-foreground/60 on #f7f8fa
console.log('\n3) Tab 未选中文字 (foreground #1d2129 @60% on #f7f8fa)');
const tabCol = mix('#1d2129', '#f7f8fa', 0.6);
console.log('   当前合成色:', tabCol, '->', ratio(tabCol, '#f7f8fa'));
for (const a of [0.65, 0.7, 0.75, 0.8]) {
  const c = mix('#1d2129', '#f7f8fa', a);
  console.log(`   opacity ${a}: ${c} -> ${ratio(c, '#f7f8fa')}`);
}

// 4. badge slate-500 on page bg
console.log('\n4) 顶部徽章 (slate-500 #6b7280 on #f2f3f5)');
console.log('   当前:', ratio('#6b7280', bgPage));
for (const c of ['#647084','#5c6779','#4e5969','#475467']) {
  console.log(`   ${c}: ${ratio(c, bgPage)}`);
}

// 5. muted-foreground #4e5969
console.log('\n5) muted-foreground (#4e5969) 对比');
console.log('   on #fff:', ratio('#4e5969', '#fff'), '| on #f2f3f5:', ratio('#4e5969', '#f2f3f5'), '| on #f7f8fa:', ratio('#4e5969','#f7f8fa'));

// 6. 各处 slate-400 / slate-500 使用统计
console.log('\n6) 常用灰阶对比（on #ffffff）');
for (const c of ['#94a3b8','#9ca3af','#a8b0bd','#6b7280','#4e5969','#475467','#1d2129']) {
  console.log(`   ${c}: ${ratio(c, '#fff')}`);
}
console.log('\n7) 深色模式白字 on #0a0a0a / #171717');
for (const c of ['#e5e7eb','#d1d5db','#9ca3af']) {
  console.log(`   ${c} on #0a0a0a: ${ratio(c,'#0a0a0a')} | on #171717: ${ratio(c,'#171717')}`);
}