/* 吉他指板官网交互：版本信息读取、界面切换、复制邮箱、滚动进场 */
(function () {
  'use strict';

  var root = document.querySelector('.guitar-fretboard');
  if (!root) return;

  var FALLBACK = {
    version: '1.2.1',
    buildNumber: 8,
    buildTime: '2026-12-26 14:42:49',
    apkUrl: 'https://gh.monlor.com/https://github.com/hongyu2016/hongyu2016.github.io/releases/download/apk-v1.2.1-b8/guitarFretboard-1.2.1-b8.apk',
    apkSize: '44.3 MB',
  };

  /* ---------- 版本信息 ---------- */
  function applyVersion(info) {
    var data = info && typeof info === 'object' ? info : {};
    var version = String(data.version || FALLBACK.version);
    var build = Number(data.buildNumber) || FALLBACK.buildNumber;
    var size = String(data.apkSize || FALLBACK.apkSize);
    var date = String(data.buildTime || FALLBACK.buildTime).split(' ')[0];
    var apkUrl = String(data.apkUrl || FALLBACK.apkUrl);

    root.querySelectorAll('[data-version]').forEach(function (el) {
      el.textContent = version;
    });
    root.querySelectorAll('[data-build]').forEach(function (el) {
      el.textContent = String(build);
    });
    root.querySelectorAll('[data-size]').forEach(function (el) {
      el.textContent = size;
    });
    root.querySelectorAll('[data-version-label]').forEach(function (el) {
      el.textContent = 'v' + version + '（' + build + '）';
    });
    root.querySelectorAll('[data-date]').forEach(function (el) {
      el.textContent = date;
    });
    root.querySelectorAll('[data-apk-link]').forEach(function (el) {
      el.setAttribute('href', apkUrl);
      el.setAttribute('download', '');
    });
  }

  applyVersion(FALLBACK);
  fetch('version.json', { cache: 'no-store' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(applyVersion)
    .catch(function () {
      /* 读取失败时保留兜底的本地版本信息 */
    });

  /* ---------- 界面展示切换 ---------- */
  var SCREENS = [
    {
      img: 'assets/screens/practice.png',
      alt: '系统课程界面：S0 准备与发声',
      title: '系统课程：从零开始，一步步来',
      desc: 'S0–S8 系统路线覆盖持琴、调音、按弦、扫弦到弹唱与指弹。每节课都有清晰目标和实操内容，进度自动记录，随时知道下一步学什么。',
      points: ['阶段化课程总览，进度一目了然', '课程可搜索，想学什么直接找', '每课配套实操与曲谱练习'],
    },
    {
      img: 'assets/screens/practice-training.png',
      alt: '专项训练界面：今日演奏技巧与每日 Riff',
      title: '专项训练：碎片时间也能练一点',
      desc: '今日演奏技巧、15 秒 Riff 盲盒、和弦速换、听音练耳、指板实战与音阶闯关，把手指练习和乐理听觉拆成随时能开始的小任务。',
      points: ['今日演奏技巧，每天换一张', '每日 Riff 盲盒，可试听、循环、进打谱台', '听音练耳、和弦速换、指板实战各有专项'],
    },
    {
      img: 'assets/screens/board.png',
      alt: '指板界面：大调音阶指板视图',
      title: '交互式指板：看得到，也听得到',
      desc: '音阶、CAGED、和弦、五度圈四种视图自由切换。选定调式后查看指板上的音位分布，切换固定调 / 首调 / 级数显示，点按任意音即可发声。',
      points: ['大调音阶等指板视图，选调即看', 'CAGED 指型与和弦按法直观呈现', '固定调、首调、级数三种显示方式'],
    },
    {
      img: 'assets/screens/practice-chord.png',
      alt: '和弦工具界面：和弦图鉴与和弦进行',
      title: '和弦工具：按调查、跟着走',
      desc: '和弦图鉴覆盖 12 个调的常用和弦；和弦色彩与进行整理了 57 条常见走向，换调即换和弦，可以跟拍试听，把套路真正听进耳朵里。',
      points: ['12 个调、七个级数加六个色彩和弦', '57 条常见和弦走向，换调即换和弦', '跟拍试听，理解和弦之间的连接'],
    },
    {
      img: 'assets/screens/records.png',
      alt: '练习记录界面：连续打卡、错题明细与学习诊断',
      title: '练习记录：每一次练琴都算数',
      desc: '近半年练习统计、当前连续天数、错题明细与学习诊断集中在一页。错题可一键复习，薄弱环节清清楚楚。',
      points: ['近半年练习情况与连续打卡', '错题明细筛选，一键复习', '学习诊断，看到进步也看到短板'],
    },
  ];

  var tabs = Array.prototype.slice.call(root.querySelectorAll('.showcase__tab'));
  var imgEl = root.querySelector('#showcase-img');
  var titleEl = root.querySelector('#showcase-title');
  var descEl = root.querySelector('#showcase-desc');
  var listEl = root.querySelector('#showcase-list');
  var stepEl = root.querySelector('#showcase-step');
  var copyEl = root.querySelector('.showcase__copy');
  var current = 0;
  var preload = [];

  SCREENS.forEach(function (s) {
    var im = new Image();
    im.src = s.img;
    preload.push(im);
  });

  function renderScreen(index, focusTab) {
    var s = SCREENS[index];
    if (!s) return;
    current = index;
    imgEl.src = s.img;
    imgEl.alt = s.alt;
    titleEl.textContent = s.title;
    descEl.textContent = s.desc;
    listEl.innerHTML = '';
    s.points.forEach(function (text) {
      var li = document.createElement('li');
      li.textContent = text;
      listEl.appendChild(li);
    });
    stepEl.textContent = ('0' + (index + 1)).slice(-2) + ' / 0' + SCREENS.length;
    tabs.forEach(function (tab, i) {
      var active = i === index;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.setAttribute('tabindex', active ? '0' : '-1');
      if (active && focusTab) tab.focus();
    });
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () {
      if (i === current) return;
      copyEl.classList.add('is-switching');
      window.setTimeout(function () {
        renderScreen(i, false);
        copyEl.classList.remove('is-switching');
      }, 120);
    });
    tab.addEventListener('keydown', function (e) {
      var next = null;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = tabs.length - 1;
      if (next !== null) {
        e.preventDefault();
        renderScreen(next, true);
      }
    });
  });

  /* ---------- 复制邮箱 ---------- */
  var copyBtn = root.querySelector('#copy-email');
  if (copyBtn) {
    var copyTimer = null;
    copyBtn.addEventListener('click', function () {
      var email = copyBtn.getAttribute('data-email') || '971976839@qq.com';
      var done = function () {
        copyBtn.textContent = '已复制';
        window.clearTimeout(copyTimer);
        copyTimer = window.setTimeout(function () {
          copyBtn.textContent = '复制邮箱';
        }, 1800);
      };
      var fallbackCopy = function () {
        try {
          var ta = document.createElement('textarea');
          ta.value = email;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          var ok = document.execCommand('copy');
          document.body.removeChild(ta);
          if (ok) done();
          else copyBtn.textContent = email;
        } catch (err) {
          copyBtn.textContent = email;
        }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(email).then(done).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    });
  }

  /* ---------- 微信内置浏览器：下载前提示到系统浏览器打开 ---------- */
  var tip = root.querySelector('#wechat-tip');
  var isWeChat = /MicroMessenger/i.test(navigator.userAgent || '');
  if (tip && isWeChat) {
    var openTip = function () {
      tip.hidden = false;
      var btn = tip.querySelector('.gf-tip__btn');
      if (btn) btn.focus();
    };
    var closeTip = function () {
      tip.hidden = true;
    };
    root.querySelectorAll('[data-apk-link]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        e.preventDefault();
        openTip();
      });
    });
    tip.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('[data-tip-close]')) {
        closeTip();
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !tip.hidden) closeTip();
    });
  }

  /* ---------- 进场动效 ---------- */
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion && 'IntersectionObserver' in window) {
    var targets = root.querySelectorAll(
      '.section__head, .stat, .feature-card, .showcase, .download-card, .footer__brand'
    );
    if (targets.length) {
      root.classList.add('js-reveal');
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              io.unobserve(entry.target);
            }
          });
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
      );
      targets.forEach(function (el, i) {
        el.classList.add('reveal');
        el.style.transitionDelay = (i % 4) * 40 + 'ms';
        io.observe(el);
      });
    }
  }
})();
