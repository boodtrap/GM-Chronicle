// Build script: extraheert de Reports-module (rapport-converter) uit
// Grepolis Manager-1.5.user.js en genereert standalone GM-Chronicle.user.js
// met compat-laag.
const fs = require('fs');
const path = require('path');

const MAIN = path.join(__dirname, '..', 'Grepolis Manager-1.5.user.js');
const OUT = path.join(__dirname, 'GM-Chronicle.user.js');

const lines = fs.readFileSync(MAIN, 'utf8').split('\n');

// GPM_Reports is een `const GPM_Reports = { ... };` object (geen GPM_whenReady).
function extractReports() {
    let start = -1;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].replace(/\r+$/, '') === '    const GPM_Reports = {') { start = i; break; }
    }
    if (start < 0) throw new Error('Start niet gevonden: GPM_Reports');
    // einde: de regel `    };` direct voor `const GPM_GodTools`
    let end = -1;
    for (let i = start + 1; i < lines.length; i++) {
        if (lines[i].replace(/\r+$/, '') === '    const GPM_GodTools = {') { end = i - 1; break; }
    }
    if (end < 0) throw new Error('Einde niet gevonden: GPM_Reports');
    // trim eventuele lege regels aan het eind
    while (end > start && lines[end].trim() === '') end--;
    if (lines[end].replace(/\r+$/, '') !== '    };') throw new Error('Onverwacht einde GPM_Reports: ' + lines[end]);
    return lines.slice(start, end + 1).map(l => l.replace(/\r+$/, '')).join('\n');
}

let reports = extractReports();
console.log('GPM_Reports:', reports.split('\n').length, 'regels');

// De BB-output is MH-stijl (mhgr.pl head/foot/cellen) — geen extra patch nodig.
if (!reports.includes('mhgr.pl')) throw new Error('MH-layout (mhgr.pl) niet gevonden in GPM_Reports');

// De module staat in de core-IIFE met 4-spaces indent; uitlijnen naar
// eigen IIFE-niveau (4 spaces behouden is prima binnen onze wrapper).
// Compat-namen die de module gebruikt: GPM, GPM_API, GPM_UI, GPM_WorldData.
// GPM_API.getPlayerId bestond niet in de core (latente bug); compat levert hem.

