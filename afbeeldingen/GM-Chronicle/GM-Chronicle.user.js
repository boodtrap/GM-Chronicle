// ==UserScript==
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
        else if (type === 'success') console.log(prefix, '\u2713', message);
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
            const linesArr = text.trim().split(/\r?\n/);
            const firstLine = linesArr[0];
            const delimiter = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',';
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

        styles: `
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
        `,

        ensurePanel: function() {
            if (this.panel) return this.panel;
            if (typeof GM_addStyle !== 'undefined') GM_addStyle(this.styles);
            else { const s = document.createElement('style'); s.textContent = this.styles; document.head.appendChild(s); }

            const launcher = document.createElement('button');
            launcher.id = 'gm-chronicle-launcher';
            launcher.textContent = '\uD83D\uDCDC';
            launcher.title = 'GM Chronicle';
            launcher.addEventListener('click', () => this.toggle());
            document.body.appendChild(launcher);

            this.panel = document.createElement('div');
            this.panel.id = 'gm-chronicle-panel';
            this.panel.innerHTML =
                '<div id="gm-chronicle-header"><span>\uD83D\uDCDC GM Chronicle</span><button id="gm-chronicle-close" title="Sluiten">\u00D7</button></div>' +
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


// ============================================================
// MODULE: Reports (rapport-converter) — extrahiert uit Grepolis Manager
// ============================================================

    const GPM_Reports = {
        gameOnly: true,
        enabled: false,
        observer: null,
        windowOpenHooked: false,
        scanTimer: null,
        loopTimer: null,
        settings: {},
        activity: [],
        lastText: '',
        dialog: null,
        lastRadarMatches: [],
        lastTslTowns: [],
        defaults: {
            units: true, buildings: true, loot: true, silver: true, cost: true, morale: true,
            powers: true, hideTowns: false, hideAttacker: false, hideDefender: false,
            revoltInfo: true, simLosses: true, conquerCounter: true, messageColor: true
        },
        optionLabels: {
            units: 'Eenheden', buildings: 'Gebouwen (spionage)', loot: 'Buit / grondstoffen', silver: 'Zilver / spionagebericht-info',
            cost: 'Verliezen in grondstoffen (unit cost)', morale: 'Moraal / geluk / nachtbonus',
            powers: 'God en spreuken', hideTowns: 'Stadnamen verbergen',
            hideAttacker: 'Aanvaller verbergen', hideDefender: 'Verdediger verbergen',
            revoltInfo: 'Revolt-info (muur, toren, god, falanx/ram, CS-tijd)',
            simLosses: 'Simulator grondstofverliezen berekenen',
            conquerCounter: 'Conquer counter (aanvallen vs OS in belegering)',
            messageColor: 'Berichten / spelers kleuren op alliantieband'
        },

        init: function() {
            this.settings = Object.assign({}, this.defaults, GPM.storage.get('reports_options', {}));
            this.addTab();
            if (GPM.storage.get('reports_enabled', false)) this.start();
        },

        addTab: function() {
            if (document.getElementById('gm-tab-mgr-reports')) return;
            GPM_UI.addTab('mgr-reports', '📜 Rapporten', this.reportsTabHtml());
            const tab = document.getElementById('gm-tab-mgr-reports');
            this.bindReportsTab(tab);
            this.populateRadarOrigin();
            this.renderSavedWalls();
            this.renderTSL();
        },

        reportsTabHtml: function() {
            return `
                <div class="gm-section">
                    <div class="gm-section-title">Rapport-converter (BB-code)</div>
                    <p class="gm-muted">Zet geopende gevechts-, ondersteunings- en spionagerapporten om naar BB-tabellen inclusief revolt-details, verliezen en speliconen.</p>
                    <label><input id="gm-reports-enabled" type="checkbox"> Rapport-tools & converter inschakelen</label>
                    <div id="gm-reports-status" class="gm-muted" style="margin:5px 0;">Uitgeschakeld</div>
                </div>
                <div class="gm-section">
                    <div class="gm-section-title">Opties & Modules</div>
                    <div id="gm-reports-options" style="display:grid;grid-template-columns:1fr 1fr;gap:4px;"></div>
                    <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
                        <button class="gm-button" id="gm-reports-convert">Open rapport in converter</button>
                        <button class="gm-button gm-button-secondary" id="gm-reports-copy">Kopiëren</button>
                        <button class="gm-button gm-button-secondary" id="gm-reports-paste-active" title="Plak het laatste rapport in het actieve tekstvak">📋 Plak in composer</button>
                    </div>
                </div>
                <div class="gm-section">
                    <div class="gm-section-title">Voorbeeld BB-Code</div>
                    <textarea id="gm-reports-preview" rows="8" style="width:98%;" placeholder="Open een rapport en klik op Converteren of 📋 BB in de rapportbalk."></textarea>
                </div>
                <div class="gm-section">
                    <div class="gm-section-title">🧱 Opgeslagen Muren (Wall Lists)</div>
                    <p class="gm-muted">Overzicht van gespioneerde en waargenomen muurniveaus per stad.</p>
                    <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;">
                        <input type="text" id="gm-walls-search" placeholder="Filter op stad of speler..." style="flex:1;padding:3px 6px;">
                        <button class="gm-button gm-button-secondary" id="gm-walls-export">📋 Exporteer BB</button>
                        <button class="gm-button gm-button-secondary" id="gm-walls-clear">🗑️ Wissen</button>
                    </div>
                    <div id="gm-reports-walls-list" style="max-height:160px;overflow-y:auto;border:1px solid #4a3720;padding:4px;border-radius:4px;"></div>
                </div>
                <div class="gm-section">
                    <div class="gm-section-title">📡 Radar — Stedenzoeker (Townfinder)</div>
                    <p class="gm-muted">Vind vijandelijke steden en spooksteden binnen het maximale Kolonisatieschip (CS) bereik.</p>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
                        <div>
                            <label style="font-size:11px;">Vertrekstad:</label>
                            <select id="gm-radar-origin" style="width:100%;padding:2px;"></select>
                        </div>
                        <div>
                            <label style="font-size:11px;">Max. CS-looptijd (uren):</label>
                            <input type="number" id="gm-radar-hours" value="12" min="1" max="48" style="width:100%;padding:2px;">
                        </div>
                        <div>
                            <label style="font-size:11px;">Minimale punten:</label>
                            <input type="number" id="gm-radar-points" value="3000" min="0" step="500" style="width:100%;padding:2px;">
                        </div>
                        <div>
                            <label style="font-size:11px;">Oceaanfilter (bv. 45,55):</label>
                            <input type="text" id="gm-radar-oceans" placeholder="Alles" style="width:100%;padding:2px;">
                        </div>
                    </div>
                    <button class="gm-button" id="gm-radar-search" style="margin-bottom:6px;">🔍 Zoek steden binnen bereik</button>
                    <div id="gm-radar-results" style="max-height:180px;overflow-y:auto;border:1px solid #4a3720;padding:4px;border-radius:4px;">
                        <div class="gm-muted">Klik op zoeken om doelwitten te analyseren.</div>
                    </div>
                </div>
                <div class="gm-section">
                    <div class="gm-section-title">📑 Gesorteerde Stedenlijst (TSL)</div>
                    <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;">
                        <label style="font-size:11px;">Sorteer op:</label>
                        <select id="gm-tsl-sort" style="padding:2px;">
                            <option value="name">Naam (A-Z)</option>
                            <option value="points">Punten (hoog-laag)</option>
                            <option value="ocean">Oceaan (OC)</option>
                            <option value="island">Eiland</option>
                        </select>
                        <button class="gm-button gm-button-secondary" id="gm-tsl-export">📋 Exporteer BB</button>
                    </div>
                    <div id="gm-tsl-list" style="max-height:150px;overflow-y:auto;border:1px solid #4a3720;padding:4px;border-radius:4px;"></div>
                </div>
                <div class="gm-section">
                    <div class="gm-section-title">Activiteitenlog</div>
                    <div id="gm-reports-log" class="gm-log-container" style="max-height:100px;"></div>
                </div>`;
        },

        bindReportsTab: function(tab) {
            const checkbox = tab.querySelector('#gm-reports-enabled');
            checkbox.checked = !!GPM.storage.get('reports_enabled', false);
            checkbox.addEventListener('change', () => checkbox.checked ? this.start() : this.stop());

            const options = tab.querySelector('#gm-reports-options');
            options.innerHTML = Object.entries(this.optionLabels).map(([key, label]) =>
                `<label><input type="checkbox" data-reports-option="${key}" ${this.settings[key] ? 'checked' : ''}> ${label}</label>`).join('');
            options.addEventListener('change', event => {
                const key = event.target.dataset && event.target.dataset.reportsOption;
                if (!key) return;
                this.settings[key] = event.target.checked;
                GPM.storage.set('reports_options', this.settings);
            });

            tab.querySelector('#gm-reports-convert').addEventListener('click', () => this.convertOpenReport());
            tab.querySelector('#gm-reports-copy').addEventListener('click', () => this.copy(tab.querySelector('#gm-reports-preview').value));
            tab.querySelector('#gm-reports-paste-active').addEventListener('click', () => this.pasteLastReport());

            tab.querySelector('#gm-walls-search').addEventListener('input', () => this.renderSavedWalls());
            tab.querySelector('#gm-walls-export').addEventListener('click', () => this.exportWallsBB());
            tab.querySelector('#gm-walls-clear').addEventListener('click', () => {
                if (confirm('Weet je zeker dat je alle opgeslagen muren wilt wissen?')) {
                    GPM.storage.set('reports_saved_walls', {});
                    this.renderSavedWalls();
                }
            });

            tab.querySelector('#gm-radar-search').addEventListener('click', () => this.runRadar());
            tab.querySelector('#gm-tsl-sort').addEventListener('change', () => this.renderTSL());
            tab.querySelector('#gm-tsl-export').addEventListener('click', () => this.exportTslBB());
        },

        setStatus: function(text, error = false) {
            const status = document.getElementById('gm-reports-status');
            if (status) { status.textContent = text; status.style.color = error ? '#d66' : ''; }
        },

        record: function(message, type = 'info') {
            this.activity.push({ at: new Date().toLocaleTimeString(), message, type });
            this.activity = this.activity.slice(-30);
            GPM.log('Reports', message, type);
            const container = document.getElementById('gm-reports-log');
            if (container) container.replaceChildren(...this.activity.map(item => {
                const row = document.createElement('div');
                row.className = `gm-log-entry gm-log-${item.type}`;
                row.textContent = `[${item.at}] ${item.message}`;
                return row;
            }));
        },

        start: function() {
                        if (this.enabled) return;
            this.enabled = true;
            GPM.storage.set('reports_enabled', true);
            this.applyStyles();
            const toggle = document.getElementById('gm-reports-enabled');
            if (toggle) toggle.checked = true;
            this.hookWindowOpen();
            this.injectButtons();
            this.startLoop();
            this.record('Rapport-converter & tools ingeschakeld.');
            this.setStatus('Actief — converter, simulator, radar en murenbeheer gereed.');
        },

        stop: function(reason = 'Uitgeschakeld.') {
            this.enabled = false;
            GPM.storage.set('reports_enabled', false);
            this.unhookWindowOpen();
            if (this.scanTimer) clearTimeout(this.scanTimer);
            this.scanTimer = null;
            if (this.loopTimer) clearInterval(this.loopTimer);
            this.loopTimer = null;
            document.querySelectorAll('.gm-reports-btn, .gm-simul-btn, .gm-paste-report-btn, .gm-mark-read-btn, .gm-save-wall-btn, #gm-conquest-counter').forEach(node => node.remove());
            this.closeDialog();
            const toggle = document.getElementById('gm-reports-enabled');
            if (toggle) toggle.checked = false;
            this.setStatus(reason);
            if (reason) this.record(reason);
        },

        onEnable: function() {
            this.addTab();
        },

        hookWindowOpen: function() {
            if (this.windowOpenHooked) return;
            try {
                const uw = GPM_API.getUW();
                const observer = uw.$ && uw.$.Observer;
                if (!observer || !uw.GameEvents || !uw.GameEvents.window || !uw.GameEvents.window.open) return;
                observer(uw.GameEvents.window.open).subscribe('gm_reports_window_open', () => {
                    if (this.scanTimer) clearTimeout(this.scanTimer);
                    this.scanTimer = setTimeout(() => {
                        this.scanTimer = null;
                        if (this.enabled) {
                            this.injectButtons();
                            this.injectPasteButtons();
                            this.injectReportListButtons();
                            this.injectWallSaveButton();
                            this.injectConquerCounter();
                            this.hookSimulatorLosses();
                            this.colorizeMessages();
                        }
                    }, 400);
                });
                this.windowOpenHooked = true;
            } catch (error) {
                GPM.log('Reports', `GameEvents.window.open niet gekoppeld: ${error.message}`, 'warn');
            }
        },

        unhookWindowOpen: function() {
            if (!this.windowOpenHooked) return;
            try {
                const uw = GPM_API.getUW();
                uw.$.Observer(uw.GameEvents.window.open).unsubscribe('gm_reports_window_open');
            } catch (error) {
                GPM.log('Reports', `GameEvents.window.open niet losgekoppeld: ${error.message}`, 'warn');
            }
            this.windowOpenHooked = false;
        },

        startLoop: function() {
            if (this.loopTimer) clearInterval(this.loopTimer);
            this.loopTimer = setInterval(() => {
                if (!this.enabled) return;
                this.injectButtons();
                this.injectPasteButtons();
                this.injectReportListButtons();
                this.injectWallSaveButton();
                this.injectConquerCounter();
                this.hookSimulatorLosses();
                this.colorizeMessages();
            }, 1500);
        },

        findReportRoot: function(from) {
            const header = from && from.closest ? from.closest('.gpwindow_content') : null;
            if (header && header.querySelector('#report_report_header')) return header;
            const node = document.querySelector('#report_report_header');
            return node ? (node.closest('.gpwindow_content') || document) : null;
        },

        injectButtons: function() {
            if (!this.enabled) return;
            document.querySelectorAll('#report_report_header').forEach(header => {
                const root = header.closest('.gpwindow_content') || document;
                const host = root.querySelector('#report_report .game_list_footer, .game_list_footer') || header;

                if (!root.querySelector('.gm-reports-btn')) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'gm-reports-btn button';
                    button.textContent = '📋 BB';
                    button.title = 'Rapportgegevens openen en BB-tabel samenstellen';
                    button.addEventListener('click', event => {
                        event.stopPropagation();
                        this.convertOpenReport(root);
                    });
                    host.appendChild(button);
                }

                if (!root.querySelector('.gm-simul-btn')) {
                    const simBtn = document.createElement('button');
                    simBtn.type = 'button';
                    simBtn.className = 'gm-simul-btn button';
                    simBtn.style.cssText = 'margin:2px 4px!important;padding:4px 8px!important;cursor:pointer;';
                    simBtn.textContent = '⚔️ Simulator';
                    simBtn.title = 'Zet eenheden, muur en bonussen over naar de simulator';
                    simBtn.addEventListener('click', event => {
                        event.stopPropagation();
                        try {
                            const data = this.parseReport(root, GPM_API.getUW().GameData || {});
                            this.openInSimulator(data);
                        } catch (e) {
                            GPM.notify(`Simulator overdracht fout: ${e.message}`, { type: 'error' });
                        }
                    });
                    host.appendChild(simBtn);
                }
            });
        },

        injectPasteButtons: function() {
            const wrappers = document.querySelectorAll('.bb_button_wrapper');
            wrappers.forEach(wrap => {
                if (wrap.querySelector('.gm-paste-report-btn')) return;
                const btn = document.createElement('a');
                btn.href = '#';
                btn.className = 'gm-paste-report-btn button_new';
                btn.style.cssText = 'display:inline-block;margin:0 2px;vertical-align:middle;font-size:10px;padding:1px 4px;';
                btn.title = 'Plak het laatst geconverteerde rapport';
                btn.innerHTML = '<span class="middle" style="padding:0 4px;">📋</span>';
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    this.pasteLastReport(wrap);
                });
                wrap.appendChild(btn);
            });
        },

        pasteLastReport: function(fromElement) {
            const lastBB = GPM.storage.get('reports_last_bb', '') || this.lastText;
            if (!lastBB) return GPM.notify('Nog geen rapport geconverteerd. Open eerst een rapport en klik op 📋 BB.', { type: 'warn' });

            const root = fromElement ? fromElement.closest('.gpwindow_content, .notes_container, #forum, .reply_container, form') : document;
            const textarea = root ? root.querySelector('textarea') : document.querySelector('#forum_post_textarea, #message_post_res, textarea:focus, textarea');

            if (!textarea) return GPM.notify('Geen tekstvak gevonden om het rapport in te plakken.', { type: 'error' });

            const val = textarea.value;
            const start = textarea.selectionStart ?? val.length;
            const end = textarea.selectionEnd ?? val.length;
            textarea.value = val.substring(0, start) + lastBB + val.substring(end);
            textarea.selectionStart = textarea.selectionEnd = start + lastBB.length;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            textarea.dispatchEvent(new Event('change', { bubbles: true }));
            textarea.focus();
            GPM.notify('Laatste rapport ingevoegd in tekstvak!', { type: 'success' });
        },

        injectReportListButtons: function() {
            const listFooter = document.querySelector('#report_list .game_list_footer, .report_list .game_list_footer');
            if (!listFooter || listFooter.querySelector('.gm-mark-read-btn')) return;

            const wrap = document.createElement('div');
            wrap.className = 'gm-mark-read-btn';
            wrap.style.cssText = 'display:inline-flex;gap:5px;margin-left:8px;vertical-align:middle;';

            const btnAll = document.createElement('button');
            btnAll.type = 'button';
            btnAll.className = 'button';
            btnAll.style.cssText = 'font-size:11px;padding:2px 7px;';
            btnAll.textContent = '✓ Alles gelezen';
            btnAll.title = 'Markeer alle rapporten in deze map als gelezen';
            btnAll.addEventListener('click', () => this.markReportsRead(true));

            const btnSel = document.createElement('button');
            btnSel.type = 'button';
            btnSel.className = 'button';
            btnSel.style.cssText = 'font-size:11px;padding:2px 7px;';
            btnSel.textContent = '✓ Selectie gelezen';
            btnSel.title = 'Markeer geselecteerde rapporten als gelezen';
            btnSel.addEventListener('click', () => this.markReportsRead(false));

            wrap.append(btnAll, btnSel);
            listFooter.appendChild(wrap);
        },

        markReportsRead: function(all) {
            try {
                const uw = GPM_API.getUW();
                if (all) {
                    if (uw.gpAjax && uw.gpAjax.ajaxPost) {
                        uw.gpAjax.ajaxPost('report', 'mark_all_read', {}, false, () => {
                            this.record('Alle rapporten gemarkeerd als gelezen.', 'success');
                            if (uw.gpAjax.ajaxGet) uw.gpAjax.ajaxGet('report', 'index', {}, false);
                        });
                    }
                } else {
                    const checked = [...document.querySelectorAll('#report_list input[name="id[]"]:checked, .report_list input[type="checkbox"]:checked')].map(i => i.value).filter(Boolean);
                    if (!checked.length) return GPM.notify('Geen rapporten geselecteerd.', { type: 'warn' });
                    if (uw.gpAjax && uw.gpAjax.ajaxPost) {
                        uw.gpAjax.ajaxPost('report', 'set_read', { ids: checked }, false, () => {
                            this.record(`${checked.length} geselecteerde rapport(en) gemarkeerd als gelezen.`, 'success');
                            if (uw.gpAjax.ajaxGet) uw.gpAjax.ajaxGet('report', 'index', {}, false);
                        });
                    }
                }
            } catch (err) {
                this.record(`Markeren als gelezen mislukt: ${err.message}`, 'error');
            }
        },

        injectWallSaveButton: function() {
            const wallWnd = document.querySelector('#building_wall .game_border, #building_wall');
            if (!wallWnd || wallWnd.querySelector('.gm-save-wall-btn')) return;

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'button gm-save-wall-btn';
            btn.style.cssText = 'float:right;margin:4px 8px;padding:4px 10px;font-size:11px;cursor:pointer;';
            btn.textContent = '💾 Muur opslaan';
            btn.title = 'Sla huidige muurgegevens op in de opgeslagen murenlijst';
            btn.addEventListener('click', () => {
                try {
                    const uw = GPM_API.getUW();
                    const townId = uw.Game && uw.Game.townId;
                    const itown = uw.ITowns && uw.ITowns.getCurrentTown && uw.ITowns.getCurrentTown();
                    const townName = itown ? (itown.getName ? itown.getName() : itown.name) : (uw.Game && uw.Game.townName) || `Stad ${townId}`;
                    const wallLevel = itown && itown.buildings ? itown.buildings().getBuildingLevel('wall') : null;
                    const towerLevel = itown && itown.buildings ? itown.buildings().getBuildingLevel('tower') : 0;
                    const player = uw.Game && uw.Game.player_name;
                    const ally = uw.Game && uw.Game.alliance_name;

                    this.saveWallInfo({
                        townId,
                        townName,
                        player,
                        ally,
                        wall: wallLevel,
                        tower: towerLevel > 0 ? 'Ja' : 'Nee',
                        date: new Date().toLocaleDateString() + ' ' + new Date().toLocaleTimeString()
                    });
                    GPM.notify(`Muur van ${townName} opgeslagen (Niveau ${wallLevel})!`, { type: 'success' });
                    this.renderSavedWalls();
                } catch (e) {
                    GPM.notify(`Opslaan muur mislukt: ${e.message}`, { type: 'error' });
                }
            });

            const header = wallWnd.querySelector('.game_header, h4') || wallWnd;
            header.appendChild(btn);
        },

        saveWallInfo: function(entry) {
            if (!entry || !entry.townId) return;
            const saved = GPM.storage.get('reports_saved_walls', {});
            saved[entry.townId] = Object.assign({}, saved[entry.townId] || {}, entry);
            GPM.storage.set('reports_saved_walls', saved);
        },

        renderSavedWalls: function() {
            const container = document.getElementById('gm-reports-walls-list');
            if (!container) return;
            const filter = (document.getElementById('gm-walls-search')?.value || '').toLowerCase().trim();
            const saved = GPM.storage.get('reports_saved_walls', {});
            const list = Object.values(saved).filter(entry => {
                if (!filter) return true;
                const str = `${entry.townName || ''} ${entry.townId || ''} ${entry.player || ''} ${entry.ally || ''}`.toLowerCase();
                return str.includes(filter);
            });

            if (!list.length) {
                container.innerHTML = '<div class="gm-muted">Geen opgeslagen muren gevonden. Bekijk een rapport of stadsmuur om gegevens op te slaan.</div>';
                return;
            }

            container.innerHTML = `
                <table class="gm-table" style="width:100%;font-size:11px;">
                    <thead>
                        <tr>
                            <th>Stad</th>
                            <th>Speler</th>
                            <th>Muur</th>
                            <th>Toren</th>
                            <th>Datum</th>
                            <th>Acties</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${list.map(e => `
                            <tr>
                                <td><strong>${e.townName || `[town]${e.townId}[/town]`}</strong></td>
                                <td>${e.player || '—'}</td>
                                <td style="color:#2ec4b6;font-weight:bold;">${e.wall ?? '—'}</td>
                                <td>${e.tower || '—'}</td>
                                <td style="font-size:10px;color:#aaa;">${e.date || '—'}</td>
                                <td>
                                    <button class="gm-button gm-button-secondary gm-del-wall" data-town="${e.townId}" style="padding:1px 5px;font-size:10px;">✕</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;

            container.querySelectorAll('.gm-del-wall').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = btn.dataset.town;
                    const current = GPM.storage.get('reports_saved_walls', {});
                    delete current[id];
                    GPM.storage.set('reports_saved_walls', current);
                    this.renderSavedWalls();
                });
            });
        },

        exportWallsBB: function() {
            const saved = GPM.storage.get('reports_saved_walls', {});
            const list = Object.values(saved);
            if (!list.length) return this.setStatus('Geen opgeslagen muren om te exporteren.', true);
            const lines = ['[table]', '[*][b]Stad[/b][|][b]Speler[/b][|][b]Muur[/b][|][b]Toren[/b][|][b]Datum[/b][/*]'];
            list.forEach(e => {
                lines.push(`[*][town]${e.townId}[/town][|]${e.player || '—'}[|]${e.wall ?? '—'}[|]${e.tower || '—'}[|]${e.date || '—'}[/*]`);
            });
            lines.push('[/table]');
            const bb = lines.join('\n');
            this.copy(bb);
            this.record(`Murenlijst geëxporteerd (${list.length} steden).`, 'success');
        },

        injectConquerCounter: function() {
            if (!this.settings.conquerCounter) return;
            const moveRoots = document.querySelectorAll('#unit_movements');
            moveRoots.forEach(moveRoot => {
                const parent = moveRoot.closest('.gpwindow_content, .tab_content, .conquest_info') || moveRoot.parentNode;
                if (!parent || parent.querySelector('#gm-conquest-counter')) return;

                const sup = moveRoot.querySelectorAll('.support, .movement.support').length;
                const att = moveRoot.querySelectorAll('.attack_land, .attack_sea, .attack_takeover, .movement.attack').length;

                const counter = document.createElement('div');
                counter.id = 'gm-conquest-counter';
                counter.className = 'gm-conquest-counter';
                counter.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:6px 12px;margin:6px 0;background:#2a1f14;border:1px solid #7d5b28;border-radius:4px;color:#fff;font-weight:bold;font-size:12px;';
                counter.innerHTML = `
                    <span style="color:#2ec4b6;">🛡️ Ondersteuningen: ${sup}</span>
                    <span style="color:#e71d36;">⚔️ Aanvallen: ${att}</span>
                    <span style="color:#ffd166;font-size:11px;">Totaal: ${sup + att}</span>
                `;
                moveRoot.parentNode.insertBefore(counter, moveRoot);
            });
        },

        colorizeMessages: function() {
            if (!this.settings.messageColor) return;
            const msgWnd = document.querySelector('#message_container, #message_folder, .message_view, #forum');
            if (!msgWnd) return;

            const uw = GPM_API.getUW();
            if (!uw.MM || !uw.Game) return;

            try {
                const myAllyId = uw.Game.alliance_id;
                const pactCol = uw.MM.getOnlyCollectionByName && uw.MM.getOnlyCollectionByName('AlliancePact');
                const pacts = (pactCol && pactCol.models) || [];
                const pactMap = new Map();
                pacts.forEach(p => {
                    if (p.getInvitationPending && p.getInvitationPending()) return;
                    const a1 = p.getAlliance1Id ? p.getAlliance1Id() : p.get('alliance_1_id');
                    const a2 = p.getAlliance2Id ? p.getAlliance2Id() : p.get('alliance_2_id');
                    const rel = p.getRelation ? p.getRelation() : p.get('relation');
                    const targetAlly = a1 === myAllyId ? a2 : a1;
                    if (targetAlly) pactMap.set(targetAlly, rel);
                });

                msgWnd.querySelectorAll('a.gp_player_link').forEach(link => {
                    if (link.dataset.gmColored) return;
                    link.dataset.gmColored = 'true';
                    const info = this.decodeLink(link);
                    const playerId = info && info.id;
                    if (!playerId) return;

                    const playersObj = GPM_WorldData && GPM_WorldData.cache && GPM_WorldData.cache.get(`${GPM_API.getWorldId()}:players`);
                    const playerData = playersObj && playersObj.value && playersObj.value.byId ? playersObj.value.byId.get(Number(playerId)) : null;
                    if (!playerData || !playerData.allianceId) return;

                    if (playerData.allianceId === myAllyId) {
                        link.style.color = '#2ec4b6';
                        link.style.fontWeight = 'bold';
                        link.title = (link.title ? link.title + ' — ' : '') + 'Eigen alliantie';
                    } else {
                        const rel = pactMap.get(playerData.allianceId);
                        if (rel === 'war') {
                            link.style.color = '#e71d36';
                            link.style.fontWeight = 'bold';
                            link.title = (link.title ? link.title + ' — ' : '') + 'Vijand (Oorlog)';
                        } else if (rel === 'pact' || rel === 'peace') {
                            link.style.color = '#3a86ff';
                            link.style.fontWeight = 'bold';
                            link.title = (link.title ? link.title + ' — ' : '') + 'Bondgenoot (Pact)';
                        }
                    }
                });
            } catch (e) {}
        },

        openInSimulator: function(data) {
            try {
                const uw = GPM_API.getUW();
                if (!uw.Layout || !uw.Layout.wnd) throw new Error('Layout.wnd niet beschikbaar');

                uw.Layout.wnd.Create(uw.Layout.wnd.TYPE_PLACE, 'Place', { sub_context: 'simulator' });
                this.record('Simulator geopend vanuit rapport...', 'info');

                let attempts = 0;
                const interval = setInterval(() => {
                    attempts++;
                    const simEl = document.querySelector('#place_simulator');
                    if (simEl || attempts > 20) {
                        clearInterval(interval);
                        if (!simEl) return;
                        this.populateSimulator(simEl, data);
                    }
                }, 300);
            } catch (err) {
                this.record(`Simulator openen mislukt: ${err.message}`, 'error');
                this.setStatus(err.message, true);
            }
        },

        populateSimulator: function(simEl, data) {
            const uw = GPM_API.getUW();
            const $ = uw.$ || window.$;
            if (!$) return;

            (data.attackerUnits || []).forEach(unit => {
                const input = $(simEl).find(`input[name="att[units][${unit.key}]"], input[name="att_${unit.key}"]`);
                if (input.length) input.val(unit.count).trigger('change');
            });

            (data.defenderUnits || []).forEach(unit => {
                const input = $(simEl).find(`input[name="def[units][${unit.key}]"], input[name="def_${unit.key}"]`);
                if (input.length) input.val(unit.count).trigger('change');
            });

            let wallVal = null;
            if (data.oldwall) {
                const match = String(data.oldwall).match(/\d+/);
                if (match) wallVal = match[0];
            } else if (data.buildings && data.buildings.length) {
                const wb = data.buildings.find(b => b.key === 'wall');
                if (wb && wb.level) wallVal = wb.level;
            }
            if (wallVal !== null) {
                const wallInput = $(simEl).find('input[name="def_wall"], input[name="def[buildings][wall]"]');
                if (wallInput.length) wallInput.val(wallVal).trigger('change');
            }

            if (data.luck) {
                const luckMatch = String(data.luck).match(/[-+]?\d+/);
                if (luckMatch) $(simEl).find('input[name="luck"]').val(luckMatch[0]).trigger('change');
            }
            if (data.morale) {
                const moraleMatch = String(data.morale).match(/\d+/);
                if (moraleMatch) $(simEl).find('input[name="morale"]').val(moraleMatch[0]).trigger('change');
            }
            if (data.nightbonus) {
                $(simEl).find('input[name="def_night"], input[name="night"]').prop('checked', true).trigger('change');
            }

            this.record('Eenheden en modifiers ingeladen in simulator!', 'success');
            this.setStatus('Eenheden overgezet naar simulator.');
        },

        hookSimulatorLosses: function() {
            if (!this.settings.simLosses) return;
            const simEl = document.querySelector('#place_simulator');
            if (!simEl || simEl.dataset.gmHooked) return;
            simEl.dataset.gmHooked = 'true';

            const simBtn = simEl.querySelector('.simulate_button, input[type="submit"], .btn_simulate');
            if (simBtn) {
                simBtn.addEventListener('click', () => {
                    setTimeout(() => this.calculateSimulatorLosses(simEl), 400);
                });
            }
        },

        calculateSimulatorLosses: function(simEl) {
            try {
                const uw = GPM_API.getUW();
                const gameData = uw.GameData || {};
                const unitsData = gameData.units || {};

                const parseLostFromRow = (selector) => {
                    const lostUnits = [];
                    simEl.querySelectorAll(selector).forEach(node => {
                        const countText = node.textContent.trim();
                        const count = Number(countText.replace(/[^\d]/g, ''));
                        if (count > 0) {
                            const unitKey = node.dataset.unit || [...node.classList].find(c => unitsData[c]) || '';
                            if (unitKey && unitsData[unitKey]) {
                                lostUnits.push({ key: unitKey, lost: count, cost: unitsData[unitKey].resources });
                            }
                        }
                    });
                    return lostUnits;
                };

                const attLost = parseLostFromRow('.place_sim_attacker_losts .place_unit, .place_att_losts .place_unit');
                const defLost = parseLostFromRow('.place_sim_defender_losts .place_unit, .place_def_losts .place_unit');

                const attCost = this.lossCost(attLost);
                const defCost = this.lossCost(defLost);

                let container = simEl.querySelector('#gm-sim-losses-box');
                if (!container) {
                    container = document.createElement('div');
                    container.id = 'gm-sim-losses-box';
                    container.style.cssText = 'margin:10px 5px;padding:8px;background:rgba(0,0,0,0.3);border:1px solid #7d5b28;border-radius:4px;font-size:11px;color:#fff;';
                    simEl.appendChild(container);
                }

                const formatCost = (c) => `🌲 ${c.wood.toLocaleString()} | 🪨 ${c.stone.toLocaleString()} | 🪙 ${c.iron.toLocaleString()} | 👥 Pop: ${c.pop}`;
                container.innerHTML = `
                    <div style="font-weight:bold;margin-bottom:4px;color:#ffd166;">📊 Totale grondstofverliezen simulatie:</div>
                    <div style="color:#e71d36;margin-bottom:3px;"><strong>Aanvaller:</strong> ${formatCost(attCost)} (Totaal: ${(attCost.wood + attCost.stone + attCost.iron).toLocaleString()})</div>
                    <div style="color:#2ec4b6;"><strong>Verdediger:</strong> ${formatCost(defCost)} (Totaal: ${(defCost.wood + defCost.stone + defCost.iron).toLocaleString()})</div>
                `;
            } catch (e) {}
        },

        populateRadarOrigin: function() {
            const select = document.getElementById('gm-radar-origin');
            if (!select) return;
            const uw = GPM_API.getUW();
            if (!uw.ITowns || !uw.ITowns.getTowns) return;
            const towns = Object.values(uw.ITowns.getTowns());
            const curTownId = uw.Game && uw.Game.townId;
            select.innerHTML = towns.map(t => {
                const id = t.getId ? t.getId() : t.id;
                const name = t.getName ? t.getName() : (t.name || `Stad ${id}`);
                return `<option value="${id}" ${id === curTownId ? 'selected' : ''}>${name} (${id})</option>`;
            }).join('');
        },

        runRadar: async function() {
            const originSelect = document.getElementById('gm-radar-origin');
            const originId = originSelect ? Number(originSelect.value) : (GPM_API.getUW().Game && GPM_API.getUW().Game.townId);
            const maxHours = Number(document.getElementById('gm-radar-hours')?.value) || 12;
            const minPoints = Number(document.getElementById('gm-radar-points')?.value) || 3000;
            const oceanFilterStr = (document.getElementById('gm-radar-oceans')?.value || '').trim();
            const oceanFilter = oceanFilterStr ? oceanFilterStr.split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n)) : null;

            const resultsContainer = document.getElementById('gm-radar-results');
            if (!resultsContainer) return;
            resultsContainer.innerHTML = '<div class="gm-muted">Steden analyseren via werelddata...</div>';

            try {
                const originCoord = this.getTownCoordinates(originId);
                if (!originCoord) throw new Error('Kan coördinaten van vertrekstad niet bepalen. Selecteer een geldige stad.');

                const [townsData, playersData] = await Promise.all([
                    GPM_WorldData.getTowns(),
                    GPM_WorldData.getPlayers().catch(() => ({ byId: new Map() }))
                ]);

                const myPlayerId = GPM_API.getPlayerId();
                const worldSpeed = (GPM_API.getUW().GameData && GPM_API.getUW().GameData.speed) || 1;
                const unitSpeed = (GPM_API.getUW().Game && GPM_API.getUW().Game.constants && GPM_API.getUW().Game.constants.unit_movement_boost) || 1;
                const speedFactor = 3 * unitSpeed;

                const matches = [];
                townsData.list.forEach(town => {
                    if (town.playerId === myPlayerId) return;
                    if (town.points < minPoints) return;
                    const ocean = Math.floor(town.x / 100) + Math.floor(town.y / 100) * 10;
                    if (oceanFilter && !oceanFilter.includes(ocean)) return;

                    const dist = Math.hypot(town.x - originCoord.x, town.y - originCoord.y);
                    const durationSec = Math.round((dist / speedFactor) * 3600);
                    const durationHours = durationSec / 3600;
                    if (durationHours > maxHours) return;

                    const player = playersData.byId ? playersData.byId.get(town.playerId) : null;
                    matches.push({
                        town,
                        player: player ? player.name : (town.playerId ? `Speler ${town.playerId}` : 'Spookstad'),
                        ally: player && player.allianceId ? player.allianceId : '',
                        points: town.points,
                        ocean,
                        dist: Math.round(dist * 10) / 10,
                        durationSec,
                        durationStr: this.formatDuration(durationSec)
                    });
                });

                matches.sort((a, b) => a.durationSec - b.durationSec);
                this.lastRadarMatches = matches;
                this.renderRadarResults(matches, originId);
            } catch (err) {
                resultsContainer.innerHTML = `<div style="color:#d66;">Radar fout: ${err.message}</div>`;
            }
        },

        renderRadarResults: function(matches, originId) {
            const container = document.getElementById('gm-radar-results');
            if (!container) return;
            if (!matches.length) {
                container.innerHTML = '<div class="gm-muted">Geen steden gevonden die voldoen aan de criteria.</div>';
                return;
            }

            container.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <strong>${matches.length} doelen gevonden:</strong>
                    <button class="gm-button gm-button-secondary" id="gm-radar-export-bb" style="padding:2px 8px;font-size:11px;">📋 Kopieer BB-tabel</button>
                </div>
                <table class="gm-table" style="width:100%;font-size:11px;">
                    <thead>
                        <tr>
                            <th>Stad</th>
                            <th>Eigenaar</th>
                            <th>Punten</th>
                            <th>OC</th>
                            <th>CS-Tijd</th>
                            <th>Afstand</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${matches.slice(0, 100).map(m => `
                            <tr>
                                <td><strong>${m.town.name || `[town]${m.town.id}[/town]`}</strong></td>
                                <td>${m.player}</td>
                                <td>${m.points.toLocaleString()}</td>
                                <td>OC ${m.ocean}</td>
                                <td style="color:#ffd166;font-weight:bold;">${m.durationStr}</td>
                                <td style="color:#aaa;">${m.dist}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;

            container.querySelector('#gm-radar-export-bb')?.addEventListener('click', () => this.exportRadarBB());
        },

        exportRadarBB: function() {
            if (!this.lastRadarMatches || !this.lastRadarMatches.length) return;
            const lines = ['[table]', '[*][b]Stad[/b][|][b]Eigenaar[/b][|][b]Punten[/b][|][b]OC[/b][|][b]CS-Looptijd[/b][/*]'];
            this.lastRadarMatches.slice(0, 50).forEach(m => {
                lines.push(`[*][town]${m.town.id}[/town][|][player]${m.player}[/player][|]${m.points}[|]OC ${m.ocean}[|]${m.durationStr}[/*]`);
            });
            lines.push('[/table]');
            this.copy(lines.join('\n'));
            this.record(`Radar-resultaten gekopieerd (${Math.min(50, this.lastRadarMatches.length)} steden).`, 'success');
        },

        renderTSL: function() {
            const container = document.getElementById('gm-tsl-list');
            if (!container) return;
            const sortMode = document.getElementById('gm-tsl-sort')?.value || 'name';
            const uw = GPM_API.getUW();
            if (!uw.ITowns || !uw.ITowns.getTowns) {
                container.innerHTML = '<div class="gm-muted">ITowns niet beschikbaar</div>';
                return;
            }
            const towns = Object.values(uw.ITowns.getTowns()).map(t => {
                const id = t.getId ? t.getId() : t.id;
                const name = t.getName ? t.getName() : (t.name || `Stad ${id}`);
                const points = t.getPoints ? t.getPoints() : 0;
                const coord = t.getCoordinates ? t.getCoordinates() : { x: 0, y: 0 };
                const ocean = Math.floor(coord.x / 100) + Math.floor(coord.y / 100) * 10;
                const islandId = t.getIslandCoordinateX ? `${t.getIslandCoordinateX()}_${t.getIslandCoordinateY()}` : '—';
                return { id, name, points, ocean, islandId, x: coord.x, y: coord.y };
            });

            if (sortMode === 'name') towns.sort((a, b) => a.name.localeCompare(b.name));
            else if (sortMode === 'points') towns.sort((a, b) => b.points - a.points);
            else if (sortMode === 'ocean') towns.sort((a, b) => a.ocean - b.ocean || a.name.localeCompare(b.name));
            else if (sortMode === 'island') towns.sort((a, b) => String(a.islandId).localeCompare(String(b.islandId)) || a.name.localeCompare(b.name));

            this.lastTslTowns = towns;
            container.innerHTML = `
                <table class="gm-table" style="width:100%;font-size:11px;">
                    <thead>
                        <tr>
                            <th>Stad</th>
                            <th>Punten</th>
                            <th>Oceaan</th>
                            <th>Coördinaten</th>
                            <th>Actie</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${towns.map(t => `
                            <tr>
                                <td><strong>${t.name}</strong></td>
                                <td>${t.points.toLocaleString()}</td>
                                <td>OC ${t.ocean}</td>
                                <td style="color:#aaa;">${t.x}/${t.y}</td>
                                <td>
                                    <button class="gm-button gm-button-secondary gm-switch-town" data-town="${t.id}" style="padding:1px 6px;font-size:10px;">Selecteer</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;

            container.querySelectorAll('.gm-switch-town').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = Number(btn.dataset.town);
                    if (uw.ITowns && uw.ITowns.setCurrentTown) {
                        uw.ITowns.setCurrentTown(id);
                        GPM.notify(`Actieve stad gewisseld naar ID ${id}`, { type: 'success' });
                    }
                });
            });
        },

        exportTslBB: function() {
            if (!this.lastTslTowns || !this.lastTslTowns.length) return;
            const lines = ['[table]', '[*][b]Stad[/b][|][b]Punten[/b][|][b]Oceaan[/b][|][b]Coördinaten[/b][/*]'];
            this.lastTslTowns.forEach(t => {
                lines.push(`[*][town]${t.id}[/town][|]${t.points}[|]OC ${t.ocean}[|]${t.x}/${t.y}[/*]`);
            });
            lines.push('[/table]');
            this.copy(lines.join('\n'));
            this.record(`Stedenlijst geëxporteerd (${this.lastTslTowns.length} steden).`, 'success');
        },

        applyStyles: function() {
            if (document.getElementById('gm-reports-styles')) return;
            const style = document.createElement('style');
            style.id = 'gm-reports-styles';
            style.textContent = `
                .gm-reports-btn{margin:2px 6px!important;padding:4px 10px!important;cursor:pointer}
                .gm-reports-overlay{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center}
                .gm-reports-dialog{width:min(720px,94vw);max-height:90vh;overflow:auto;background:#e8d5a5;border:3px solid #6b4c23;border-radius:8px;box-shadow:0 8px 30px #000;color:#322719;font:13px Arial,sans-serif}
                .gm-reports-dialog-head{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:linear-gradient(#f4e3b9,#c8a86c);border-bottom:1px solid #816331;font-weight:bold;font-size:15px}
                .gm-reports-dialog-body{padding:10px 12px}
                .gm-reports-dialog-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px 10px;margin-bottom:8px}
                .gm-reports-dialog textarea{display:block;box-sizing:border-box;width:100%;height:280px;resize:vertical;font:12px/1.45 Consolas,monospace}
                .gm-reports-dialog-actions{display:flex;align-items:center;gap:8px;margin-top:8px}
                .gm-reports-dialog-status{margin-left:auto;color:#315b31}
                @media(max-width:560px){.gm-reports-dialog-options{grid-template-columns:repeat(2,minmax(0,1fr))}}
                #place_simulator { overflow: hidden !important; }
                #place_simulator .place_sim_wrap_mods { margin-bottom: 0px !important; }
            `;
            document.head.appendChild(style);
        },

        convertOpenReport: function(root) {
            try {
                const scope = root || this.findReportRoot();
                if (!scope) throw new Error('Geen geopend rapport gevonden.');
                const data = this.parseReport(scope, GPM_API.getUW().GameData || {});
                const text = this.buildBB(data, this.settings);
                this.lastText = text;
                const preview = document.getElementById('gm-reports-preview');
                if (preview) preview.value = text;
                this.record(`Rapport "${data.title || data.type}" (${data.type}) geconverteerd (${text.length} tekens).`, 'success');
                this.setStatus('Geconverteerd — BB-tabel staat klaar in de dialoog.');
                this.openDialog(data);
                return text;
            } catch (error) {
                this.record(`Converteren mislukt: ${error.message}`, 'error');
                this.setStatus(error.message, true);
                return '';
            }
        },

        openDialog: function(data) {
            this.closeDialog();
            this.applyStyles();
            const overlay = document.createElement('div');
            overlay.className = 'gm-reports-overlay';
            overlay.setAttribute('role', 'presentation');
            overlay.addEventListener('click', event => { if (event.target === overlay) this.closeDialog(); });
            const dialog = document.createElement('section');
            dialog.className = 'gm-reports-dialog';
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-label', 'Rapport naar BB-code');
            const head = document.createElement('div');
            head.className = 'gm-reports-dialog-head';
            const title = document.createElement('span');
            title.textContent = `Rapport naar BB-code — ${data.title || data.type}`;
            const close = document.createElement('button');
            close.type = 'button';
            close.textContent = '✕';
            close.title = 'Sluiten';
            close.addEventListener('click', () => this.closeDialog());
            head.append(title, close);
            const body = document.createElement('div');
            body.className = 'gm-reports-dialog-body';
            const optionGrid = document.createElement('div');
            optionGrid.className = 'gm-reports-dialog-options';
            Object.entries(this.optionLabels).forEach(([key, label]) => {
                const option = document.createElement('label');
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = !!this.settings[key];
                input.dataset.reportOption = key;
                option.append(input, document.createTextNode(` ${label}`));
                optionGrid.appendChild(option);
            });
            const label = document.createElement('strong');
            label.textContent = 'BB-code / voorbeeld';
            const preview = document.createElement('textarea');
            preview.setAttribute('aria-label', 'BB-code voorbeeld');
            preview.spellcheck = false;
            const actions = document.createElement('div');
            actions.className = 'gm-reports-dialog-actions';
            const copy = document.createElement('button');
            copy.type = 'button';
            copy.className = 'button';
            copy.textContent = 'Kopiëren';
            const closeButton = document.createElement('button');
            closeButton.type = 'button';
            closeButton.className = 'button';
            closeButton.textContent = 'Sluiten';
            const status = document.createElement('span');
            status.className = 'gm-reports-dialog-status';
            actions.append(copy, closeButton, status);
            const regenerate = () => {
                this.lastText = this.buildBB(data, this.settings);
                preview.value = this.lastText;
                const tabPreview = document.getElementById('gm-reports-preview');
                if (tabPreview) tabPreview.value = this.lastText;
            };
            optionGrid.addEventListener('change', event => {
                const key = event.target.dataset && event.target.dataset.reportOption;
                if (!key) return;
                this.settings[key] = event.target.checked;
                GPM.storage.set('reports_options', this.settings);
                const tab = document.getElementById('gm-tab-mgr-reports');
                const mirror = tab && tab.querySelector(`[data-reports-option="${key}"]`);
                if (mirror) mirror.checked = event.target.checked;
                regenerate();
            });
            copy.addEventListener('click', async () => {
                await this.copy(preview.value);
                status.textContent = 'Gekopieerd';
            });
            closeButton.addEventListener('click', () => this.closeDialog());
            dialog.addEventListener('keydown', event => { if (event.key === 'Escape') this.closeDialog(); });
            body.append(optionGrid, label, preview, actions);
            dialog.append(head, body);
            overlay.appendChild(dialog);
            document.body.appendChild(overlay);
            this.dialog = overlay;
            regenerate();
            preview.focus();
            preview.select();
        },

        closeDialog: function() {
            if (this.dialog) this.dialog.remove();
            this.dialog = null;
        },

        copy: async function(text) {
            if (!text) return this.setStatus('Niets om te kopiëren.', true);
            try {
                if (typeof GM_setClipboard === 'function') GM_setClipboard(text, 'text');
                else if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
                else throw new Error('Klembord-API niet beschikbaar.');
                this.record('BB-code naar klembord gekopieerd.', 'success');
                this.setStatus('Gekopieerd naar klembord.');
            } catch (error) {
                this.record(`Kopiëren mislukt: ${error.message}`, 'error');
                this.setStatus(error.message, true);
            }
        },

        decodeLink: function(node) {
            if (!node) return null;
            const href = node.getAttribute('href') || '';
            const part = href.split('#').pop();
            try { return JSON.parse(atob(part)); } catch (error) { return null; }
        },

        getLinkId: function(node) {
            const payload = this.decodeLink(node);
            return payload && Number(payload.id) || null;
        },

        getTownCoordinates: function(townId) {
            if (!townId) return null;
            try {
                const uw = GPM_API.getUW();
                if (uw.ITowns && uw.ITowns.getTown) {
                    const itown = uw.ITowns.getTown(townId);
                    if (itown && itown.getCoordinates) {
                        const c = itown.getCoordinates();
                        if (c && Number.isFinite(c.x) && Number.isFinite(c.y)) return { x: Number(c.x), y: Number(c.y) };
                    }
                }
            } catch (e) {}
            const townsObj = GPM_WorldData && GPM_WorldData.cache && GPM_WorldData.cache.get(`${GPM_API.getWorldId()}:towns`);
            if (townsObj && townsObj.value && townsObj.value.byId) {
                const t = townsObj.value.byId.get(Number(townId));
                if (t) return { x: t.x, y: t.y };
            }
            return null;
        },

        formatDuration: function(seconds) {
            if (!Number.isFinite(seconds) || seconds < 0) return '00:00:00';
            const h = Math.floor(seconds / 3600);
            const m = Math.floor((seconds % 3600) / 60);
            const s = Math.floor(seconds % 60);
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        },

        parseSide: function(box) {
            const side = { town: '', townName: '', player: '', ally: '' };
            if (!box) return side;
            const townLink = box.querySelector('.gp_town_link');
            const info = this.decodeLink(townLink);
            const townName = townLink ? townLink.textContent.trim() : '';
            side.town = info && info.id ? `[town]${info.id}[/town]` : townName;
            side.townName = townName;
            const playerNode = box.querySelector('li.town_owner a, .gp_player_link');
            const playerText = playerNode ? playerNode.textContent.trim() : ((box.querySelector('li.town_owner') || {}).textContent || '').trim();
            side.player = playerText ? `[player]${playerText}[/player]` : '';
            const allyNode = box.querySelector('li.town_owner_ally a');
            const allyMatch = allyNode && /'([^']*)'/.exec(allyNode.getAttribute('onclick') || '');
            side.ally = allyMatch ? `[ally]${allyMatch[1]}[/ally]` : (allyNode ? allyNode.textContent.trim() : '');
            return side;
        },

        unitKey: function(node, gameData) {
            const style = node.getAttribute('style') || '';
            const styleMatch = /\/([a-z_]+)_\d+x\d+\.png/.exec(style);
            if (styleMatch) return styleMatch[1];
            const units = Object.assign({}, gameData.heroes || {}, gameData.units || {});
            const keys = Object.keys(units);
            const classes = [...node.classList];
            return classes.find(name => keys.includes(name)) || classes.find(name => !/^(report_unit|unit_icon\d*x\d*|unit|bold)$/.test(name)) || 'unknown';
        },

        // Echte game-afbeeldings-URL van een report_unit (background-image in style)
        unitIconUrl: function(unit, container) {
            const nodes = [unit, container].filter(Boolean);
            for (const node of nodes) {
                const style = node.getAttribute && node.getAttribute('style');
                if (!style) continue;
                const m = /url\(["']?([^"')]+)["']?\)/.exec(style);
                if (m && m[1] && m[1].indexOf('unit_icons') === -1) return m[1];
            }
            return '';
        },

        parseUnits: function(root, selector, gameData) {
            const result = [];
            root.querySelectorAll(selector).forEach(container => {
                const unit = container.matches('.report_unit') ? container : container.querySelector('.report_unit');
                if (!unit) return;
                const key = this.unitKey(unit, gameData);
                // Aantal: eerste child van .report_unit (zoals MH UnitsL: children[0].children[0])
                let countText = '';
                const firstChild = unit.children && unit.children[0];
                if (firstChild) countText = firstChild.textContent.trim();
                if (!countText) {
                    const vn = unit.querySelector('.value, span.value');
                    countText = vn ? vn.textContent.trim() : unit.textContent.trim();
                }
                // Verliezen: .report_losts of tweede child van de container (MH: children[1])
                let lostNode = container.querySelector('.report_losts');
                if (!lostNode && container.children && container.children.length > 1) {
                    const second = container.children[1];
                    if (second && (second.textContent || '').trim().length <= 12) lostNode = second;
                }
                const lostText = lostNode ? lostNode.textContent.trim() : '';
                const parseCount = value => {
                    const digits = String(value || '').replace(/[^\d]/g, '');
                    const count = Number(digits);
                    return Number.isSafeInteger(count) ? count : null;
                };
                const count = parseCount(countText);
                const lost = parseCount(lostText);
                const unitData = (gameData.units || {})[key] || (gameData.heroes || {})[key] || {};
                const imgUrl = this.unitIconUrl(unit, container);
                result.push({
                    key, name: unit.getAttribute('title') || unit.getAttribute('data-unit-name') || unitData.name || key,
                    count: count === null ? countText || '?' : count,
                    lost: lost === null ? 0 : lost,
                    img: imgUrl,
                    cost: unitData.resources ? {
                        wood: Number(unitData.resources.wood) || 0,
                        stone: Number(unitData.resources.stone) || 0,
                        iron: Number(unitData.resources.iron) || 0,
                        favor: Number(unitData.favor) || 0,
                        pop: Number(unitData.population) || 0
                    } : null
                });
            });
            return result;
        },

        detectType: function(root) {
            const arrow = root.querySelector('#report_arrow img');
            const src = arrow ? (arrow.getAttribute('src') || '') : '';
            const match = /\/([a-z_]+)\.png(?:[?#].*)?$/i.exec(src);
            let type = match ? match[1].toLowerCase() : 'unknown';
            if (type === 'attack' && root.querySelector('.support_report_summary')) type = 'attackSupport';
            if (type === 'conquest') type = 'conquer';
            if (type === 'conquerold' || type === 'conqueroldtroops') type = 'conquer';
            if (root.querySelector('#spy_buildings')) type = 'espionage';
            return type;
        },

        parseReport: function(root, gameData) {
            const text = selector => { const node = root.querySelector(selector); return node ? node.textContent.replace(/\s+/g, ' ').trim() : ''; };
            const type = this.detectType(root);
            const defTownLink = root.querySelector('#report_receiving_town .gp_town_link');
            const attTownLink = root.querySelector('#report_sending_town .gp_town_link');
            const defenderTownId = this.getLinkId(defTownLink);
            const attackerTownId = this.getLinkId(attTownLink);

            const data = {
                type, title: text('#report_report_header').replace(/📋\s*BB/, '').trim(), time: text('#report_date'),
                morale: text('span.fight_bonus.morale'), luck: text('span.fight_bonus.luck'), nightbonus: text('span.fight_bonus.nightbonus'),
                oldwall: text('span.fight_bonus.oldwall'),
                attacker: this.parseSide(root.querySelector('#report_sending_town')),
                defender: this.parseSide(root.querySelector('#report_receiving_town')),
                attackerTownId, defenderTownId,
                attackerUnits: [], defenderUnits: [], buildings: [], resources: [], loot: '',
                silver: '', info: '', god: '', powers: [], conquer: '',
                load: '', bpTxt: '', bpCount: '', resTxt: '', attacktxt: '',
                attPow: '', defPow: '', mhOldwall: '', mhOldbuld: '', mhNight: ''
            };
            this.parseReportUnits(root, type, gameData, data);
            root.querySelectorAll('.report_side_attacker .report_power, .report_side_attacker .report_alliance_power, .report_side_defender .report_power, .report_side_defender .report_alliance_power').forEach(node => {
                const power = node.getAttribute('title') || node.getAttribute('aria-label') || node.textContent.trim() || [...node.classList].filter(name => !/^(report_power|report_alliance_power)$/.test(name)).join(' ');
                if (power && !data.powers.includes(power)) data.powers.push(power);
            });
            this.parseReportMHFields(root, data);
            this.parseReportResources(root, data);
            if (type === 'conquer' || type === 'illusion' || type === 'found') this.parseConquerText(root, data);
            if (data.defenderTownId) this.saveWallFromReport(data);

            return data;
        },

        // Type-specifieke eenheid-parsing (aanval/support/spionage)
        parseReportUnits: function(root, type, gameData, data) {
            if (['attack', 'breach', 'take_over', 'raise'].includes(type)) {
                data.attackerUnits = this.parseUnits(root, 'div.report_side_attacker_unit', gameData);
                data.defenderUnits = this.parseUnits(root, 'div.report_side_defender_unit', gameData);
                if (!data.attackerUnits.length) data.attackerUnits = this.parseUnits(root, '#left_side div.report_side_attacker_unit', gameData);
                if (!data.defenderUnits.length) data.defenderUnits = this.parseUnits(root, '#right_side div.report_side_attacker_unit', gameData);
            } else if (type === 'attackSupport') {
                data.defenderUnits = this.parseUnits(root, 'div.support_report_summary div.report_units.report_side_defender div.report_side_defender_unit', gameData);
            } else if (type === 'support') {
                data.attackerUnits = this.parseUnits(root, '#left_side div.report_side_attacker_unit', gameData);
                data.defenderUnits = this.parseUnits(root, '#right_side div.report_side_attacker_unit', gameData);
                if (!data.defenderUnits.length) data.defenderUnits = this.parseUnits(root, '#report_game_body div.report_units.report_side_defender div.report_side_defender_unit', gameData);
            } else if (['conquer', 'illusion', 'found'].includes(type)) {
                data.attackerUnits = this.parseUnits(root, 'div.report_side_attacker_unit', gameData);
                data.defenderUnits = this.parseUnits(root, 'div.report_side_defender_unit', gameData);
            } else if (type === 'espionage') {
                this.parseEspionageDetails(root, gameData, data);
            }
        },

        // Spionagerapport: eenheden + gebouwen + zilver + info + god
        parseEspionageDetails: function(root, gameData, data) {
            data.defenderUnits = this.parseUnits(root, '#left_side > div.spy_success_left_align > div.report_unit, #left_side > div.report_unit', gameData);
            const buildingsRoot = root.querySelector('#spy_buildings');
            if (buildingsRoot) {
                const buildingSelector = '#spy_buildings > div.spy_success_left_align > div.report_unit, #spy_buildings > div.report_unit';
                root.querySelectorAll(buildingSelector).forEach(node => {
                    const key = this.unitKey(node, gameData);
                    const level = node.querySelector('span');
                    const building = gameData.buildings && gameData.buildings[key] || {};
                    data.buildings.push({ key, name: node.getAttribute('title') || building.name || key, level: level ? level.textContent.trim() : '', img: this.unitIconUrl(node.querySelector('.report_unit') || node, node) });
                });
            }
            const ironNode = root.querySelector('#payed_iron span') ||
                root.querySelector('#right_side > .spy_success_left_align') ||
                root.querySelector('#right_side > p');
            data.silver = ironNode ? ironNode.textContent.replace(/\s+/g, ' ').trim() : '';
            const infoNode = root.querySelector('#right_side > h4, #right_side > p, #report_game_body > div > p');
            data.info = infoNode ? infoNode.textContent.replace(/\s+/g, ' ').trim() : '';
            const godNode = root.querySelector('#right_side .god_display .god_micro');
            data.god = godNode ? (godNode.getAttribute('title') || [...godNode.classList].filter(name => name !== 'god_micro').join(' ')) : '';
            data.godKey = godNode ? ([...godNode.classList].find(name => name !== 'god_micro') || '') : '';
            // Titels voor de grcrt-spionage-indeling
            const etext = sel => { const n = root.querySelector(sel); return n ? n.textContent.replace(/\s+/g, ' ').trim() : ''; };
            data.defTitle = etext('#left_side>h4') || etext('#left_side>p');
            data.buildTitle = etext('#spy_buildings>h4');
            const ironH = root.querySelector('#right_side>h4');
            data.ironTitle = ironH ? ironH.textContent.replace(/\s+/g, ' ').trim() : '';
            const ironSpan = root.querySelector('#payed_iron span');
            data.ironCount = ironSpan ? ironSpan.textContent.trim() : '';
            const h4s = [...root.querySelectorAll('#right_side>h4')];
            data.godTitle = h4s.length > 2 ? h4s[2].textContent.replace(/\s+/g, ' ').trim() + (data.god ? ' (' + data.god + ')' : '') : '';
        },

        // Extra velden voor de BB-opbouw van de rapportconverter (mhgr.pl-opmaak)
        parseReportMHFields: function(root, data) {
            const text = selector => { const node = root.querySelector(selector); return node ? node.textContent.replace(/\s+/g, ' ').trim() : ''; };
            data.load = text('#load');
            data.resTxt = text('#resources h4') || text('#resources p');
            const bpNode = root.querySelector('#kill_points > .battle_points');
            if (bpNode) {
                const bpSpan = bpNode.querySelector('span');
                data.bpTxt = bpSpan ? bpSpan.textContent.replace(/\s+/g, ' ').trim() : '';
                const bpHtml = bpNode.innerHTML || '';
                data.bpCount = bpHtml.substring(bpHtml.lastIndexOf('>') + 1).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
            }
            data.attacktxt = '';
            root.querySelectorAll('div#resources > span.bold').forEach(node => {
                if (node.id) return;
                const clone = node.cloneNode(true);
                clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
                const lines = (clone.textContent || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
                if (lines.length) data.attacktxt += lines.join('\n') + '\n';
            });

            const fb = root.querySelector('.report_side_defender .fight_bonus.oldwall') || root.querySelector('.fight_bonus.oldwall');
            const pick = selector => {
                const el = fb && fb.querySelector(selector);
                const parent = el && el.parentElement;
                return parent ? parent.textContent.replace(/\s+/g, ' ').trim() : '';
            };
            data.mhOldwall = pick('.catapult');
            data.mhOldbuld = pick('.stone_hail');
            data.mhNight = pick('.night');
            data.grcrtOldwall = [];
            root.querySelectorAll('span.fight_bonus.oldwall').forEach(node => {
                const t = node.textContent.replace(/\s+/g, ' ').trim();
                if (t) data.grcrtOldwall.push(t);
            });

            const attackNode = root.querySelector('#left_side .power_holder>div') ? '#left_side .power_holder>div' : 'div.report_side_attacker .power_holder>div';
            const defNode = root.querySelector('#right_side .power_holder>div') ? '#right_side .power_holder>div' : 'div.report_side_defender .power_holder>div';
            const collect = selector => {
                let out = '';
                root.querySelectorAll(selector).forEach(node => { out += this.mhPowerIcon(node); });
                return out;
            };
            data.attPow = collect(attackNode);
            data.defPow = collect(defNode);
        },

        // Power-icoon (port van GRCRT getPowerIcon: ui/pm/<id>_l<lvl>.png)
        mhPowerIcon: function(node) {
            const CDN = 'https://cdn.grcrt.net/';
            let id = node.getAttribute && node.getAttribute('data-power-id');
            if (!id) {
                const powers = ((GPM_API.getUW().GameData || {}).powers) || {};
                id = [...node.classList].find(name => Object.prototype.hasOwnProperty.call(powers, name));
            }
            if (!id) return '';
            let lvl = '';
            const cfg = node.getAttribute && node.getAttribute('data-power-configuration');
            if (cfg && cfg.length) {
                try { const l = JSON.parse(cfg).level; if (l) lvl = '_l' + l; } catch (e) {}
            }
            if (!lvl) {
                const m = [...node.classList].map(n => /^lvl(\d+)$/.exec(n)).find(Boolean);
                if (m) lvl = '_l' + m[1];
            }
            return '[img]' + CDN + 'ui/pm/' + id + lvl + '.png[/img]';
        },

        // Resources (buit + espionage-cijfers) en roofgut
        parseReportResources: function(root, data) {
            const resourceNames = {
                wood_img: 'Hout', wood: 'Hout', stone_img: 'Steen', stone: 'Steen',
                iron_img: 'Zilver', iron: 'Zilver', favor_img: 'Gunst'
            };
            const resCodes = { wood_img: 'S1', stone_img: 'S2', iron_img: 'S3', favor_img: 'S4' };
            const addResource = (icon, parent) => {
                const iconKey = icon.className && Object.prototype.hasOwnProperty.call(resourceNames, icon.className)
                    ? icon.className
                    : [...icon.classList].find(name => Object.prototype.hasOwnProperty.call(resourceNames, name));
                const label = resourceNames[iconKey];
                if (!label) return;
                const value = (parent.textContent || '').replace(/\s+/g, ' ').trim().replace(/^[^\d]*/, '');
                if (value) data.resources.push({ label, value, code: resCodes[iconKey] || '' });
            };
            root.querySelectorAll('#resources li.res_background').forEach(item => {
                const icon = item.querySelector('.wood_img, .stone_img, .iron_img, .favor_img');
                if (icon) addResource(icon, item);
            });
            if (!data.resources.length) {
                root.querySelectorAll('#right_side li div.res_background32').forEach(item => {
                    const icon = item.firstElementChild;
                    if (icon) addResource(icon, item);
                });
            }
            const resourceBox = root.querySelector('#resources');
            if (resourceBox) {
                const spans = [...resourceBox.querySelectorAll(':scope > span')];
                const hasHeader = !!resourceBox.querySelector(':scope > h4');
                const lootNode = spans.length ? spans[hasHeader && spans.length > 1 ? 1 : spans.length - 1] : null;
                data.loot = lootNode ? lootNode.textContent.replace(/\s+/g, ' ').trim() : '';
            }
        },

        // Veroverings-/kolonie-tekst met town/player-tags genormaliseerd
        parseConquerText: function(root, data) {
            const paragraph = root.querySelector('#report_game_body p');
            if (paragraph) {
                const copy = paragraph.cloneNode(true);
                copy.querySelectorAll('a.gp_town_link').forEach(link => {
                    const id = this.getLinkId(link);
                    link.replaceWith(document.createTextNode(id ? `[town]${id}[/town]` : link.textContent));
                });
                copy.querySelectorAll('a.gp_player_link').forEach(link => link.replaceWith(document.createTextNode(`[player]${link.textContent.trim()}[/player]`)));
                data.conquer = copy.textContent.replace(/\s+/g, ' ').trim();
            }
            const colonizers = root.querySelector('#conqueror_units_in_town > span');
            if (colonizers && colonizers.textContent.trim()) data.conquer = `${data.conquer} ${colonizers.textContent.trim()}`.trim();
        },

        // Muur-informatie opslaan voor wall-lists
        saveWallFromReport: function(data) {
            const wallLvl = data.oldwall || (data.buildings.find(b => b.key === 'wall') || {}).level;
            const towerPresent = data.buildings.some(b => b.key === 'tower');
            if (!wallLvl) return;
            this.saveWallInfo({
                townId: data.defenderTownId,
                townName: data.defender.town,
                player: data.defender.player,
                ally: data.defender.ally,
                wall: wallLvl,
                tower: towerPresent ? 'Ja' : (data.buildings.length ? 'Nee' : '—'),
                date: new Date().toLocaleDateString() + ' ' + new Date().toLocaleTimeString()
            });
        },

        getRevoltInfo: function(data) {
            const info = {
                townId: data.defenderTownId,
                town: data.defender.town || 'Onbekend',
                player: data.defender.player || '',
                wall: data.oldwall || '',
                tower: '—',
                god: data.god || '',
                phalanx: '—',
                ram: '—',
                csTime: '',
                online: 'Ja'
            };

            try {
                const uw = GPM_API.getUW();
                let itown = null;
                if (info.townId && uw.ITowns && uw.ITowns.getTown) itown = uw.ITowns.getTown(info.townId);
                if (!itown && uw.ITowns && uw.ITowns.getCurrentTown) {
                    const cur = uw.ITowns.getCurrentTown();
                    if (cur && (cur.getId ? cur.getId() : cur.id) === info.townId) itown = cur;
                }

                if (itown) {
                    if (itown.buildings) {
                        const b = itown.buildings();
                        if (!info.wall) info.wall = b.getBuildingLevel('wall');
                        info.tower = b.getBuildingLevel('tower') > 0 ? 'Ja' : 'Nee';
                    }
                    if (!info.god && itown.getGod) info.god = itown.getGod() || '';
                    if (itown.researches) {
                        const r = itown.researches();
                        info.phalanx = r.hasResearch('phalanx') ? 'Ja' : 'Nee';
                        info.ram = (r.hasResearch('meteorology') || r.hasResearch('ram')) ? 'Ja' : 'Nee';
                    }
                } else {
                    if (data.buildings && data.buildings.length) {
                        const wb = data.buildings.find(b => b.key === 'wall');
                        if (wb && wb.level && !info.wall) info.wall = wb.level;
                        const tb = data.buildings.find(b => b.key === 'tower');
                        if (tb) info.tower = tb.level && tb.level !== '0' ? 'Ja' : 'Nee';
                    }
                    const savedWalls = GPM.storage.get('reports_saved_walls', {});
                    if (info.townId && savedWalls[info.townId]) {
                        const sw = savedWalls[info.townId];
                        if (!info.wall && sw.wall) info.wall = `${sw.wall} (${sw.date})`;
                        if (info.tower === '—' && sw.tower) info.tower = sw.tower;
                    }
                }

                const attCoord = this.getTownCoordinates(data.attackerTownId);
                const defCoord = this.getTownCoordinates(data.defenderTownId);
                if (attCoord && defCoord) {
                    const dist = Math.hypot(attCoord.x - defCoord.x, attCoord.y - defCoord.y);
                    const unitSpeed = (uw.Game && uw.Game.constants && uw.Game.constants.unit_movement_boost) || 1;
                    const seconds = Math.round((dist / (3 * unitSpeed)) * 3600);
                    info.csTime = this.formatDuration(seconds);
                }
            } catch (e) {}

            return info;
        },

        formatUnits: function(units, withLosses) {
            return units.map(unit => {
                const lost = withLosses && unit.lost ? ` [color=#b50307](-${unit.lost})[/color]` : '';
                const icon = unit.key && unit.key !== 'unknown'
                    ? `[img]https://www.grcrt.net/static/${encodeURIComponent(unit.key)}.png[/img] `
                    : '';
                return `${icon}${unit.name}: ${unit.count}${lost}`;
            }).join(', ');
        },

        lossCost: function(units) {
            const total = { wood: 0, stone: 0, iron: 0, favor: 0, pop: 0 };
            units.forEach(unit => {
                if (!unit.cost || !unit.lost) return;
                Object.keys(total).forEach(key => { total[key] += (unit.cost[key] || 0) * unit.lost; });
            });
            return total;
        },

        // ---------- BB-code in opbouw van de mhgr.pl "Rapport Converter" ----------
        mhHome: 'https://mhgr.pl/',
        gmFrame: {
            top: 'https://raw.githubusercontent.com/boodtrap/GM-Chronicle/e75198a385727b30550a4f61fd7079d17eb0481b/afbeeldingen/GM-Chronicle-originals/Top.png',
            parch: 'https://raw.githubusercontent.com/boodtrap/GM-Chronicle/e75198a385727b30550a4f61fd7079d17eb0481b/afbeeldingen/GM-Chronicle-originals/perchament.png',
            bottom: 'https://raw.githubusercontent.com/boodtrap/GM-Chronicle/e75198a385727b30550a4f61fd7079d17eb0481b/afbeeldingen/GM-Chronicle-originals/Bottom.png'
        },
        // Port van mhCNST.Units: game-unit-key -> sprite-code voor i.php?U=
        mhUnitCodes: {
            militia: 'mm', sword: 'la', slinger: 'lb', archer: 'lc', hoplite: 'ld', rider: 'le',
            chariot: 'lf', catapult: 'lg', big_transporter: 'sa', bireme: 'sb', attack_ship: 'sc',
            demolition_ship: 'sd', small_transporter: 'se', trireme: 'sf', colonize_ship: 'sg',
            manticore: 'ga', minotaur: 'gb', zyklop: 'gc', sea_monster: 'gd', harpy: 'ge',
            medusa: 'gf', centaur: 'gg', pegasus: 'gh', cerberus: 'gi', fury: 'gj', griffin: 'gk',
            calydonian_boar: 'gl', siren: 'gm', satyr: 'gn', spartoi: 'go', ladon: 'gp', godsent: 'gz',
            cheiron: 'ha', ferkyon: 'hb', orpheus: 'hc', terylea: 'hd', andromeda: 'he', odysseus: 'hf',
            democritus: 'hg', apheledes: 'hh', christopholus: 'hi', leonidas: 'hj', urephon: 'hk',
            zuretha: 'hl', hercules: 'hm', helen: 'hn', atalanta: 'ho', iason: 'hp', hector: 'hq',
            agamemnon: 'hr', aristotle: 'hs', rekonos: 'ht', ylestres: 'hu', pariphaistes: 'hv',
            deimos: 'hw', pelops: 'hx', themistokles: 'hy', daidalos: 'hz', medea: 'ia',
            telemachos: 'ib', eurybia: 'ic', ajax: 'id', alexandrios: 'ie', perseus: 'if',
            argus: 'ig', philoctetes: 'ih', lysippe: 'ii', melousa: 'ij', mihalis: 'ik',
            anysia: 'il', unknown: 'xx'
        },
        // Port van mhCNST.Buildings: game-building-key -> i.php?B=-code
        mhBuildingCodes: {
            main: 'A0', place: 'AA', lumber: 'A1', farm: 'A2', stoner: 'A3', storage: 'A4',
            ironer: 'B1', barracks: 'B2', temple: 'B3', market: 'B4', docks: 'C1', academy: 'C2',
            wall: 'C3', hide: 'C4', theater: 'D1', thermal: 'D2', library: 'D3', lighthouse: 'D4',
            tower: 'E1', statue: 'E2', oracle: 'E3', trade_office: 'E4'
        },
        mhGodIcons: { zeus: 'ga', poseidon: 'gc', hera: 'gd', athena: 'gb', hades: 'ge', artemis: 'gf', aphrodite: 'gg', ares: 'gh' },

        mhWhtImg: function(n) {
            return '[img]' + this.mhHome + 'i/' + n + '.gif[/img]';
        },

        // Port van MH.utl.strNwht / strNwhtL (uitlijning met \uFEFF░-padding)
        mhStrNwht: function(e, t) {
            e = String(e);
            if (e.length >= t) return e.substring(e.length - t);
            let n = '';
            for (let i = e.length; i < t; i++) n += '░';
            return n + e;
        },
        mhStrNwhtL: function(e, t) {
            e = String(e);
            if (e.length >= t) return e.substring(0, t);
            let n = e;
            for (let i = e.length; i < t; i++) n += '░';
            return n;
        },

        mhUnitCode: function(key) {
            return this.mhUnitCodes[key] || 'xx';
        },

        // Één eenheid-icoon: mhgr-code als die bestaat, anders de echte game-URL (+aantal)
        mhUnitImg: function(unit, showLost) {
            const code = this.mhUnitCode(unit.key);
            const cnt = unit.count != null ? unit.count : '';
            const lost = showLost ? '-' + (unit.lost || 0) : '';
            if (code !== 'xx') return '[img]' + this.mhHome + 'i.php?U=' + code + cnt + lost + '[/img]';
            if (unit.img) return '[img]' + unit.img + '[/img][size=8]' + cnt + lost + '[/size]';
            return '[img]' + this.mhHome + 'i.php?U=xx' + cnt + lost + '[/img]';
        },

        // Port van mhRep.UnitsNew: [img]i.php?U={code}{aantal}[-{verloren}][/img], 19 per blok
        mhUnitsNew: function(units, showLost, chunk) {
            chunk = chunk || 0;
            const start = chunk * 19;
            let s = '[center]';
            for (let p = start; p < Math.min(start + 19, units.length); p++) {
                s += this.mhUnitImg(units[p], showLost);
            }
            return s + '\n[/center]';
        },

        // MH Norm-layout: roept mhUnitsNew ceil(n/6) keer aan met oplopende chunk
        mhUnitBlocks: function(units, showLost, pow) {
            let s = '';
            const calls = Math.ceil(units.length / 6);
            for (let l = 0; l < calls; l++) {
                if (l === 0 && pow) s += pow;
                s += this.mhUnitsNew(units, showLost, l);
            }
            return s;
        },

        mhSideText: function(entry, hidden, hideTowns) {
            if (hidden || !entry) return '';
            const lines = [];
            if (!hideTowns && entry.town) lines.push(entry.town);
            if (entry.player) lines.push(entry.player);
            if (entry.ally) lines.push(entry.ally);
            return lines.join('\n');
        },

        // Port van MH.rep.ResF ("Verloren grondstoffen"-blok)
        mhResValues: function(data) {
            const res = { wood: 0, stone: 0, iron: 0, favor: 0 };
            (data.resources || []).forEach(item => {
                const v = Number(String(item.value || '').replace(/[^\d]/g, '')) || 0;
                if (item.label === 'Hout') res.wood = v;
                else if (item.label === 'Steen') res.stone = v;
                else if (item.label === 'Zilver' || item.label === 'IJzer') res.iron = v;
                else if (item.label === 'Gunst') res.favor = v;
            });
            return res;
        },
        mhResF: function(data) {
            const res = this.mhResValues(data);
            if (!res.wood && !res.stone && !res.iron && !res.favor) return '';
            let s = '[b]';
            if (data.resTxt) s += '[color=#008000]' + data.resTxt + '[/color]\n';
            s += '[img]' + this.mhHome + 'r/' + (res.favor > 0 ? 'ressf' : 'ress') + '.gif[/img]\n';
            s += '[font=monospace][size=8][b]';
            s += this.mhStrNwht(res.wood, 5) + this.mhStrNwht(res.stone, 5) + this.mhStrNwht(res.iron, 5);
            if (res.favor > 0) s += this.mhStrNwht(res.favor, 5);
            return s + '\n';
        },

        mhCostRows: function(data, options) {
            const attC = this.lossCost(data.attackerUnits || []);
            const defC = this.lossCost(data.defenderUnits || []);
            const attH = !!options.hideAttacker, defH = !!options.hideDefender;
            const R = this.mhHome + 'r/';
            const cell = (cost, key, hidden, left) => {
                const v = hidden ? '?' : (cost[key] || 0);
                return left ? this.mhStrNwhtL(v, 6) : this.mhStrNwht(v, 6);
            };
            const row = (key, icon) => cell(attC, key, attH) + ' [img]' + R + icon + '[/img] ' + cell(defC, key, defH, true);
            return '[size=9][b]' +
                row('wood', 'rwood.png') + '\n' +
                row('stone', 'rstone.png') + '\n' +
                row('iron', 'riron.png') + '\n' +
                row('pop', 'rpopu.png') + '\n' +
                row('favor', 'rfavor.png');
        },

        mhPopLoss: function(data) {
            const att = this.lossCost(data.attackerUnits || []);
            const def = this.lossCost(data.defenderUnits || []);
            return (att.pop || 0) + (def.pop || 0);
        },

        mhHeader: function(title) {
            return '[center]' + (title ? '[b]' + title + '[/b]\n' : '') +
                '[img]' + this.mhHome + 'r/head.gif[/img][/center][quote]';
        },

        mhTime: function(time) {
            const raw = String(time || '').trim();
            const m = /(\d{1,2}\.\d{1,2}\.\d{4})\D+(\d{1,2}:\d{2}(?::\d{2})?)/.exec(raw);
            return m ? '(' + m[1] + ') [b]' + m[2] + '[/b]' : raw;
        },

        mhFooter: function(data, popLoss) {
            let s = '[/quote][center][img]' + this.mhHome + 'r/foot.gif[/img]\n';
            if ((popLoss || 0) > 4000) s += '[img]' + this.mhHome + 'r/blood.gif[/img]\n';
            s += '[/center]' + this.mhTime(data.time) + this.mhWhtImg(240) +
                '[size=8][url=https://mhgr.pl/?p=cnv]Hol Molletje - Rapport Converter v1.5[/url][/size]';
            return s;
        },

        // Hoofd-layout voor aanval-achtige rapporten (aanval/breach/take_over/raise/support)
        buildBBAttack: function(data, options) {
            const H = this.mhHome;
            const attH = !!options.hideAttacker, defH = !!options.hideDefender;
            const attUnits = data.attackerUnits || [], defUnits = data.defenderUnits || [];

            const unitCell = (units, pow, hidden) => {
                if (hidden) return this.mhWhtImg(283) + '[b]\n[center][img]' + H + 'gui/hidden.gif[/img][/center][/b]';
                return this.mhWhtImg(283) + '[b]\n' + (options.powers && pow ? pow : '') +
                    this.mhUnitBlocks(units, true) + '[/b]';
            };

            let midIcon = 'mid';
            if (data.type === 'attack') midIcon = 'mida';
            else if (data.type === 'breach') midIcon = 'midb';
            else if (data.type === 'take_over') midIcon = 'midr';
            else if (data.type === 'conquer') midIcon = 'midt';
            if (data.mhOldbuld) midIcon = 'mids';

            let midCell = '[|][center][img]' + H + 'r/' + midIcon + '.gif[/img]\n';
            if (options.loot) {
                if (data.load) midCell += '[b]' + data.load + '\n';
                const resF = this.mhResF(data);
                if (resF) midCell += resF;
            }
            if (data.bpTxt && data.bpCount) {
                midCell += data.bpTxt + ' [img]' + H + 'r/bpnt.png[/img]' + data.bpCount + '\n';
            }
            midCell += '[/center][|]';

            const leftLines = [];
            if (options.morale) {
                if (data.luck) {
                    leftLines.push(data.luck.indexOf('-') > -1
                        ? '[img]' + H + 'r/rluck.png[/img] [color=#b50307]' + data.luck + '[/color]'
                        : '[img]' + H + 'r/rluck.png[/img] ' + data.luck);
                }
                if (data.morale) leftLines.push('[img]' + H + 'r/rmorale.png[/img] ' + data.morale);
            }
            const attText = this.mhSideText(data.attacker, attH, options.hideTowns);
            if (attText) leftLines.push(...attText.split('\n'));
            const leftCell = '[*][b]' + leftLines.join('\n') + '[/b]';

            const costCell = '[|][font=monospace]' + (options.cost ? this.mhCostRows(data, options) : '') + '[/font]';

            const rightLines = [];
            const wallTxt = data.mhOldwall || (!data.mhOldbuld && !data.mhNight ? data.oldwall : '');
            if (wallTxt) rightLines.push('[img]' + H + 'r/rwall.png[/img] ' + wallTxt);
            if (data.mhOldbuld) rightLines.push('[img]' + H + 'r/rbuld.png[/img] ' + data.mhOldbuld);
            const nightTxt = data.mhNight || data.nightbonus;
            if (options.morale && nightTxt) rightLines.push('[img]' + H + 'r/rnbonus.png[/img] ' + nightTxt);
            const defText = this.mhSideText(data.defender, defH, options.hideTowns);
            if (defText) rightLines.push(...defText.split('\n'));
            if (data.attacktxt) rightLines.push('[img]' + H + 'm/RR.png[/img]' + data.attacktxt);
            if (options.revoltInfo) {
                const r = this.getRevoltInfo(data);
                const extra = [];
                if (r.god) extra.push('God: ' + r.god);
                if (r.tower && r.tower !== '—') extra.push('Toren: ' + r.tower);
                if (r.phalanx !== '—') extra.push('Falanx: ' + r.phalanx);
                if (r.ram !== '—') extra.push('Stormram: ' + r.ram);
                if (r.csTime) extra.push('CS-looptijd: ' + r.csTime);
                extra.push('Online: ' + r.online);
                if (extra.length) rightLines.push(extra.join(' · '));
            }
            const rightCell = '[|][b]' + rightLines.join('\n') + '[/b][/*][/table]';

            return '[table][*]' +
                unitCell(attUnits, data.attPow, attH) + midCell +
                unitCell(defUnits, data.defPow, defH) + '[/*]' +
                leftCell + costCell + rightCell;
        },

        // Spionage-indeling (gebouwen via i.php?B=, eenheden, zilver, god)
        buildBBEspionage: function(data, options) {
            const H = this.mhHome;
            let s = '';
            const sideCell = (entry, hidden) => {
                if (hidden) return '?';
                return [entry.town, entry.player, entry.ally].filter(Boolean).join('\n');
            };
            const attIcon = 'ca', midIcon = 'ae', endIcon = 'cb';
            s += '[table][*][img]' + H + 'r/' + attIcon + '.gif[/img][|]' + this.mhWhtImg(176) + '[b]\n' +
                sideCell(data.attacker, options.hideAttacker) + '[/b][|][img]' + H + 'r/' + midIcon + '.gif[/img][|]' +
                this.mhWhtImg(176) + '[b]\n' + sideCell(data.defender, options.hideDefender) + '[/b][|][img]' + H + 'r/' + endIcon + '.gif[/img][/*][/table]';

            if (options.buildings && data.buildings && data.buildings.length) {
                const imgs = data.buildings.map(b => {
                    const code = this.mhBuildingCodes[b.key] || 'AA';
                    return '[img]' + H + 'i.php?B=' + code + (b.level || '') + '[/img]';
                });
                s += '\n[center]' + imgs.join('') + '[/center]';
            }
            if (options.units && data.defenderUnits && data.defenderUnits.length) {
                let units = '';
                for (let i = 0; i < data.defenderUnits.length; i += 19) {
                    units += '[center]' + data.defenderUnits.slice(i, i + 19).map(u =>
                        '[img]' + H + 'i.php?U=' + this.mhUnitCode(u.key) + (u.count != null ? u.count : '') + '[/img]'
                    ).join('') + '\n[/center]';
                }
                s += '\n[table][*][center]' + this.mhWhtImg(705) + '\n[img]' + H + 'r/uc.gif[/img][size=15][b] Eenheden:[/*][*][center]' + units + '[/table]';
            }
            const res = this.mhResValues(data);
            const hasRes = res.wood || res.stone || res.iron || res.favor;
            const godIcon = data.godKey && this.mhGodIcons[data.godKey.toLowerCase()]
                ? '[img]' + H + 'pow/' + this.mhGodIcons[data.godKey.toLowerCase()] + '.png[/img]' : '';
            s += '\n[table][*]' + this.mhWhtImg(229) + '[center][img]' + H + 's/coins.gif[/img][/center][|]' +
                this.mhWhtImg(228) + '[center][b]' + (data.silver || data.info || '') + '[/center]\n[/center][|]' +
                (options.loot && hasRes
                    ? '[color=#008000][b]' + (data.resTxt || 'Grondstoffen') + '[/b][/color]\n[img]' + H + 'r/res.gif[/img][font=monospace][size=9][b]\n' +
                      this.mhStrNwht(res.wood, 6) + this.mhStrNwht(res.stone, 6) + this.mhStrNwht(res.iron, 6) + '[/font]'
                    : '[center][color=#008000][b]' + (data.resTxt || 'Grondstoffen') + '[/b][/color]\n[size=26]Verborgen[/size][/center]') +
                '[|]' + this.mhWhtImg(80) + '[b]' + (data.info && data.info !== data.silver ? data.info : 'Spionage') + '[/b]\n[/b]' + godIcon + '[/*][/table]';
            return s;
        },

        // ---------- grcrt.net-indeling (met mhgr.pl-scroll-images) ----------
        grcrtDateTime: function(time) {
            const raw = String(time || '').trim();
            const m = /(\d{1,2})[./](\d{1,2})[./](\d{4})[^\d]+(\d{1,2}:\d{2}(?::\d{2})?)/.exec(raw) ||
                /(\d{1,2}:\d{2}(?::\d{2})?)[^\d]+(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(raw);
            const p = n => String(n).padStart(2, '0');
            if (!m) return '(' + raw + ')';
            if (m.length === 5) return '(' + m[3] + '/' + p(m[2]) + '/' + p(m[1]) + ' ' + m[4] + ')';
            return '(' + m[5] + '/' + p(m[4]) + '/' + p(m[3]) + ' ' + m[1] + ')';
        },

        grcrtBorder: function() {
            const s = 'https://www.grcrt.net/static/';
            return '[img]' + s + '245.png[/img][|][img]' + s + '190.png[/img][|][img]' + s + '245.png[/img]';
        },

        grcrtSide: function(entry, hidden) {
            if (hidden || !entry) return '?';
            return [entry.town, entry.player, entry.ally].filter(Boolean).join('\n');
        },

        grcrtNum: function(txt) {
            const m = /-?\d+/.exec(String(txt || ''));
            return m ? m[0] : '';
        },

        grcrtCosts: function(data, options) {
            const attC = this.lossCost(data.attackerUnits || []);
            const defC = this.lossCost(data.defenderUnits || []);
            const attH = !!options.hideAttacker, defH = !!options.hideDefender;
            const I = n => '[img]https://cdn.grcrt.net/ui/' + n + '.png[/img]';
            const cell = (cost, key, hidden) => hidden ? '?' : String(cost[key] || 0);
            const NB = ' ';
            const pad = (v, w) => { v = String(v); return v.length >= w ? v.slice(-w) : NB.repeat(w - v.length) + v; };
            const row = (key, icon) => pad(cell(attC, key, attH), 7) + NB + I(icon) + NB + pad(cell(defC, key, defH), 7);
            return row('wood', 'wood') + '\n' + row('stone', 'stone') + '\n' + row('iron', 'iron') + '\n' +
                row('favor', 'power') + '\n' + row('pop', 'pop');
        },

        // ---------- grcrt _img_cache_-afbeeldingen (imgdata.php, zoals RepConv.genImage) ----------
        grcrtMd5: (function() {
    'use strict';

    /*
    * Add integers, wrapping at 2^32. This uses 16-bit operations internally
    * to work around bugs in some JS interpreters.
    */
    function safe_add(x, y) {
        var lsw = (x & 0xFFFF) + (y & 0xFFFF),
            msw = (x >> 16) + (y >> 16) + (lsw >> 16);
        return (msw << 16) | (lsw & 0xFFFF);
    }

    /*
    * Bitwise rotate a 32-bit number to the left.
    */
    function bit_rol(num, cnt) {
        return (num << cnt) | (num >>> (32 - cnt));
    }

    /*
    * These functions implement the four basic operations the algorithm uses.
    */
    function md5_cmn(q, a, b, x, s, t) {
        return safe_add(bit_rol(safe_add(safe_add(a, q), safe_add(x, t)), s), b);
    }
    function md5_ff(a, b, c, d, x, s, t) {
        return md5_cmn((b & c) | ((~b) & d), a, b, x, s, t);
    }
    function md5_gg(a, b, c, d, x, s, t) {
        return md5_cmn((b & d) | (c & (~d)), a, b, x, s, t);
    }
    function md5_hh(a, b, c, d, x, s, t) {
        return md5_cmn(b ^ c ^ d, a, b, x, s, t);
    }
    function md5_ii(a, b, c, d, x, s, t) {
        return md5_cmn(c ^ (b | (~d)), a, b, x, s, t);
    }

    /*
    * Calculate the MD5 of an array of little-endian words, and a bit length.
    */
    function binl_md5(x, len) {
        /* append padding */
        x[len >> 5] |= 0x80 << ((len) % 32);
        x[(((len + 64) >>> 9) << 4) + 14] = len;

        var i, olda, oldb, oldc, oldd,
            a =  1732584193,
            b = -271733879,
            c = -1732584194,
            d =  271733878;

        for (i = 0; i < x.length; i += 16) {
            olda = a;
            oldb = b;
            oldc = c;
            oldd = d;

            a = md5_ff(a, b, c, d, x[i],       7, -680876936);
            d = md5_ff(d, a, b, c, x[i +  1], 12, -389564586);
            c = md5_ff(c, d, a, b, x[i +  2], 17,  606105819);
            b = md5_ff(b, c, d, a, x[i +  3], 22, -1044525330);
            a = md5_ff(a, b, c, d, x[i +  4],  7, -176418897);
            d = md5_ff(d, a, b, c, x[i +  5], 12,  1200080426);
            c = md5_ff(c, d, a, b, x[i +  6], 17, -1473231341);
            b = md5_ff(b, c, d, a, x[i +  7], 22, -45705983);
            a = md5_ff(a, b, c, d, x[i +  8],  7,  1770035416);
            d = md5_ff(d, a, b, c, x[i +  9], 12, -1958414417);
            c = md5_ff(c, d, a, b, x[i + 10], 17, -42063);
            b = md5_ff(b, c, d, a, x[i + 11], 22, -1990404162);
            a = md5_ff(a, b, c, d, x[i + 12],  7,  1804603682);
            d = md5_ff(d, a, b, c, x[i + 13], 12, -40341101);
            c = md5_ff(c, d, a, b, x[i + 14], 17, -1502002290);
            b = md5_ff(b, c, d, a, x[i + 15], 22,  1236535329);

            a = md5_gg(a, b, c, d, x[i +  1],  5, -165796510);
            d = md5_gg(d, a, b, c, x[i +  6],  9, -1069501632);
            c = md5_gg(c, d, a, b, x[i + 11], 14,  643717713);
            b = md5_gg(b, c, d, a, x[i],      20, -373897302);
            a = md5_gg(a, b, c, d, x[i +  5],  5, -701558691);
            d = md5_gg(d, a, b, c, x[i + 10],  9,  38016083);
            c = md5_gg(c, d, a, b, x[i + 15], 14, -660478335);
            b = md5_gg(b, c, d, a, x[i +  4], 20, -405537848);
            a = md5_gg(a, b, c, d, x[i +  9],  5,  568446438);
            d = md5_gg(d, a, b, c, x[i + 14],  9, -1019803690);
            c = md5_gg(c, d, a, b, x[i +  3], 14, -187363961);
            b = md5_gg(b, c, d, a, x[i +  8], 20,  1163531501);
            a = md5_gg(a, b, c, d, x[i + 13],  5, -1444681467);
            d = md5_gg(d, a, b, c, x[i +  2],  9, -51403784);
            c = md5_gg(c, d, a, b, x[i +  7], 14,  1735328473);
            b = md5_gg(b, c, d, a, x[i + 12], 20, -1926607734);

            a = md5_hh(a, b, c, d, x[i +  5],  4, -378558);
            d = md5_hh(d, a, b, c, x[i +  8], 11, -2022574463);
            c = md5_hh(c, d, a, b, x[i + 11], 16,  1839030562);
            b = md5_hh(b, c, d, a, x[i + 14], 23, -35309556);
            a = md5_hh(a, b, c, d, x[i +  1],  4, -1530992060);
            d = md5_hh(d, a, b, c, x[i +  4], 11,  1272893353);
            c = md5_hh(c, d, a, b, x[i +  7], 16, -155497632);
            b = md5_hh(b, c, d, a, x[i + 10], 23, -1094730640);
            a = md5_hh(a, b, c, d, x[i + 13],  4,  681279174);
            d = md5_hh(d, a, b, c, x[i],      11, -358537222);
            c = md5_hh(c, d, a, b, x[i +  3], 16, -722521979);
            b = md5_hh(b, c, d, a, x[i +  6], 23,  76029189);
            a = md5_hh(a, b, c, d, x[i +  9],  4, -640364487);
            d = md5_hh(d, a, b, c, x[i + 12], 11, -421815835);
            c = md5_hh(c, d, a, b, x[i + 15], 16,  530742520);
            b = md5_hh(b, c, d, a, x[i +  2], 23, -995338651);

            a = md5_ii(a, b, c, d, x[i],       6, -198630844);
            d = md5_ii(d, a, b, c, x[i +  7], 10,  1126891415);
            c = md5_ii(c, d, a, b, x[i + 14], 15, -1416354905);
            b = md5_ii(b, c, d, a, x[i +  5], 21, -57434055);
            a = md5_ii(a, b, c, d, x[i + 12],  6,  1700485571);
            d = md5_ii(d, a, b, c, x[i +  3], 10, -1894986606);
            c = md5_ii(c, d, a, b, x[i + 10], 15, -1051523);
            b = md5_ii(b, c, d, a, x[i +  1], 21, -2054922799);
            a = md5_ii(a, b, c, d, x[i +  8],  6,  1873313359);
            d = md5_ii(d, a, b, c, x[i + 15], 10, -30611744);
            c = md5_ii(c, d, a, b, x[i +  6], 15, -1560198380);
            b = md5_ii(b, c, d, a, x[i + 13], 21,  1309151649);
            a = md5_ii(a, b, c, d, x[i +  4],  6, -145523070);
            d = md5_ii(d, a, b, c, x[i + 11], 10, -1120210379);
            c = md5_ii(c, d, a, b, x[i +  2], 15,  718787259);
            b = md5_ii(b, c, d, a, x[i +  9], 21, -343485551);

            a = safe_add(a, olda);
            b = safe_add(b, oldb);
            c = safe_add(c, oldc);
            d = safe_add(d, oldd);
        }
        return [a, b, c, d];
    }

    /*
    * Convert an array of little-endian words to a string
    */
    function binl2rstr(input) {
        var i,
            output = '';
        for (i = 0; i < input.length * 32; i += 8) {
            output += String.fromCharCode((input[i >> 5] >>> (i % 32)) & 0xFF);
        }
        return output;
    }

    /*
    * Convert a raw string to an array of little-endian words
    * Characters >255 have their high-byte silently ignored.
    */
    function rstr2binl(input) {
        var i,
            output = [];
        output[(input.length >> 2) - 1] = undefined;
        for (i = 0; i < output.length; i += 1) {
            output[i] = 0;
        }
        for (i = 0; i < input.length * 8; i += 8) {
            output[i >> 5] |= (input.charCodeAt(i / 8) & 0xFF) << (i % 32);
        }
        return output;
    }

    /*
    * Calculate the MD5 of a raw string
    */
    function rstr_md5(s) {
        return binl2rstr(binl_md5(rstr2binl(s), s.length * 8));
    }

    /*
    * Calculate the HMAC-MD5, of a key and some data (raw strings)
    */
    function rstr_hmac_md5(key, data) {
        var i,
            bkey = rstr2binl(key),
            ipad = [],
            opad = [],
            hash;
        ipad[15] = opad[15] = undefined;                        
        if (bkey.length > 16) {
            bkey = binl_md5(bkey, key.length * 8);
        }
        for (i = 0; i < 16; i += 1) {
            ipad[i] = bkey[i] ^ 0x36363636;
            opad[i] = bkey[i] ^ 0x5C5C5C5C;
        }
        hash = binl_md5(ipad.concat(rstr2binl(data)), 512 + data.length * 8);
        return binl2rstr(binl_md5(opad.concat(hash), 512 + 128));
    }

    /*
    * Convert a raw string to a hex string
    */
    function rstr2hex(input) {
        var hex_tab = '0123456789abcdef',
            output = '',
            x,
            i;
        for (i = 0; i < input.length; i += 1) {
            x = input.charCodeAt(i);
            output += hex_tab.charAt((x >>> 4) & 0x0F) +
                hex_tab.charAt(x & 0x0F);
        }
        return output;
    }

    /*
    * Encode a string as utf-8
    */
    function str2rstr_utf8(input) {
        return unescape(encodeURIComponent(input));
    }

    /*
    * Take string arguments and return either raw or hex encoded strings
    */
    function raw_md5(s) {
        return rstr_md5(str2rstr_utf8(s));
    }
    function hex_md5(s) {
        return rstr2hex(raw_md5(s));
    }
    function raw_hmac_md5(k, d) {
        return rstr_hmac_md5(str2rstr_utf8(k), str2rstr_utf8(d));
    }
    function hex_hmac_md5(k, d) {
        return rstr2hex(raw_hmac_md5(k, d));
    }
    
    return function(string) { return hex_md5(string); };
        })(),

        // Code-tabellen uit RepConv (unitsCode/buildCode/academyCode)
        grcrtUnitsCode: {sword:"A1", slinger:"B1", archer:"C1", hoplite:"D1", rider:"E1", chariot:"F1", catapult:"G1", big_transporter:"A2", bireme:"B2", attack_ship:"C2", demolition_ship:"D2", small_transporter:"E2", trireme:"F2", colonize_ship:"G2", zyklop:"A3", sea_monster:"B3", harpy:"C3", medusa:"D3", minotaur:"E3", manticore:"F3", centaur:"G3", pegasus:"H3", cerberus:"I3", fury:"J3", calydonian_boar:"K3", griffin:"L3", godsent:"M3", satyr:"N3", siren:"O3", spartoi:"P3", ladon:"Q3", militia:"A4", atalanta:"A5", cheiron:"B5", ferkyon:"C5", helen:"D5", hercules:"E5", leonidas:"F5", orpheus:"G5", terylea:"H5", urephon:"I5", zuretha:"J5", andromeda:"K5", odysseus:"L5", iason:"M5", apheledes:"N5", democritus:"O5", hector:"P5", agamemnon:"Q5", aristotle:"R5", christopholus:"S5", deimos:"T5", ylestres:"U5", pariphaistes:"V5", pelops:"W5", rekonos:"X5", themistokles:"Y5", medea:"Z5", unknown_naval:"XY", unkown:"XX", unknown:"XX"},
        grcrtBuildCode: {main:"A9", storage:"B9", hide:"C9", farm:"D9", place:"E9", lumber:"F9", stoner:"G9", ironer:"H9", market:"I9", docks:"J9", wall:"K9", academy:"L9", temple:"M9", barracks:"N9", theater:"O9", thermal:"P9", library:"R9", lighthouse:"S9", tower:"T9", statue:"U9", oracle:"V9", trade_office:"W9"},
        grcrtAcademyCode: {architecture:"A7", building_crane:"B7", cryptography:"C7", espionage:"D7", plow:"E7", stone_storm:"F7", temple_looting:"G7", berth:"H7", cartography:"I7", democracy:"J7", instructor:"K7", pottery:"L7", strong_wine:"M7", town_guard:"N7", booty:"O7", combat_experience:"P7", diplomacy:"Q7", mathematics:"R7", set_sail:"S7", take_over:"T7", breach:"U7", conscription:"V7", divine_selection:"W7", meteorology:"X7", shipwright:"Y7", take_over_old:"Z7", phalanx:"D6", ram:"C6", booty_bpv:"H6"},

        // Server-side strip-afbeelding: POST param=base64(json)&dest=md5 naar imgdata.php,
        // danach is de PNG beschikbaar op _img_cache_/<md5[:2]>/<md5>.png (zelfde als GRCRT).
        grcrtImgDone: {},
        grcrtGenImg: function(ua, s, m, fs) {
            if (!ua || !ua.length) return '';
            s = s || 42; m = m || 5; fs = fs || (s / 50 * 11);
            const clean = v => String(v == null ? '' : v).replace(/[^\x20-\x7E]/g, '');
            const json = JSON.stringify({ua: ua.map(e => ({i: clean(e.i), b: clean(e.b), r: e.r === undefined ? undefined : clean(e.r)})), s: s, m: m, fs: fs});
            const hash = this.grcrtMd5(json);
            const url = 'https://www.grcrt.net/_img_cache_/' + hash.substr(0, 2) + '/' + hash + '.png';
            if (!this.grcrtImgDone[hash]) {
                try {
                    const xhr = new XMLHttpRequest();
                    xhr.open('POST', 'https://www.grcrt.net/imgdata.php', false);
                    xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
                    xhr.send('param=' + encodeURIComponent(btoa(unescape(encodeURIComponent(json)))) + '&dest=' + hash);
                    if (xhr.status < 200 || xhr.status >= 300) return '';
                } catch (e) { return ''; }
                this.grcrtImgDone[hash] = true;
            }
            return '[img]' + url + '[/img]';
        },

        // Eenhedenstroken: attack=5 per afbeelding (2Way), spionage=9 (1Way).
        // withLost voegt het 'r'-veld toe (alleen 2Way-gevechtsrapporten).
        grcrtUnitImgs: function(units, perRow, withLost) {
            if (!units || !units.length) return '';
            perRow = perRow || 5;
            let out = '';
            for (let i = 0; i < units.length; i += perRow) {
                const ua = units.slice(i, i + perRow).map(u => {
                    const item = {i: this.grcrtUnitsCode[u.key] || 'XX', b: String(u.count == null ? '?' : u.count)};
                    if (withLost) item.r = String(u.lost || 0);
                    return item;
                });
                const img = this.grcrtGenImg(ua);
                if (img) out += img + '\n';
            }
            return out;
        },

        // Gebouwstroken (spionage): i=buildCode/unitsCode/academyCode, b=level
        grcrtBuildImgs: function(buildings, perRow) {
            if (!buildings || !buildings.length) return '';
            perRow = perRow || 9;
            let out = '';
            for (let i = 0; i < buildings.length; i += perRow) {
                const ua = buildings.slice(i, i + perRow).map(b => {
                    const bk = String(b.key || '').replace(/^building_/, '');
                    return {
                        i: this.grcrtBuildCode[b.key] || this.grcrtBuildCode[bk] || this.grcrtUnitsCode[b.key] || this.grcrtUnitsCode[bk] || this.grcrtAcademyCode[b.key] || 'XX',
                        b: String(b.level == null ? '' : b.level)
                    };
                });
                const img = this.grcrtGenImg(ua);
                if (img) out += img + '\n';
            }
            return out;
        },

        // Grondstof-strook (S1=hout S2=steen S3=ijzer/zilver S4=gunst), genImage(s=30,m=10,fs=7.5)
        grcrtResImgs: function(data) {
            const ua = (data.resources || []).filter(r => r.code).map(r => ({i: r.code, b: String(r.value == null ? '' : r.value)}));
            if (!ua.length) return '';
            return this.grcrtGenImg(ua, 30, 10, 7.5);
        },


        // Content-cellen voor een aanval-achtig rapport (links/midden/rechts),
        // exacte opbouw van het GRCRT attack-template:
        // links = powers + morale/luck + aanvallerstroken, midden = resources+buit+kosten,
        // rechts = powers + oude muur/nachtbonus + verdedigerstroken.
        grcrtAttackCells: function(data, options) {
            const IMG = 'https://cdn.grcrt.net/img/';
            let moraleTxt = data.morale ? '[img]' + IMG + 'morale.png[/img] ' + data.morale : '';
            let luckTxt = data.luck ? '[img]' + IMG + 'luck.png[/img] ' + data.luck : '';
            if (luckTxt.indexOf('-') > -1) luckTxt = '[color=#b50307]' + luckTxt + '[/color]';
            const nightTxt = data.nightbonus ? '[img]' + IMG + 'nightbonus.png[/img] ' + data.nightbonus : '';

            let left = '';
            if (options.powers && data.attPow && !options.hideAttacker) left += data.attPow + '\n';
            if (options.morale && (moraleTxt || luckTxt)) {
                left += '[font=monospace][size=9]\n' + moraleTxt + '\n' + luckTxt + '\n[/size][/font]';
            }
            if (options.units) {
                left += '[font=monospace][size=9]' +
                    (options.hideAttacker ? '[i]Verborgen[/i]\n' : this.grcrtUnitImgs(data.attackerUnits, 5, true)) +
                    '[/size][/font]';
            }

            let center = '';
            const resTitle = data.resTxt || ((options.loot || options.cost) ? 'Resources:' : '');
            const resImg = (options.loot || options.cost) ? this.grcrtResImgs(data) : '';
            if (resTitle || resImg) {
                center += '[center][font=monospace][b][size=10]' + resTitle + '[/size][/b]\n' + resImg + '[/font][/center]\n';
            }
            const bunt = data.load || data.loot || '';
            if (bunt) center += '[center][font=monospace]\n[b]' + bunt + '[/b]\n[/font][/center]';
            if (options.cost) center += '[center][font=monospace]\n' + this.grcrtCosts(data, options) + '\n[/font][/center]\n';

            let right = '';
            if (options.powers && data.defPow && !options.hideDefender) right += data.defPow + '\n';
            const wallLines = (data.grcrtOldwall && data.grcrtOldwall.length)
                ? data.grcrtOldwall
                : (data.oldwall ? [data.oldwall] : []);
            if (options.morale && (wallLines.length || nightTxt)) {
                right += '[font=monospace][size=9]\n';
                wallLines.forEach(w => { right += w + ' \n'; });
                if (nightTxt) right += nightTxt + ' \n';
                right += '[/size][/font]';
            }
            if (data.attacktxt) right += '[font=monospace][size=9]' + data.attacktxt.replace(/\n$/, '') + '[/size][/font]';
            if (options.units) {
                right += '[font=monospace][size=9]' +
                    (options.hideDefender ? '[i]Verborgen[/i]\n' : this.grcrtUnitImgs(data.defenderUnits, 5, true)) +
                    '[/size][/font]';
            }
            return { left, center, right };
        },

        // Spionage-inhoud zoals het GRCRT espionage-template:
        // links = verdedigertitel + eenheidstroken + bouwtitel + gebouwstroken,
        // midden = ijzer + resources-strip, rechts = god.
        grcrtEspCells: function(data, options) {
            let left = '[font=monospace][size=9]';
            if (data.defTitle) left += '[b]' + data.defTitle + '[/b]\n';
            if (options.units) left += this.grcrtUnitImgs(data.defenderUnits, 9, false);
            if (options.buildings && data.buildTitle) left += '[b]' + data.buildTitle + '[/b]\n';
            if (options.buildings) left += this.grcrtBuildImgs(data.buildings, 9);
            left += '[/size][/font]';

            let center = '[font=monospace][size=9]';
            if (data.ironTitle || data.ironCount || data.silver) {
                center += '[b]' + (data.ironTitle || 'Zilver:') + '[/b]\n';
                if (data.ironCount || data.silver) {
                    center += '[img]https://cdn.grcrt.net/ui/5/coins.png[/img] [b]' + (data.ironCount || data.silver) + '[/b]\n';
                }
            }
            const resImg = this.grcrtResImgs(data);
            if (resImg) center += '\n\n[b]' + (data.resTxt || 'Resources:') + '[/b]\n' + resImg + '\n';
            center += '[/size][/font]';

            let right = '[font=monospace][size=9]';
            const godIcon = data.godKey ? '[img]https://cdn.grcrt.net/ui/3/' + data.godKey + '.png[/img]' : '';
            if (data.godTitle || godIcon) {
                right += '[b]' + (data.godTitle || 'God:') + '[/b]\n' + godIcon + '\n';
            }
            if (options.powers && data.defPow) right += data.defPow;
            right += '[/size][/font]';
            return { left, center, right };
        },

        // Generieke inhoud voor overgebleven types (conquer/illusion/found/overig)
        grcrtGenericCells: function(data, options) {
            const typeLabel = String(data.type || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
            const lines = [typeLabel, data.time].filter(Boolean);
            if (data.conquer) lines.push(data.conquer);
            if (data.silver) lines.push('Zilver: ' + data.silver);
            if (data.info && data.info !== data.silver) lines.push(data.info);
            (data.resources || []).forEach(r => { if (r.label && r.value) lines.push(r.label + ': ' + r.value); });
            const txt = lines.filter(Boolean).join('\n') || '—';
            const mid = '[center][font=monospace][size=9]' + txt + '[/size][/font][/center]';
            const att = options.units && !options.hideAttacker ? this.grcrtUnitImgs(data.attackerUnits, 5, true) : '';
            const def = options.units && !options.hideDefender ? this.grcrtUnitImgs(data.defenderUnits, 5, true) : '';
            return {
                left: '[font=monospace][size=9]' + att + '[/size][/font]',
                center: mid,
                right: '[font=monospace][size=9]' + def + '[/size][/font]'
            };
        },

        buildBBGrcrt: function(data, options) {
            const iconMap = { attack: 'attack', breach: 'breach', take_over: 'take_over', raise: 'raise',
                support: 'support', attackSupport: 'support', espionage: 'espionage', conquer: 'conquer',
                illusion: 'illusion', found: 'found' };
            const attackIcon = iconMap[data.type] || 'attack';
            const ribbon = '[img]https://cdn.grcrt.net/ui/ragB.png[/img]' +
                '[img]https://cdn.grcrt.net/ui/5/' + attackIcon + '.png[/img]' +
                '[img]https://cdn.grcrt.net/ui/ragE.png[/img]';

            let cells;
            if (['attack', 'breach', 'take_over', 'raise', 'support', 'attackSupport'].includes(data.type)) {
                cells = this.grcrtAttackCells(data, options);
            } else if (data.type === 'espionage') {
                cells = this.grcrtEspCells(data, options);
            } else {
                cells = this.grcrtGenericCells(data, options);
            }

            const row = (a, b, c) => '[*]' + a + '[|]' + b + '[|]' + c + '[/*]';
            const borderRow = '[*]' + this.grcrtBorder() + '[/*]';
            return '[center][b]' + (data.title || data.type) + '[/b][img]' + this.gmFrame.top + '[/img][/center]\n' +
                '[center][img]' + this.gmFrame.parch + '[/img][/center]\n' +
                '[table]' + borderRow + '\n' +
                row(
                    '[font=monospace][size=10]' + this.grcrtSide(data.attacker, options.hideAttacker) + '[/size][/font]',
                    '[font=monospace]' + ribbon + '[/font]',
                    '[font=monospace][size=10]' + this.grcrtSide(data.defender, options.hideDefender) + '[/size][/font]'
                ) + '\n' +
                row(cells.left, cells.center, cells.right) + '\n' +
                borderRow + '[/table]\n' +
                '[center][img]' + this.gmFrame.bottom + '[/img]\n[/center]' +
                this.mhTime(data.time) + this.mhWhtImg(240) +
                '[size=8][url=https://mhgr.pl/?p=cnv]Hol Molletje - Rapport Converter v1.5[/url][/size]';
        },

        // Oudere generieke tabel-opbouw (voor overgebleven types), in MH-chrome
        buildBBGeneric: function(data, options) {
            const lines = ['[table]'];
            const row = (...cells) => `[*]${cells.join('[|]')}[/*]`;
            const side = (label, entry, hidden) => {
                if (hidden) return row(`[b]${label}[/b]`, '?');
                const parts = [
                    options.hideTowns ? '' : entry.town,
                    entry.player,
                    entry.ally ? `(${entry.ally})` : ''
                ].filter(Boolean);
                if (parts.length) lines.push(row(`[b]${label}[/b]`, parts.join(' ')));
            };
            if (data.title || data.time) lines.push(row(`[b]${data.title || data.type}[/b]`, data.time || ''));
            side('Aanvaller', data.attacker, options.hideAttacker);
            side('Verdediger', data.defender, options.hideDefender);
            if (options.morale) {
                const bonusIcon = (file, text) => text ? `[img]https://www.grcrt.net/img/${file}.png[/img] ${text}` : '';
                const extras = [bonusIcon('morale', data.morale), bonusIcon('luck', data.luck), bonusIcon('oldwall', data.oldwall), bonusIcon('nightbonus', data.nightbonus)].filter(Boolean);
                if (extras.length) lines.push(row('[b]Gevechtsbonus[/b]', extras.join(' · ')));
            }
            if (options.powers) {
                const extras = [data.god && `${data.godKey ? `[img]https://cdn.grcrt.net/ui/3/${encodeURIComponent(data.godKey)}.png[/img] ` : ''}God: ${data.god}`, ...(data.powers || []).map(power => `Spreuk: ${power}`)].filter(Boolean);
                if (extras.length) lines.push(row('[b]God / spreuken[/b]', extras.join(' · ')));
            }
            if (options.units) {
                const attacker = options.hideAttacker ? [] : (data.attackerUnits || []);
                const defender = options.hideDefender ? [] : (data.defenderUnits || []);
                const byKey = new Map();
                attacker.concat(defender).forEach(unit => { if (!byKey.has(unit.key)) byKey.set(unit.key, unit); });
                if (byKey.size) {
                    lines.push(row('[b]Eenheid[/b]', '[b]Aanvaller[/b]', '[b]Verdediger[/b]'));
                    byKey.forEach((unit, key) => {
                        const left = attacker.find(item => item.key === key);
                        const right = defender.find(item => item.key === key);
                        const icon = key && key !== 'unknown' ? `[img]https://www.grcrt.net/static/${encodeURIComponent(key)}.png[/img] ` : '';
                        const name = icon + unit.name;
                        const count = item => item ? `${item.count}${item.lost ? ` [color=#b50307](-${item.lost})[/color]` : ''}` : '—';
                        lines.push(row(name, count(left), count(right)));
                    });
                } else if (data.type === 'espionage' && data.defenderUnits.length) {
                    lines.push(row('[b]Gespioneerde eenheden[/b]', this.formatUnits(data.defenderUnits, false)));
                }
            }
            if (options.cost) {
                const cdn = 'https://cdn.grcrt.net/ui/';
                const costRow = (label, units, hidden) => {
                    if (hidden) return;
                    const cost = this.lossCost(units);
                    if (cost.wood || cost.stone || cost.iron || cost.favor || cost.pop) {
                        const icon = name => `[img]${cdn}${name}.png[/img]`;
                        const parts = [
                            cost.wood && `${icon('3/wood')} ${cost.wood}`,
                            cost.stone && `${icon('3/stone')} ${cost.stone}`,
                            cost.iron && `${icon('3/iron')} ${cost.iron}`,
                            cost.favor && `${icon('power')} ${cost.favor}`,
                            cost.pop && `${icon('pop')} ${cost.pop}`
                        ].filter(Boolean);
                        lines.push(row(`[b]${label} — verliezen[/b]`, parts.join('  ')));
                    }
                };
                costRow('Aanvaller', data.attackerUnits || [], options.hideAttacker);
                costRow('Verdediger', data.defenderUnits || [], options.hideDefender);
            }
            if (options.buildings && data.buildings && data.buildings.length) {
                lines.push(row('[b]Gebouw[/b]', '[b]Niveau[/b]'));
                data.buildings.forEach(item => lines.push(row(item.name, item.level || '—')));
            }
            if (options.loot && data.resources && data.resources.length) {
                const resIcons = { Hout: '3/wood', Steen: '3/stone', Zilver: '3/iron', Gunst: 'power' };
                data.resources.forEach(item => {
                    const icon = resIcons[item.label] ? `[img]https://cdn.grcrt.net/ui/${resIcons[item.label]}.png[/img] ` : '';
                    lines.push(row(`${icon}[b]${item.label}[/b]`, item.value));
                });
                if (data.loot) lines.push(row('[b]Buit / resultaat[/b]', data.loot));
            }
            if (options.silver) {
                if (data.silver) lines.push(row('[b]Zilver / spionagekosten[/b]', data.silver));
                if (data.info && data.info !== data.silver) lines.push(row('[b]Rapportinfo[/b]', data.info));
            }
            if (data.conquer) lines.push(row('[b]Verovering / resultaat[/b]', data.conquer));
            lines.push('[/table]');

            if (options.revoltInfo) {
                const r = this.getRevoltInfo(data);
                const revoltLines = ['[quote][table]'];
                revoltLines.push(`[*] [b]Revolt-informatie[/b] [|] ${r.town} ${r.player ? `(${r.player})` : ''} [/*]`);
                if (r.wall || r.tower !== '—') revoltLines.push(`[*] [b]Verdediging[/b] [|] Muur: ${r.wall || '0'} · Toren: ${r.tower} [/*]`);
                if (r.god) revoltLines.push(`[*] [b]God[/b] [|] ${r.god} [/*]`);
                if (r.phalanx !== '—' || r.ram !== '—') revoltLines.push(`[*] [b]Onderzoeken[/b] [|] Falanx: ${r.phalanx} · Stormram: ${r.ram} [/*]`);
                if (r.csTime) revoltLines.push(`[*] [b]CS-looptijd[/b] [|] ${r.csTime} [/*]`);
                revoltLines.push(`[*] [b]Online status[/b] [|] ${r.online} [/*]`);
                revoltLines.push('[/table][/quote]');
                lines.push(revoltLines.join('\n'));
            }

            return lines.join('\n');
        },

        buildBB: function(data, options) {
            options = options || {};
            const fullBB = this.buildBBGrcrt(data, options);
            this.lastText = fullBB;
            GPM.storage.set('reports_last_bb', fullBB);
            return fullBB;
        }
    };

})();
