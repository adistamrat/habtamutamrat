/* =====================================================================
   English <-> Amharic page translator (works offline, no external service).
   - Needs i18n-am.js (the dictionary) loaded first.
   - Adds a language button in the top-left corner of every page.
   - Remembers the visitor's choice on every page (localStorage "clinic-lang").
   - Also translates text that other scripts add later (messages, slot times...).
   To change a translation, edit i18n-am.js. The key is the exact English text.
   ===================================================================== */
(function () {
    'use strict';

    var STORE = 'clinic-lang';
    var DICT = window.I18N_AM || {};
    var ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
    var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };
    var FONT_URL = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Ethiopic:wght@400;500;600;700&display=swap';

    /* Patterns for text that contains numbers or names (cannot be a fixed dictionary entry). */
    var RULES = [
        [/^Your message was received\. Reference: (.+?)\. Our team will reply to the email address you gave\.$/,
            'መልዕክትዎ ደርሶናል። የማጣቀሻ ቁጥር፦ $1። ቡድናችን በሰጡት ኢሜይል አድራሻ ይመልስልዎታል።'],
        [/^(\d{1,2}:\d{2}) AM$/, '$1 ጠዋት'],
        [/^(\d{1,2}:\d{2}) PM$/, '$1 ከሰዓት']
    ];

    var lang = 'en';
    try { lang = localStorage.getItem(STORE) === 'am' ? 'am' : 'en'; } catch (e) { /* storage blocked */ }
    try {
        var q = new URLSearchParams(location.search).get('lang');
        if (q === 'am' || q === 'en') lang = q;
    } catch (e) { /* old browser */ }

    var observer = null;
    var busy = false;           // true while we write to the page, so we ignore our own changes
    var btn = null, fontAdded = false;

    function norm(s) { return s.replace(/\s+/g, ' ').trim(); }

    function lookup(text) {
        var k = norm(text);
        if (!k || !/[A-Za-z]/.test(k)) return null;
        if (Object.prototype.hasOwnProperty.call(DICT, k)) return DICT[k];
        for (var i = 0; i < RULES.length; i++) {
            if (RULES[i][0].test(k)) return k.replace(RULES[i][0], RULES[i][1]);
        }
        return null;
    }

    function skipped(el, attrsOnly) {
        for (; el && el.nodeType === 1; el = el.parentNode) {
            if ((!attrsOnly && SKIP_TAGS[el.tagName]) || el.hasAttribute('data-no-translate')) return true;
        }
        return false;
    }

    /* ---------- text nodes ---------- */
    function toAmharicText(node) {
        if (node.__am !== undefined && node.data === node.__am) return;     // already done
        if (skipped(node.parentNode)) return;
        var am = lookup(node.data);
        if (am === null) return;
        var m = node.data.match(/^(\s*)[\s\S]*?(\s*)$/);
        node.__en = node.data;
        node.__am = (m ? m[1] : '') + am + (m ? m[2] : '');
        node.data = node.__am;
    }

    function toEnglishText(node) {
        if (node.__en !== undefined && node.data === node.__am) node.data = node.__en;
        delete node.__am; delete node.__en;
    }

    /* ---------- attributes ---------- */
    function attrList(el) {
        var list = ATTRS.slice();
        if (el.tagName === 'META') list.push('content');
        return list;
    }

    function wantedMeta(el) {
        if (el.tagName !== 'META') return true;
        var n = el.getAttribute('name'), p = el.getAttribute('property');
        return n === 'description' || p === 'og:title' || p === 'og:description';
    }

    function toAmharicAttrs(el) {
        if (!wantedMeta(el) || skipped(el, true)) return;
        var list = attrList(el);
        for (var i = 0; i < list.length; i++) {
            var a = list[i];
            if (!el.hasAttribute(a)) continue;
            var cur = el.getAttribute(a);
            if (el.__amAttr && el.__amAttr[a] === cur) continue;
            var am = lookup(cur);
            if (am === null) continue;
            el.__enAttr = el.__enAttr || {}; el.__amAttr = el.__amAttr || {};
            el.__enAttr[a] = cur; el.__amAttr[a] = am;
            el.setAttribute(a, am);
        }
    }

    function toEnglishAttrs(el) {
        if (!el.__enAttr) return;
        for (var a in el.__enAttr) {
            if (el.getAttribute(a) === el.__amAttr[a]) el.setAttribute(a, el.__enAttr[a]);
        }
        delete el.__enAttr; delete el.__amAttr;
    }

    /* ---------- tree walks ---------- */
    function walk(root, toAm) {
        if (!root) return;
        if (root.nodeType === 3) { (toAm ? toAmharicText : toEnglishText)(root); return; }
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        var start = root.nodeType === 9 ? root.documentElement : root;
        if (start.nodeType === 1) (toAm ? toAmharicAttrs : toEnglishAttrs)(start);
        var tw = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null);
        var n;
        while ((n = tw.nextNode())) {
            if (n.nodeType === 3) (toAm ? toAmharicText : toEnglishText)(n);
            else (toAm ? toAmharicAttrs : toEnglishAttrs)(n);
        }
    }

    /* ---------- watch for text added by other scripts ---------- */
    function onMutations(list) {
        if (lang !== 'am' || busy) return;
        busy = true;
        try {
            list.forEach(function (m) {
                if (m.type === 'childList') {
                    m.addedNodes.forEach(function (n) { walk(n, true); });
                } else if (m.type === 'characterData') {
                    toAmharicText(m.target);
                } else if (m.type === 'attributes') {
                    toAmharicAttrs(m.target);
                }
            });
        } finally { busy = false; }
    }

    function startObserver() {
        if (observer || !window.MutationObserver) return;
        observer = new MutationObserver(onMutations);
        observer.observe(document.documentElement, {
            childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ATTRS
        });
    }

    /* ---------- Amharic font + spacing ---------- */
    function addAmharicStyles() {
        if (fontAdded) return;
        fontAdded = true;
        var l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = FONT_URL;
        document.head.appendChild(l);
    }

    function injectBaseStyles() {
        var s = document.createElement('style');
        s.textContent =
            '#langBar{display:flex;align-items:center;justify-content:flex-start;width:100%;box-sizing:border-box;' +
            'padding:6px 12px;background:#0f172a;position:relative;z-index:1200;}' +
            '#langToggle{display:inline-flex;align-items:center;gap:8px;min-height:32px;padding:4px 14px;border:1px solid rgba(255,255,255,.55);' +
            'border-radius:999px;background:transparent;color:#fff;font:600 14px/1.2 Poppins,"Noto Sans Ethiopic",Nyala,sans-serif;cursor:pointer;}' +
            '#langToggle:hover{background:#fff;color:#0f172a;}' +
            '#langToggle:focus-visible{outline:3px solid #38bdf8;outline-offset:2px;}' +
            '#langToggle svg{width:16px;height:16px;flex:none;}' +
            'html[lang="am"] :is(body,h1,h2,h3,h4,h5,h6,p,a,li,span,div,label,button,input,select,textarea,summary,strong,small,em,b,td,th,option):not([class*="fa-"]){' +
            'font-family:"Noto Sans Ethiopic","Poppins",Nyala,"Abyssinica SIL",sans-serif;}' +
            'html[lang="am"] *{letter-spacing:normal !important;text-transform:none !important;}' +
            'html[lang="am"] :is(p,li,summary,label){line-height:1.75;}';
        document.head.appendChild(s);
    }

    /* ---------- the button (top-left corner) ---------- */
    var GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';

    function buildButton() {
        var bar = document.createElement('div');
        bar.id = 'langBar';
        bar.setAttribute('data-no-translate', '');
        btn = document.createElement('button');
        btn.id = 'langToggle';
        btn.type = 'button';
        btn.addEventListener('click', function () { setLang(lang === 'am' ? 'en' : 'am'); });
        bar.appendChild(btn);
        document.body.insertBefore(bar, document.body.firstChild);
        paintButton();
    }

    function paintButton() {
        if (!btn) return;
        if (lang === 'am') {
            btn.innerHTML = GLOBE + '<span>English</span>';
            btn.setAttribute('aria-label', 'Switch the website to English');
            btn.setAttribute('lang', 'en');
        } else {
            btn.innerHTML = GLOBE + '<span>አማርኛ</span>';
            btn.setAttribute('aria-label', 'ድረ ገጹን ወደ አማርኛ ቀይር (Translate to Amharic)');
            btn.setAttribute('lang', 'am');
        }
    }

    /* ---------- switching ---------- */
    function apply() {
        busy = true;
        try {
            if (lang === 'am') { addAmharicStyles(); walk(document, true); }
            else walk(document, false);
            document.documentElement.setAttribute('lang', lang);
        } finally { busy = false; }
        paintButton();
    }

    function setLang(next) {
        lang = next;
        try { localStorage.setItem(STORE, lang); } catch (e) { /* storage blocked */ }
        apply();
    }

    function init() {
        injectBaseStyles();
        buildButton();
        startObserver();
        if (lang === 'am') apply(); else document.documentElement.setAttribute('lang', 'en');
    }

    window.siteLang = { set: setLang, get: function () { return lang; } };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