const compat = `
    'use strict';

    console.log('[GM-Chronicle] Script geladen, versie 1.0');

    // ---------- Storage (GM_ + localStorage mirror) ----------
    const storage = {
        _normalize: function(value) {
            if (value === 'true') return true;
            if (value === 'false') return false;
            if (typeof value === 'string' && (value.startsWith('{') || value.startsWith('['))) {
                try { return JSON.parse(value); } catch (e) {}
            }
            return value;
        },
        get: function(key, defaultValue = null) {
            try {
                if (typeof GM_getValue !== 'undefined') {
                    const value = GM_getValue(key, undefined);
                    if (value !== undefined && value !== null) return this._normalize(value);
                }
            } catch (e) {}
            try {
                const raw = localStorage.getItem('gm_' + key);
                if (raw !== null) {
                    let value = JSON.parse(raw);
                    if (typeof value === 'string') value = this._normalize(value);
                    return value;
                }
            } catch (e) {}
            return defaultValue;
        },
        set: function(key, value) {
            const storedVal = typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
            try { if (typeof GM_setValue !== 'undefined') GM_setValue(key, storedVal); } catch (e) {}
            try { localStorage.setItem('gm_' + key, JSON.stringify(storedVal)); } catch (e) {}
        },
        delete: function(key) {
            try { if (typeof GM_deleteValue !== 'undefined') GM_deleteValue(key); } catch (e) {}
            try { localStorage.removeItem('gm_' + key); } catch (e) {}
        }
    };

    // ---------- Log ----------
    const log = function(module, message, type) {
        const prefix = '[GM-Chronicle:' + module + ']';
        if (type === 'error') console.error(prefix, message);
        else if (type === 'warn') console.warn(prefix, message);
        else if (type === 'success') console.log(prefix, '\\u2713', message);
        else console.log(prefix, message);
    };

    // ---------- API ----------
    const API = {
        getUW: function() { return typeof unsafeWindow !== 'undefined' ? unsafeWindow : window; },
        getTownId: function() {
            const uw = this.getUW();
            return (uw.Game && uw.Game.townId) || null;
        },
        getWorldId: function() {
            const uw = this.getUW();
            return (uw.Game && uw.Game.world_id) || null;
        },
        getPlayerId: function() {
            const uw = this.getUW();
            return (uw.Game && (uw.Game.player_id || uw.Game.playerId)) || null;
        },
        getCSRFToken: function() {
            const uw = this.getUW();
            return (uw.Game && (uw.Game.csrfToken || uw.Game.token || uw.Game.h_token)) || null;
        },
        nlInit: function() {
            const uw = this.getUW();
            const lang = (uw.Game && uw.Game.locale_lang) ? String(uw.Game.locale_lang).split('_')[0] : 'en';
            return { nl_init: lang };
        },
        isAdvisorActive: function(advisor) {
            const uw = this.getUW();
            if (!uw.Game || !uw.Game.premium_features) return false;
            const expiry = uw.Game.premium_features[advisor];
            if (!expiry) return false;
            const now = (uw.Timestamp ? uw.Timestamp.now() : Date.now() / 1000);
            return expiry >= now;
        },
        // Externe GET — alleen *.grepolis.com data-bestanden (steden/spelers)
        externalGet: function(url, options) {
            options = options || {};
            let parsed;
            try { parsed = new URL(url); } catch (e) { return Promise.reject(new Error('Ongeldige URL')); }
            const host = parsed.hostname.toLowerCase();
            if (parsed.protocol !== 'https:' || !(host === 'grepolis.com' || host.endsWith('.grepolis.com'))) {
                return Promise.reject(new Error('Host niet toegestaan: ' + host));
            }
            return new Promise((resolve, reject) => {
                const complete = (status, responseText) => {
                    if (status < 200 || status >= 300) {
                        reject(new Error('HTTP ' + status));
                        return;
                    }
                    resolve({
                        ok: true,
                        status: status,
                        json: async function() { return JSON.parse(responseText || ''); },
                        text: async function() { return responseText || ''; }
                    });
                };
                if (typeof GM_xmlhttpRequest === 'function') {
                    GM_xmlhttpRequest({
                        method: 'GET',
                        url: parsed.href,
                        timeout: options.timeout || 15000,
                        onload: function(res) { complete(res.status, res.responseText); },
                        onerror: function(err) { reject(new Error(err && err.error || 'Request mislukt')); },
                        ontimeout: function() { reject(new Error('Request verlopen')); }
                    });
                    return;
                }
                fetch(parsed.href, { credentials: 'omit' })
                    .then(function(resp) { return resp.text().then(function(t) { complete(resp.status, t); }); })
                    .catch(reject);
            });
        }
    };

    // ---------- WorldData (minimaal: towns + players) ----------
    const WorldData = {
        cache: new Map(),
        pending: new Map(),
        cacheWorld: null,

        getWorld: function() {
            const world = String(API.getWorldId() || '').toLowerCase();
            if (!/^[a-z0-9]+$/.test(world)) throw new Error('Werelddata niet beschikbaar: ongeldige wereld-id');
            if (this.cacheWorld !== world) {
                this.cache.clear();
                this.pending.clear();
                this.cacheWorld = world;
            }
            return world;
        },

        parseCSV: function(text) {
            if (!text || !text.trim()) return [];
            const linesArr = text.trim().split(/\\r?\\n/);
            const firstLine = linesArr[0];
            const delimiter = (firstLine.match(/\\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\\t' : ',';
            return linesArr.map(function(line) {
                const row = [];
                let value = '';
                let quoted = false;
                for (let index = 0; index < line.length; index++) {
                    const char = line[index];
                    if (char === '"') {
                        if (quoted && line[index + 1] === '"') {
                            value += '"';
                            index++;
                        } else {
                            quoted = !quoted;
                        }
                    } else if (char === delimiter && !quoted) {
                        row.push(value);
                        value = '';
                    } else {
                        value += char;
                    }
                }
                row.push(value);
                return row;
            });
        },

        getFile: function(name, transform) {
            const world = this.getWorld();
            const key = world + ':' + name;
            const ttl = Math.max(60000, Number(storage.get('world_cache_ttl', 21600000)) || 21600000);
            const cached = this.cache.get(key);
            if (cached && Date.now() - cached.timestamp < ttl) return Promise.resolve(cached.value);
            if (this.pending.has(key)) return this.pending.get(key);

            const request = API.externalGet('https://' + world + '.grepolis.com/data/' + name + '.txt')
                .then(function(response) { return response.text(); })
                .then(function(text) {
                    const value = transform(WorldData.parseCSV(text));
                    WorldData.cache.set(key, { timestamp: Date.now(), value: value });
                    return value;
                })
                .finally(function() { WorldData.pending.delete(key); });
            this.pending.set(key, request);
            return request;
        },

        getPlayers: function() {
            return this.getFile('players', function(rows) {
                const list = rows.map(function(row) {
                    return {
                        id: Number(row[0]), name: row[1], allianceId: Number(row[2]) || 0,
                        points: Number(row[3]) || 0, rank: Number(row[4]) || 0, towns: Number(row[5]) || 0
                    };
                }).filter(function(item) { return Number.isFinite(item.id); });
                return { list: list, byId: new Map(list.map(function(item) { return [item.id, item]; })) };
            });
        },

        getTowns: function() {
            return this.getFile('towns', function(rows) {
                const list = rows.map(function(row) {
                    return {
                        id: Number(row[0]), playerId: Number(row[1]), name: row[2],
                        x: Number(row[3]), y: Number(row[4]), islandPos: Number(row[5]) || 0, points: Number(row[6]) || 0
                    };
                }).filter(function(item) { return Number.isFinite(item.id); });
                const byId = new Map(list.map(function(item) { return [item.id, item]; }));
                const byPlayer = new Map();
                list.forEach(function(item) {
                    if (!byPlayer.has(item.playerId)) byPlayer.set(item.playerId, []);
                    byPlayer.get(item.playerId).push(item);
                });
                return { list: list, byId: byId, byPlayer: byPlayer };
            });
        }
    };

    // ---------- Toast ----------
    const toast = function(message, type) {
        let stack = document.getElementById('gm-toast-stack');
        if (!stack) {
            stack = document.createElement('div');
            stack.id = 'gm-toast-stack';
            document.body.appendChild(stack);
        }
        const el = document.createElement('div');
        el.className = 'gm-toast ' + (type || 'info');
        el.textContent = String(message);
        stack.appendChild(el);
        setTimeout(function() {
            el.style.opacity = '0';
            el.style.transition = 'opacity .4s';
            setTimeout(function() { el.remove(); }, 400);
        }, 4000);
    };

    // ---------- Notify (in-game + desktop + toast; GEEN externe uploads) ----------
    const notify = function(message, options) {
        options = options || {};
        const type = options.type || 'info';
        const title = options.title || 'GM-Chronicle';
        log('Notify', message, type);
        try {
            const uw = API.getUW();
            if (uw && uw.HumanMessage) {
                if (type === 'error' && typeof uw.HumanMessage.error === 'function') uw.HumanMessage.error(message);
                else if (type === 'success' && typeof uw.HumanMessage.success === 'function') uw.HumanMessage.success(message);
                else if (type === 'warn' && typeof uw.HumanMessage.warning === 'function') uw.HumanMessage.warning(message);
            }
        } catch (e) {}
        if (options.desktop !== false && storage.get('notify_desktop', true) && typeof GM_notification === 'function') {
            try { GM_notification({ title: title, text: String(message), timeout: options.timeout || 6000 }); } catch (e) {}
        }
        toast(message, type);
    };

    // ---------- UI-panel met tabs ----------
    const UI = {
        panel: null,
        callbacks: {},
        activeTab: null,

        styles: \`
            #gm-chronicle-launcher {
                position: fixed; top: 1px; left: 560px; z-index: 9999;
                width: 34px; height: 34px; border-radius: 6px;
                background-color: #000;
                border: 1px solid #d4af37;
                color: #ffd700; font-size: 16px;
                cursor: pointer;
                box-shadow: 0 0 5px rgba(212,175,55,0.45), inset 0 0 4px rgba(212,175,55,0.25);
                display: flex; align-items: center; justify-content: center;
                transition: box-shadow 0.15s ease, border-color 0.15s ease;
            }
            #gm-chronicle-launcher:hover {
                border-color: #ffd700;
                box-shadow: 0 0 10px rgba(255,215,0,0.7), inset 0 0 6px rgba(255,215,0,0.3);
            }
            #gm-chronicle-panel {
                position: fixed; top: 50px; right: 8px; z-index: 100001;
                width: 380px; max-height: 82vh; display: none; flex-direction: column;
                background: rgba(20,20,28,0.97); color: #eee;
                border: 1px solid #d4af37; border-radius: 8px;
                box-shadow: 0 6px 24px rgba(0,0,0,0.6);
                font-family: Arial, sans-serif; font-size: 12px;
            }
            #gm-chronicle-panel.visible { display: flex; }
            #gm-chronicle-header {
                display: flex; justify-content: space-between; align-items: center;
                padding: 8px 10px; background: rgba(212,175,55,0.15);
                border-bottom: 1px solid rgba(212,175,55,0.4); border-radius: 8px 8px 0 0;
                font-weight: 700; color: #ffd700; cursor: move; user-select: none;
            }
            #gm-chronicle-close { background: none; border: none; color: #ffd700; font-size: 18px; cursor: pointer; }
            #gm-chronicle-tabs { display: flex; gap: 4px; padding: 6px 8px 0; flex-wrap: wrap; }
            .gm-tab {
                background: rgba(255,255,255,0.08); border: 1px solid rgba(212,175,55,0.4);
                color: #ddd; padding: 5px 9px; border-radius: 4px; cursor: pointer;
                font-size: 11px; font-weight: 600; transition: all .2s; user-select: none;
            }
            .gm-tab:hover { background: rgba(212,175,55,0.25); color: #fff; }
            .gm-tab.active { background: #d4af37; color: #1a1a1a; border-color: #ffd700; }
            #gm-chronicle-contents { flex: 1; overflow-y: auto; padding: 8px; }
            .gm-tab-content { display: none; }
            .gm-tab-content.active { display: block; }
            .gm-section {
                margin-bottom: 12px; padding: 10px 12px; background: rgba(255,255,255,0.04); border-radius: 6px; border: 1px solid rgba(255,255,255,0.08);
            }
            .gm-section-title { font-weight: bold; color: #ffd700; margin-bottom: 8px; font-size: 12px; border-bottom: 1px solid rgba(212,175,55,0.3); padding-bottom: 4px; }
            .gm-button {
                background: linear-gradient(135deg, #d4af37 0%, #b8962e 100%); color: #1a1a1a;
                border: 1px solid #ffd700; padding: 6px 12px; border-radius: 5px;
                cursor: pointer; font-size: 11px; font-weight: 600; transition: all .2s;
                display: inline-flex; align-items: center; justify-content: center; gap: 5px;
            }
            .gm-button:hover { background: linear-gradient(135deg, #ffd700 0%, #d4af37 100%); box-shadow: 0 2px 10px rgba(212,175,55,0.4); }
            .gm-button-secondary { background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #eee; }
            .gm-button-secondary:hover { background: rgba(255,255,255,0.2); color: #fff; }
            .gm-input, .gm-select {
                width: 100%; padding: 6px 8px; background: rgba(0,0,0,0.35);
                border: 1px solid rgba(212,175,55,0.5); border-radius: 4px; color: #fff;
                margin: 4px 0; box-sizing: border-box; font-size: 11px;
            }
            .gm-input:focus, .gm-select:focus { outline: none; border-color: #ffd700; box-shadow: 0 0 5px rgba(212,175,55,0.5); }
            .gm-badge { padding: 3px 8px; border-radius: 4px; font-size: 10.5px; font-weight: bold; letter-spacing: .5px; display: inline-block; }
            .gm-badge-idle { background: #33394a; color: #aaa; border: 1px solid #4a5168; }
            .gm-badge-success { background: rgba(76,175,80,0.2); border: 1px solid #4caf50; color: #69f0ae; }
            .gm-badge-error { background: rgba(244,67,54,0.2); border: 1px solid #f44336; color: #ff5252; }
            .gm-badge-info { background: rgba(33,150,243,0.2); border: 1px solid #2196f3; color: #40c4ff; }
            .gm-muted { color: #aaa; font-size: 11px; }
            label.gm-muted { display: block; margin: 6px 0 2px; }
            .gm-table { border-collapse: collapse; }
            .gm-table th, .gm-table td { padding: 3px 6px; border-bottom: 1px solid rgba(127,101,58,0.4); text-align: left; }
            .gm-log-container { font-family: monospace; font-size: 10px; max-height: 100px; overflow-y: auto; }
            .gm-log-entry { padding: 1px 0; }
            .gm-log-info { color: #aaa; }
            .gm-log-success { color: #69f0ae; }
            .gm-log-error { color: #ff5252; }
            .gm-log-warn { color: #ffb74d; }
            #gm-toast-stack { position: fixed; bottom: 16px; right: 16px; z-index: 100000; display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
            .gm-toast { pointer-events: auto; min-width: 220px; max-width: 320px; padding: 8px 12px; border-radius: 6px; color: #fff; font-size: 12px; background: #2a2f45; border-left: 4px solid #90caf9; box-shadow: 0 4px 16px rgba(0,0,0,0.4); transition: opacity .4s; }
            .gm-toast.success { border-left-color: #81c784; } .gm-toast.error { border-left-color: #e57373; } .gm-toast.warn { border-left-color: #ffb74d; }
        \`,

        ensurePanel: function() {
            if (this.panel) return this.panel;
            if (typeof GM_addStyle !== 'undefined') GM_addStyle(this.styles);
            else { const s = document.createElement('style'); s.textContent = this.styles; document.head.appendChild(s); }

            const launcher = document.createElement('button');
            launcher.id = 'gm-chronicle-launcher';
            launcher.textContent = '\\uD83D\\uDCDC';
            launcher.title = 'GM Chronicle';
            launcher.addEventListener('click', () => this.toggle());
            document.body.appendChild(launcher);

            this.panel = document.createElement('div');
            this.panel.id = 'gm-chronicle-panel';
            this.panel.innerHTML =
                '<div id="gm-chronicle-header"><span>\\uD83D\\uDCDC GM Chronicle</span><button id="gm-chronicle-close" title="Sluiten">\\u00D7</button></div>' +
                '<div id="gm-chronicle-tabs"></div>' +
                '<div id="gm-chronicle-contents"></div>';
            document.body.appendChild(this.panel);

            this.panel.querySelector('#gm-chronicle-close').addEventListener('click', () => this.toggle());
            this.panel.querySelector('#gm-chronicle-header').addEventListener('click', (e) => {
                if (e.target.id === 'gm-chronicle-close') return;
                const header = e.currentTarget;
                const startX = e.clientX, startY = e.clientY;
                const rect = this.panel.getBoundingClientRect();
                const offX = startX - rect.left, offY = startY - rect.top;
                const move = (ev) => {
                    this.panel.style.left = (ev.clientX - offX) + 'px';
                    this.panel.style.top = (ev.clientY - offY) + 'px';
                    this.panel.style.right = 'auto';
                };
                const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
                document.addEventListener('mousemove', move);
                document.addEventListener('mouseup', up);
            });

            this.panel.addEventListener('click', (e) => {
                const toggle = e.target.closest('.gm-toggle-switch, .gm-toggle-btn');
                if (toggle) {
                    const key = toggle.getAttribute('data-key') || (toggle.dataset && toggle.dataset.key);
                    toggle.classList.toggle('active');
                    const isActive = toggle.classList.contains('active');
                    storage.set(key, isActive);
                    const cb = this.callbacks[toggle.id];
                    this.executeCallback(cb, isActive);
                    return;
                }
                const btn = e.target.closest('button.gm-button[data-btn-id]');
                if (btn) {
                    const btnId = btn.getAttribute('data-btn-id') || (btn.dataset && btn.dataset.btnId);
                    this.executeCallback(this.callbacks[btnId], e);
                    return;
                }
            });
            return this.panel;
        },

        toggle: function() {
            const p = this.ensurePanel();
            p.classList.toggle('visible');
        },

        executeCallback: function(callback, ...args) {
            if (typeof callback === 'function') {
                try { callback(...args); } catch (e) { log('UI', 'Fout in callback: ' + e.message, 'error'); }
            }
        },

        addTab: function(id, title, content) {
            const panel = this.ensurePanel();
            const tabsContainer = panel.querySelector('#gm-chronicle-tabs');
            const contentsContainer = panel.querySelector('#gm-chronicle-contents');
            if (document.getElementById('gm-tab-' + id)) {
                document.getElementById('gm-tab-' + id).innerHTML = content;
                return;
            }
            const tab = document.createElement('div');
            tab.className = 'gm-tab';
            tab.textContent = title;
            tab.setAttribute('data-tab', id);
            tab.addEventListener('click', () => this.switchTab(id));
            tabsContainer.appendChild(tab);

            const contentDiv = document.createElement('div');
            contentDiv.className = 'gm-tab-content';
            contentDiv.id = 'gm-tab-' + id;
            contentDiv.innerHTML = content;
            contentsContainer.appendChild(contentDiv);
            if (!this.activeTab) this.switchTab(id);
        },

        switchTab: function(id) {
            const panel = this.panel;
            if (!panel) return;
            this.activeTab = id;
            panel.querySelectorAll('.gm-tab').forEach(t => t.classList.toggle('active', t.getAttribute('data-tab') === id));
            panel.querySelectorAll('.gm-tab-content').forEach(c => c.classList.toggle('active', c.id === 'gm-tab-' + id));
        },

        setTabVisibility: function() {},

        createToggle: function(label, key, defaultValue, callback) {
            const currentValue = storage.get(key, defaultValue);
            const toggleId = 'gm-toggle-' + key.replace(/[^a-zA-Z0-9]/g, '_');
            if (callback) this.callbacks[toggleId] = callback;
            return '<button type="button" class="gm-toggle-btn ' + (currentValue ? 'active' : '') + '" id="' + toggleId + '" data-key="' + key + '" data-toggle-id="' + toggleId + '">' + label + '</button>';
        },

        createButton: function(label, onClick, className, extraStyle) {
            const buttonId = 'gm-btn-' + Math.random().toString(36).substr(2, 9);
            if (onClick) this.callbacks[buttonId] = onClick;
            return '<button class="gm-button ' + (className || '') + '" id="' + buttonId + '" data-btn-id="' + buttonId + '" style="' + (extraStyle || '') + '">' + label + '</button>';
        }
    };

    // ---------- GPM facade ----------
    const GPM = {
        version: '1.0',
        worldId: null,
        townId: null,
        csrfToken: null,
        storage: storage,
        log: function(module, message, type) { log(module, message, type); },
        notify: notify
    };

    const GPM_API = API;
    const GPM_UI = UI;
    const GPM_WorldData = WorldData;

    // ---------- Game-ready ----------
    function waitForGame(callback, maxAttempts) {
        let attempts = 0;
        const limit = maxAttempts || 60;
        const timer = setInterval(() => {
            attempts++;
            const uw = API.getUW();
            const isGameReady = uw && uw.Game && (uw.Game.townId || uw.Game.player_id);
            if (isGameReady || attempts >= limit) {
                clearInterval(timer);
                if (!isGameReady) console.log('[GM-Chronicle] Game niet gedetecteerd na ' + attempts + ' pogingen');
                callback();
            }
        }, 200);
    }

    waitForGame(function() {
        const uw = API.getUW();
        try {
            if (uw.Game) {
                GPM.worldId = uw.Game.world_id || null;
                GPM.townId = uw.Game.townId || null;
                GPM.csrfToken = (uw.Game.csrfToken || uw.Game.token || uw.Game.h_token) || null;
            }
        } catch (e) {}
        try {
            GPM_Reports.init();
            log('Core', 'GM-Chronicle geladen', 'success');
        } catch (e) {
            log('Core', 'GPM_Reports kon niet initialiseren: ' + e.message, 'error');
        }
    });
`;

