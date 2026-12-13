/* StudyPilot · 学业 DDL 管家 — 原型逻辑
 * 零依赖、纯前端、localStorage 持久化。
 * 核心是一个可解释的排程器：紧迫度 × 权重 × 难度 → 优先级 → 填进周内空闲时段。
 */
(function () {
  'use strict';

  var STORE_KEY = 'studypilot.v1';
  var BLOCK = 50;          // 单个专注块（分钟）
  var BREAK = 10;          // 块间休息
  var DAY_CAP = 240;       // 每天最多安排的分钟数
  var DAY_START = 8 * 60;  // 08:00
  var DAY_END = 22 * 60;   // 22:00
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var PALETTE = ['#6366f1', '#0ea5e9', '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#ec4899', '#14b8a6'];

  // ---------------- 时间工具 ----------------
  function startOfDay(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function atTime(day, minutes) {
    var x = new Date(day); x.setHours(0, 0, 0, 0); x.setMinutes(minutes); return x;
  }
  function hm(minutes) {
    var h = Math.floor(minutes / 60), m = minutes % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function isoLocal(d) {
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function parseDate(s) { return new Date(s); }
  function dayKey(d) {
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function humanLeft(due) {
    var ms = due - new Date();
    if (ms <= 0) return '已逾期';
    var h = ms / 36e5;
    if (h < 24) return Math.round(h) + ' 小时后';
    var d = Math.floor(h / 24);
    return d + ' 天后';
  }
  function shortDate(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }

  // ---------------- 数据 ----------------
  var state = null;
  var plan = null;

  function uid() { return 't' + Math.random().toString(36).slice(2, 9); }

  function demoState() {
    var today = startOfDay(new Date());
    var courses = [
      { id: 'c1', name: '数据结构', teacher: '王老师', color: PALETTE[0], slots: [{ day: 1, start: 480, end: 580 }, { day: 3, start: 600, end: 700 }] },
      { id: 'c2', name: '计算机网络', teacher: '李老师', color: PALETTE[1], slots: [{ day: 2, start: 840, end: 940 }, { day: 4, start: 480, end: 580 }] },
      { id: 'c3', name: '人工智能导论', teacher: '陈老师', color: PALETTE[2], slots: [{ day: 3, start: 840, end: 940 }] },
      { id: 'c4', name: '大学英语', teacher: '赵老师', color: PALETTE[3], slots: [{ day: 5, start: 600, end: 700 }] },
      { id: 'c5', name: '通识选修·科技写作', teacher: '周老师', color: PALETTE[4], slots: [{ day: 0, start: 1140, end: 1240 }] }
    ];
    function due(n, hh) { var d = addDays(today, n); d.setHours(hh || 23, 59, 0, 0); return isoLocal(d); }
    var tasks = [
      { id: 'a1', courseId: 'c1', title: '数据结构 实验三：图的遍历实现', type: 'assignment', due: due(2), est: 3, weight: 15, difficulty: 4, status: 'todo', doneMin: 0 },
      { id: 'a2', courseId: 'c3', title: '人工智能导论 课程报告初稿', type: 'assignment', due: due(5), est: 6, weight: 30, difficulty: 4, status: 'doing', doneMin: 60 },
      { id: 'a3', courseId: 'c2', title: '计算机网络 第三章课后习题', type: 'assignment', due: due(1), est: 1.5, weight: 5, difficulty: 2, status: 'todo', doneMin: 0 },
      { id: 'a4', courseId: 'c4', title: '大学英语 Unit 6 作文', type: 'assignment', due: due(3), est: 1, weight: 10, difficulty: 2, status: 'todo', doneMin: 0 },
      { id: 'a5', courseId: 'c1', title: '数据结构 期中复习（树与图）', type: 'exam', due: due(4), est: 2, weight: 25, difficulty: 3, status: 'todo', doneMin: 0 },
      { id: 'a6', courseId: 'c2', title: '计网 协议分析小组汇报', type: 'assignment', due: due(6), est: 2.5, weight: 15, difficulty: 3, status: 'todo', doneMin: 0 }
    ];
    var reviews = [
      { id: 'r1', taskId: 'a5', title: '树的遍历 · 选择题错题', stage: 2, due: due(0, 20) },
      { id: 'r2', taskId: 'a1', title: 'DFS / BFS 代码模板', stage: 1, due: due(0, 21), },
      { id: 'r3', taskId: 'a3', title: 'TCP 三次握手要点', stage: 0, due: due(1, 19) }
    ];
    return { courses: courses, tasks: tasks, reviews: reviews, semester: '2026 秋季学期', week: 15 };
  }

  function load() {
    var params = new URLSearchParams(location.search);
    if (params.get('demo') === '1') { state = demoState(); return; }
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) { state = JSON.parse(raw); return; }
    } catch (e) { /* ignore */ }
    state = demoState();
  }

  function save() {
    if (new URLSearchParams(location.search).get('demo') === '1') return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  function courseById(id) {
    for (var i = 0; i < state.courses.length; i++) if (state.courses[i].id === id) return state.courses[i];
    return { name: '未分类', color: '#94a3b8' };
  }

  // ---------------- 排程引擎 ----------------
  function taskRemain(t) { return Math.max(0, t.est * 60 - (t.doneMin || 0)); }

  function urgencyScore(t) {
    var due = parseDate(t.due);
    var hours = (due - new Date()) / 36e5;
    var u = Math.max(0, Math.min(1, 1 - hours / 168));      // 一周内线性衰减
    var w = Math.min(1, (t.weight || 0) / 100);
    var d = (t.difficulty || 3) / 5;
    return 0.55 * u + 0.25 * w + 0.20 * d;
  }

  function freeSegments(day, courses) {
    var segs = [{ s: DAY_START, e: DAY_END }];
    var wd = day.getDay();
    courses.forEach(function (c) {
      c.slots.forEach(function (slot) {
        if (slot.day === wd) {
          segs = segs.flatMap(function (g) {
            if (slot.end <= g.s || slot.start >= g.e) return [g];
            var out = [];
            if (slot.start > g.s) out.push({ s: g.s, e: slot.start });
            if (slot.end < g.e) out.push({ s: slot.end, e: g.e });
            return out;
          });
        }
      });
    });
    return segs.filter(function (g) { return g.e - g.s >= 30; });
  }

  function buildPlan() {
    var today = startOfDay(new Date());
    var courses = state.courses;
    var pending = state.tasks
      .filter(function (t) { return t.status !== 'done' && taskRemain(t) > 0; })
      .map(function (t) { return { t: t, score: urgencyScore(t), remain: taskRemain(t) }; })
      .sort(function (a, b) { return b.score - a.score; });

    var days = [];
    for (var i = 0; i < 7; i++) {
      var d = addDays(today, i);
      var slots = freeSegments(d, courses);
      days.push({
        date: d,
        slots: slots,
        idx: 0,
        cur: null,
        used: 0,
        blocks: [],
        perTask: {},
        capacity: slots.reduce(function (a, s) { return a + Math.min(s.e - s.s, DAY_CAP); }, 0)
      });
    }

    // 按时间顺序，把任务切成 50 分钟专注块，依次填进最早的空闲时段
    function alloc(day, want) {
      while (day.idx < day.slots.length) {
        var seg = day.slots[day.idx];
        if (day.cur === null) day.cur = seg.s;
        var avail = seg.e - day.cur;
        if (avail >= 25) {
          var len = Math.min(want, avail);
          var start = day.cur;
          day.cur = start + len + BREAK;
          if (day.cur + 25 > seg.e) { day.idx++; day.cur = null; }
          return { start: start, len: len };
        }
        day.idx++; day.cur = null;
      }
      return null;
    }

    var unscheduled = [];
    pending.forEach(function (p) {
      var item = p.t, remain = p.remain;
      var dueDay = startOfDay(parseDate(item.due));
      for (var di = 0; di < days.length && remain > 0; di++) {
        var day = days[di];
        if (day.date > dueDay) break;                 // 过了截止日不再排
        if (day.used >= DAY_CAP) continue;
        var perTaskCap = 120;                          // 同一任务单日最多 2 小时
        while (remain > 0) {
          var capLeft = Math.min(DAY_CAP - day.used, perTaskCap - (day.perTask[item.id] || 0));
          if (capLeft < 25) break;
          var got = alloc(day, Math.min(BLOCK, remain, capLeft));
          if (!got) break;
          day.blocks.push({ taskId: item.id, start: got.start, end: got.start + got.len, score: p.score, courseId: item.courseId });
          day.perTask[item.id] = (day.perTask[item.id] || 0) + got.len;
          day.used += got.len;
          remain -= got.len;
        }
      }
      if (remain > 0) unscheduled.push({ task: item, left: remain, score: p.score });
    });

    days.forEach(function (d) { d.blocks.sort(function (a, b) { return a.start - b.start; }); });
    return { days: days, unscheduled: unscheduled, pending: pending };
  }

  // ---------------- 渲染 ----------------
  var el = {
    title: document.getElementById('viewTitle'),
    sub: document.getElementById('viewSub'),
    today: document.getElementById('view-today'),
    tasks: document.getElementById('view-tasks'),
    week: document.getElementById('view-week'),
    review: document.getElementById('view-review'),
    clock: document.getElementById('clock'),
    modal: document.getElementById('modalMask'),
    form: document.getElementById('taskForm'),
    courseSelect: document.getElementById('courseSelect')
  };

  function fmtClock() {
    var n = new Date();
    return '<b>' + (n.getMonth() + 1) + '月' + n.getDate() + '日 ' + WEEKDAYS[n.getDay()] + '</b>' + hm(n.getHours() * 60 + n.getMinutes());
  }

  function renderToday() {
    var today = startOfDay(new Date());
    var todayBlocks = plan.days[0].blocks;
    var weekMinutes = 0, weekTasks = 0, doneCount = 0;
    state.tasks.forEach(function (t) {
      if (t.status !== 'done') { weekMinutes += taskRemain(t); weekTasks++; }
      else doneCount++;
    });
    var planned = 0, capacity = 0;
    plan.days.forEach(function (d) { planned += d.used; capacity += d.capacity; });

    var kpis = [
      { label: '本周待办', val: weekTasks, unit: '项', foot: '已完成 ' + doneCount + ' 项', cls: 'ok' },
      { label: '总预估工时', val: (weekMinutes / 60).toFixed(1), unit: 'h', foot: '本周可用容量 ' + (capacity / 60).toFixed(1) + ' h', cls: weekMinutes > capacity ? 'up' : 'ok' },
      { label: '今日已排', val: (todayBlocks.reduce(function (a, b) { return a + (b.end - b.start); }, 0) / 60).toFixed(1), unit: 'h', foot: todayBlocks.length + ' 个专注块', cls: 'ok' },
      { label: '最高风险', val: plan.unscheduled.length, unit: '项', foot: plan.unscheduled.length ? '排不进本周，需取舍' : '全部排入本周', cls: plan.unscheduled.length ? 'up' : 'ok' }
    ];
    var kpiHtml = kpis.map(function (k, i) {
      return '<div class="card kpi"><div class="k-label"><span class="dot" style="background:' + PALETTE[i] + '"></span>' + k.label + '</div>' +
        '<div class="k-val">' + k.val + '<small>' + k.unit + '</small></div><div class="k-foot ' + k.cls + '">' + k.foot + '</div></div>';
    }).join('');

    // 今日时间轴：上课 + 自动排入的专注块，按时间合并
    var entries = todayBlocks.map(function (b) {
      var t = taskById(b.taskId), c = courseById(b.courseId);
      return { start: b.start, end: b.end, kind: 'plan', title: t.title, course: c.name, color: c.color,
        meta: '专注 ' + (b.end - b.start) + ' 分钟 · 优先级 ' + b.score.toFixed(2) + ' · ' + humanLeft(parseDate(t.due)) + '截止' };
    });
    state.courses.forEach(function (c) {
      if (c.slots.some(function (s) { return s.day === new Date().getDay(); })) {
        c.slots.forEach(function (s) {
          if (s.day === new Date().getDay()) entries.push({ start: s.start, end: s.end, kind: 'course', title: c.name + '（上课）', course: c.teacher || '课程', color: c.color, meta: '固定课程 · 排程时自动避开' });
        });
      }
    });
    entries.sort(function (a, b) { return a.start - b.start; });
    var tl = entries.map(function (e) {
      return '<div class="tl-row"><div class="tl-time">' + hm(e.start) + '<br>' + hm(e.end) + '</div>' +
        '<div class="tl-body' + (e.kind === 'course' ? ' is-course' : '') + '"><i class="bar" style="background:' + e.color + '"></i>' +
        '<div class="tl-title"><span>' + esc(e.title) + '</span><span class="chip">' + esc(e.course) + '</span></div>' +
        '<div class="tl-meta">' + esc(e.meta) + '</div></div></div>';
    }).join('');
    if (!tl) tl = '<div class="empty-state">今天没有排程，去「任务与课程」加一条吧。</div>';

    // 风险列表：未排入 + 逾期 + 剩余工作量大的任务
    var risk = plan.pending.slice(0, 4).map(function (p, i) {
      var t = p.t;
      var why = plan.unscheduled.some(function (u) { return u.task.id === t.id; }) ? '本周排不下' : (humanLeft(parseDate(t.due)) + '截止');
      return '<div class="risk-item"><div class="rank">' + (i + 1) + '</div><div class="risk-main">' +
        '<div class="risk-title">' + esc(t.title) + '</div>' +
        '<div class="risk-meta">' + why + ' · 剩余 ' + (p.remain / 60).toFixed(1) + ' h</div></div>' +
        '<div class="score">' + p.score.toFixed(2) + '</div></div>';
    }).join('');
    if (!risk) risk = '<div class="empty-state">暂无风险任务</div>';
    var loadPct = Math.min(100, Math.round(weekMinutes / capacity * 100));
    risk += '<div style="margin:14px 0 4px;padding-top:12px;border-top:1px solid var(--line)">' +
      '<div style="display:flex;justify-content:space-between;font-size:11.5px;color:#6b7280;margin-bottom:7px">' +
      '<span>本周需求 ' + (weekMinutes / 60).toFixed(1) + ' h</span><span>容量 ' + (capacity / 60).toFixed(1) + ' h</span></div>' +
      '<span class="bar-mini" style="display:block;height:8px"><i style="width:' + loadPct + '%"></i></span>' +
      '<div style="font-size:11px;color:#9aa0b0;margin-top:7px">负载率 ' + loadPct + '%，' + (loadPct > 75 ? '已接近上限，务必提前开工。' : '仍有缓冲，可按计划推进。') + '</div></div>';

    // 未来三天 DDL
    var upcoming = '';
    var base = startOfDay(new Date());
    for (var k = 0; k < 3; k++) {
      var day = addDays(base, k);
      var items = state.tasks.filter(function (t) {
        return t.status !== 'done' && startOfDay(parseDate(t.due)).getTime() === day.getTime();
      });
      upcoming += '<div style="margin-top:12px"><div style="font-size:11px;color:#9aa0b0;margin-bottom:6px">' +
        (k === 0 ? '今天' : (k === 1 ? '明天' : '后天')) + ' · ' + shortDate(day) + '</div>';
      if (!items.length) upcoming += '<div style="font-size:11.5px;color:#b6bcc9">无截止</div>';
      else items.forEach(function (t) {
        var c = courseById(t.courseId);
        upcoming += '<div style="font-size:11.5px;color:#4b5163;margin:3px 0"><i class="dot" style="background:' + c.color + '"></i> ' +
          esc(t.title.length > 16 ? t.title.slice(0, 16) + '…' : t.title) + '</div>';
      });
      upcoming += '</div>';
    }

    el.today.innerHTML =
      '<div class="grid g4">' + kpiHtml + '</div>' +
      '<div class="grid g21" style="margin-top:16px">' +
        '<div class="card"><div class="card-head"><h3>今日时间轴</h3><span class="more">按优先级自动排入空闲时段</span></div>' +
          '<div class="timeline">' + tl + '</div></div>' +
        '<div class="card"><div class="card-head"><h3>风险清单</h3><span class="more">紧迫度 × 权重 × 难度</span></div>' +
          '<div class="risk">' + risk + upcoming + '</div></div>' +
      '</div>' +
      '<div class="grid g2" style="margin-top:16px">' +
        '<div class="card"><div class="card-head"><h3>系统给你的建议</h3></div><div class="card-pad" style="font-size:12.5px;line-height:1.95;color:#4b5163">' +
        adviceHtml() + '</div></div>' +
        '<div class="card"><div class="card-head"><h3>本周专注分布</h3></div><div class="card-pad">' + focusBars() + '</div></div>' +
      '</div>';
  }

  function adviceHtml() {
    var out = [];
    plan.unscheduled.forEach(function (u) {
      out.push('· 「' + esc(u.task.title) + '」还剩 ' + (u.left / 60).toFixed(1) + ' h 排不进本周，建议压缩范围或降低预估。');
    });
    var heavy = plan.pending.filter(function (p) { return p.t.weight >= 25; }).slice(0, 2);
    heavy.forEach(function (p) {
      out.push('· 「' + esc(p.t.title) + '」占成绩 ' + p.t.weight + '%，建议在截止前 2 天完成主体。');
    });
    var todayMin = plan.days[0].used;
    if (todayMin > 180) out.push('· 今日已排 ' + (todayMin / 60).toFixed(1) + ' h，注意留出休息，避免连续 3 个专注块。');
    else out.push('· 今日专注块共 ' + (todayMin / 60).toFixed(1) + ' h，节奏健康，可留出 30 分钟机动时间。');
    return out.join('<br>');
  }

  function focusBars() {
    var max = 1;
    plan.days.forEach(function (d) { max = Math.max(max, d.used); });
    return plan.days.map(function (d) {
      var pct = Math.round(d.used / max * 100);
      return '<div style="display:grid;grid-template-columns:46px 1fr 48px;align-items:center;gap:9px;margin:7px 0">' +
        '<span style="font-size:11px;color:#6b7280">' + WEEKDAYS[d.date.getDay()].replace('周', '周') + '</span>' +
        '<span class="bar-mini"><i style="width:' + pct + '%"></i></span>' +
        '<span style="font-size:11px;color:#6b7280;text-align:right">' + (d.used / 60).toFixed(1) + 'h</span></div>';
    }).join('');
  }

  function taskById(id) {
    for (var i = 0; i < state.tasks.length; i++) if (state.tasks[i].id === id) return state.tasks[i];
    return { title: '(已删除)' };
  }

  function renderTasks() {
    var rows = state.tasks.slice().sort(function (a, b) { return parseDate(a.due) - parseDate(b.due); }).map(function (t) {
      var c = courseById(t.courseId);
      var total = t.est * 60, done = t.doneMin || 0, pct = Math.min(100, Math.round(done / total * 100));
      var chip = t.status === 'done' ? '<span class="chip ok">已完成</span>' :
        (humanLeft(parseDate(t.due)).indexOf('小时') > -1 ? '<span class="chip hot">紧急</span>' : '<span class="chip">进行中</span>');
      return '<tr>' +
        '<td><div style="font-weight:600">' + esc(t.title) + '</div><div style="color:#9aa0b0;font-size:11px;margin-top:3px">' +
        ({ assignment: '作业', exam: '考试', reading: '阅读' })[t.type] + ' · 权重 ' + t.weight + '% · 难度 ' + t.difficulty + '/5</div></td>' +
        '<td><span class="course-tag"><i class="dot" style="background:' + c.color + '"></i>' + c.name + '</span></td>' +
        '<td style="font-variant-numeric:tabular-nums">' + shortDate(parseDate(t.due)) + ' ' + hm(parseDate(t.due).getHours() * 60 + parseDate(t.due).getMinutes()) +
        '<div style="color:#9aa0b0;font-size:11px">' + humanLeft(parseDate(t.due)) + '</div></td>' +
        '<td><span class="bar-mini" style="display:inline-block;width:78px"><i style="width:' + pct + '%"></i></span>' +
        '<span style="font-size:11px;color:#9aa0b0;margin-left:6px">' + (done / 60).toFixed(1) + '/' + t.est + 'h</span></td>' +
        '<td>' + chip + '</td>' +
        '<td>' + (t.status === 'done' ? '<span style="color:#9aa0b0;font-size:12px">已完成</span>' : '<button class="link-btn" data-done="' + t.id + '">标记完成</button>') + '</td>' +
        '</tr>';
    }).join('');

    el.tasks.innerHTML =
      '<div class="card"><div class="card-head"><h3>全部任务（' + state.tasks.length + '）</h3><span class="more">按截止时间排序</span></div>' +
      '<table class="table"><thead><tr><th>任务</th><th>课程</th><th>截止</th><th>进度</th><th>状态</th><th>操作</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="card" style="margin-top:16px"><div class="card-head"><h3>课程表</h3><span class="more">排程时自动避开上课时间</span></div>' +
      '<div class="card-pad" style="display:flex;gap:10px;flex-wrap:wrap">' +
      state.courses.map(function (c) {
        return '<div style="border:1px solid var(--line);border-radius:12px;padding:10px 13px;min-width:150px">' +
          '<div style="font-size:12.5px;font-weight:600"><i class="dot" style="background:' + c.color + '"></i> ' + c.name + '</div>' +
          '<div style="font-size:11px;color:#9aa0b0;margin-top:5px">' + c.slots.map(function (s) {
            return WEEKDAYS[s.day] + ' ' + hm(s.start) + '-' + hm(s.end);
          }).join('<br>') + '</div></div>';
      }).join('') + '</div></div>';

    el.tasks.querySelectorAll('[data-done]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = taskById(b.getAttribute('data-done'));
        t.status = 'done'; t.doneMin = t.est * 60;
        save(); plan = buildPlan(); renderTasks(); renderToday(); toast('已完成：' + t.title);
      });
    });
  }

  function renderWeek() {
    var today = startOfDay(new Date());
    var days = plan.days;
    var events = [];
    days.forEach(function (d) {
      d.blocks.forEach(function (b) { events.push({ date: d.date, start: b.start, end: b.end, title: taskById(b.taskId).title, kind: 'plan', color: courseById(b.courseId).color }); });
    });
    state.courses.forEach(function (c) {
      c.slots.forEach(function (s) {
        days.forEach(function (d) {
          if (d.date.getDay() === s.day) events.push({ date: d.date, start: s.start, end: s.end, title: c.name, kind: 'course', color: c.color });
        });
      });
    });

    var head = '<div class="wg-head"></div>' + days.map(function (d) {
      return '<div class="wg-head' + (dayKey(d.date) === dayKey(today) ? ' today' : '') + '">' +
        WEEKDAYS[d.date.getDay()].replace('周', '周') + '<div style="font-size:10px;opacity:.7">' + shortDate(d.date) + '</div></div>';
    }).join('');

    var rows = '';
    for (var h = 8; h < 22; h++) {
      rows += '<div class="wg-hour">' + hm(h * 60) + '</div>';
      days.forEach(function (d) {
        var cellEvents = events.filter(function (e) { return dayKey(e.date) === dayKey(d.date) && Math.floor(e.start / 60) === h; });
        var inner = cellEvents.map(function (e) {
          var hh = (e.end - e.start) / 60;
          return '<div class="wg-event ' + e.kind + '" style="height:' + Math.max(20, hh * 52 - 6) + 'px;' + (e.kind === 'plan' ? 'background:linear-gradient(135deg,' + e.color + ',' + e.color + 'cc);' : '') + '">' +
            '<b>' + esc(e.title.length > 9 ? e.title.slice(0, 9) + '…' : e.title) + '</b><span>' + hm(e.start) + '–' + hm(e.end) + '</span></div>';
        }).join('');
        rows += '<div class="wg-cell">' + inner + '</div>';
      });
    }

    el.week.innerHTML = '<div class="card"><div class="card-head"><h3>未来 7 天</h3><span class="more">浅色＝上课，实色＝自动排入的专注块</span></div>' +
      '<div class="week"><div class="week-grid">' + head + rows + '</div></div></div>';
  }

  function renderReview() {
    var items = state.reviews.slice().sort(function (a, b) { return parseDate(a.due) - parseDate(b.due); });
    var list = items.map(function (r) {
      var bars = '';
      for (var i = 0; i < 4; i++) bars += '<i class="' + (i <= r.stage ? 'on' : '') + '"></i>';
      return '<div class="rv"><div class="rv-stage">' + bars + '</div><div class="rv-main">' +
        '<div class="rv-title">' + esc(r.title) + '</div>' +
        '<div class="rv-meta">第 ' + (r.stage + 1) + ' 轮复习 · ' + humanLeft(parseDate(r.due)) + '</div></div>' +
        '<button class="ghost" data-rev="' + r.id + '">完成本轮</button></div>';
    }).join('');
    if (!items.length) list = '<div class="empty-state">复习队列已清空</div>';

    el.review.innerHTML = '<div class="grid g21">' +
      '<div class="card"><div class="card-head"><h3>间隔重复队列</h3><span class="more">1 / 3 / 7 / 15 天</span></div>' +
      '<div class="review-list">' + list + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>规则说明</h3></div><div class="card-pad" style="font-size:12.5px;line-height:2;color:#4b5163">' +
      '任务标记完成后，自动生成 4 轮复习：<br>' +
      '<b>第 1 轮</b> +1 天 · 当天回忆，确认短期记忆<br>' +
      '<b>第 2 轮</b> +3 天 · 错题重做<br>' +
      '<b>第 3 轮</b> +7 天 · 换题型迁移<br>' +
      '<b>第 4 轮</b> +15 天 · 考前检索<br>' +
      '<span style="color:#9aa0b0;font-size:11.5px">复习同样参与排程，占用当日专注块。</span></div></div></div>';

    el.review.querySelectorAll('[data-rev]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = state.reviews.filter(function (x) { return x.id === b.getAttribute('data-rev'); })[0];
        if (!r) return;
        if (r.stage >= 3) { state.reviews = state.reviews.filter(function (x) { return x.id !== r.id; }); }
        else {
          r.stage += 1;
          var gaps = [1, 3, 7, 15];
          var d = addDays(new Date(), gaps[Math.min(r.stage, 3)]);
          d.setHours(20, 0, 0, 0);
          r.due = isoLocal(d);
        }
        save(); renderReview(); toast('复习进度已更新');
      });
    });
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  // ---------------- 视图切换 ----------------
  var VIEWS = {
    today: { title: '今日驾驶舱', sub: '把课程、作业、复习压进一条时间线', render: renderToday },
    tasks: { title: '任务与课程', sub: '越早录入，排程越准', render: renderTasks },
    week: { title: '周计划', sub: '7 天 × 14 小时的专注块布局', render: renderWeek },
    review: { title: '复习队列', sub: '间隔重复，别让做过的题白做', render: renderReview }
  };

  function currentView() {
    var h = (location.hash || '').replace('#/', '');
    return VIEWS[h] ? h : 'today';
  }

  function show(view) {
    Object.keys(VIEWS).forEach(function (k) {
      document.getElementById('view-' + k).hidden = (k !== view);
    });
    document.querySelectorAll('#nav a').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-view') === view);
    });
    el.title.textContent = VIEWS[view].title;
    el.sub.textContent = VIEWS[view].sub;
    VIEWS[view].render();
  }

  // ---------------- 交互 ----------------
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () { t.classList.remove('show'); setTimeout(function () { t.remove(); }, 300); }, 1900);
  }

  function openModal() {
    el.courseSelect.innerHTML = state.courses.map(function (c) { return '<option value="' + c.id + '">' + c.name + '</option>'; }).join('');
    var d = addDays(new Date(), 1); d.setHours(23, 59, 0, 0);
    el.form.elements['due'].value = isoLocal(d);
    el.modal.hidden = false;
    setTimeout(function () { el.form.elements['title'].focus(); }, 30);
  }
  function closeModal() { el.modal.hidden = true; el.form.reset(); }

  function bind() {
    document.getElementById('btnAdd').addEventListener('click', openModal);
    document.getElementById('btnClose').addEventListener('click', closeModal);
    document.getElementById('btnCancel').addEventListener('click', closeModal);
    el.modal.addEventListener('click', function (e) { if (e.target === el.modal) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !el.modal.hidden) closeModal(); });

    el.form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = el.form.elements;
      var t = {
        id: uid(), courseId: f['courseId'].value, title: f['title'].value.trim(),
        type: f['type'].value, due: f['due'].value, est: parseFloat(f['est'].value) || 2,
        weight: parseInt(f['weight'].value, 10) || 20, difficulty: parseInt(f['difficulty'].value, 10) || 3,
        status: 'todo', doneMin: 0
      };
      if (!t.title) return;
      state.tasks.push(t);
      save(); plan = buildPlan();
      closeModal(); show(currentView()); renderToday(); toast('已加入计划：' + t.title);
    });

    document.getElementById('btnDemo').addEventListener('click', function () {
      state = demoState(); save(); plan = buildPlan(); show(currentView()); toast('已载入示例数据');
    });

    document.getElementById('btnExport').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'studypilot-data.json';
      a.click();
      URL.revokeObjectURL(a.href);
      toast('数据已导出');
    });

    window.addEventListener('hashchange', function () { show(currentView()); });
  }

  // ---------------- 启动 ----------------
  function boot() {
    load();
    plan = buildPlan();
    bind();
    var params = new URLSearchParams(location.search);
    if (params.get('view') && VIEWS[params.get('view')]) {
      history.replaceState(null, '', '#/' + params.get('view'));
    }
    el.clock.innerHTML = fmtClock();
    document.getElementById('termName').textContent = state.semester || '2026 秋季学期';
    document.getElementById('termWeek').textContent = '第 ' + (state.week || 15) + ' 周';
    show(currentView());
    if (params.get('modal') === '1') { openModal(); el.modal.style.background = 'rgba(17,20,32,.42)'; }
    setInterval(function () { el.clock.innerHTML = fmtClock(); }, 30000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