// De GPM_Reports declaratie staat op 4-space indent in de core-IIFE;
// we plaatsen hem ongewijzigd in onze eigen scope.
const out = `// ==UserScript==
// @name         GM-Chronicle
// @version      1.0
// @description  Grepolis Report Converter: zet geopende gevechts-, ondersteunings- en spionagerapporten om naar BB-tabellen, met radar-stedenzoeker, gesorteerde stedenlijst, muur-opslag en simulator-overdracht. Werkt alleen op expliciete gebruikersacties; markeer-als-gelezen stuurt hooguit één POST per klik.
// @author       Zambia1972, Copyright (c) 2025
// @copyright    Copyright (c) 2025, Zambia1972
// @match        https://zz34.grepolis.com/game/*
// @exclude      forum.*.grepolis.*/*
// @exclude      wiki.*.grepolis.*/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_info
// @grant        GM_openInTab
// @grant        GM_notification
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @connect      *.grepolis.com
// @privacy      Geen persoonsgegevens worden gedeeld met externe servers. Er worden geen externe resources geladen. Alle instellingen worden lokaal opgeslagen via GM_setValue/localStorage. De converter is read-only ten opzichte van de game: hij leest geopende rapporten en_game-data. Enige server-acties zijn (a) GE-data GET's van *.grepolis.com/data/*.txt en alleen als jij de radar of stedenlijst gebruikt, en (b) de "markeer als gelezen"-knoppen in het rapportenoverzicht, die per klik exact één POST naar /game/report sturen (mark_all_read of set_read). Er worden geen automatische requests, polls of uploads uitgevoerd. De gegenereerde BB-code bevat [img]-URL's naar grcrt.net als tekst voor forum-posts; die worden door het script zelf nooit geladen.
// ==/UserScript==

(function() {
${compat}

// ============================================================
// MODULE: Reports (rapport-converter) — extrahiert uit Grepolis Manager
// ============================================================

${reports}

})();
`;

fs.writeFileSync(OUT, out, 'utf8');
console.log('Geschreven:', OUT);
console.log('Totaal:', out.split('\n').length, 'regels');
