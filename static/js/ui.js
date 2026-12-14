/**
 * Copyright (c) 2026 Radiance Lighting System Project
 * Distributed under the terms of the MIT License.
 * Open-standard DMX512 and Art-Net lighting control platform.
 */
window.UI = {
    state: {
        master: 255,
        fadeTime: 2.0,
        liveFadeOverride: false,
        speedBpm: 60,
        fxSize: 50,
        strobeMaster: 0,
        blind: false,
        blackout: false,
        activeScene: null,
        activeSwitches: new Set(),
        selectedFixtures: [],
        activePage: '_ALL',
        patchData: [],
        presetsData: null,
        groupsData: [],
        activeProgTab: 'color',
        pan: 32768,
        tilt: 32768,
        prismActive: false,
        sceneFilter: 'all'
    },
    throttleTimers: {},
    throttleLastFns: {},

    throttle(key, ms, fn) {
        if (!this.throttleTimers) this.throttleTimers = {};
        if (!this.throttleLastFns) this.throttleLastFns = {};
        this.throttleLastFns[key] = fn;
        if (!this.throttleTimers[key]) {
            fn();
            this.throttleTimers[key] = setTimeout(() => {
                const trailingFn = this.throttleLastFns[key];
                delete this.throttleTimers[key];
                delete this.throttleLastFns[key];
                if (trailingFn && trailingFn !== fn) {
                    trailingFn();
                }
            }, ms);
        }
    },

    init() {
        this.initTabs();
        this.initTopGrandMaster();
        this.initQuickPalettes();
        this.initBlackout();
        this.initBlind();
        this.initClear();
        this.initMasterFader();
        this.initFadeTimeFader();
        this.initSceneSpeedControls();
        this.initSceneFilterControls();
        this.initGridZoomControls();
        this.initConsoleModeToggle();
        this.initLeftPanelToggle();
        this.initServiceMoods();
        this.initFXEngineWorkspace();
        this.initCustomFXManager();
        this.initStudioWorkspace();
        this.initSpeedFader();
        this.initFXSizeFader();
        this.initStrobeMasterFader();
        this.initXYPad();
        this.initColorWheel();
        this.initColorSliders();
        this.initFXControls();
        this.initClearProg();
        this.initPatchModal();
        this.initEditFixtureModal();
        this.initProfileLibrary();
        this.initPageModal();
        this.initEditPageModal();
        this.initGroupModal();
        this.initRecordSceneModal();
        this.initEditSceneModal();
        this.initShowfileModal();
        this.initOutputInterfaceModal();
        this.initSelectionBar();
        this.initStageStrip();
        this.initStage3D();

        this.initDirectControls();
        this.initProgrammerTabs();
        this.initKeyboardShortcuts();

        this.loadPlayback();
        this.loadFixtures();
        this.loadGroups();
        this.loadPalettes();

        window.API.onMessage = (msg) => this.handleMessage(msg);
    },

    initTabs() {
        const tabs = document.querySelectorAll('.tab-btn[data-tab]');
        const panes = document.querySelectorAll('.tab-pane');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => t.classList.remove('active'));
                panes.forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                const target = document.getElementById(`pane${tab.dataset.tab.charAt(0).toUpperCase() + tab.dataset.tab.slice(1)}`);
                if (target) {
                    target.classList.add('active');
                    if (tab.dataset.tab === 'fxEngine') {
                        this.renderFXEngineWorkspace();
                    } else if (tab.dataset.tab === 'studio') {
                        this.renderStudioWorkspace();
                    } else if (tab.dataset.tab === 'groups') {
                        this.renderFullPagesAndGroupsTab();
                    } else if (tab.dataset.tab === 'visualizer3d' && window.Stage3D) {
                        setTimeout(() => {
                            window.Stage3D.onResize();
                            if (this.state.patchData) {
                                window.Stage3D.syncFixtures(this.state.patchData);
                            }
                        }, 50);
                    }
                }
            });
        });
    },

    switchWorkspace(tabName) {
        const btn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
        if (btn) btn.click();
    },

    initKeyboardShortcuts() {
        window.addEventListener('keydown', (e) => {
            // Never hijack typing inside input fields, textareas, or selects
            const activeTag = document.activeElement ? document.activeElement.tagName.toUpperCase() : '';
            if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
                return;
            }

            // F1 - F4 Workspace fast switching
            if (e.key === 'F1') {
                e.preventDefault();
                this.switchWorkspace('playback');
                return;
            } else if (e.key === 'F2') {
                e.preventDefault();
                this.switchWorkspace('fxEngine');
                return;
            } else if (e.key === 'F3') {
                e.preventDefault();
                this.switchWorkspace('studio');
                return;
            } else if (e.key === 'F4') {
                e.preventDefault();
                this.switchWorkspace('visualizer3d');
                return;
            }

            // Yield to DMX Universe monitor when on DMX tab
            const paneDmx = document.getElementById('paneDmx');
            if (paneDmx && paneDmx.classList.contains('active')) {
                return;
            }


            // Spacebar: Instant Blackout Toggle
            if (e.code === 'Space') {
                e.preventDefault();
                this.toggleBlackout();
                return;
            }

            // 'b' or 'B': Toggle Blind Mode
            if (e.key === 'b' || e.key === 'B') {
                e.preventDefault();
                this.state.blind = !this.state.blind;
                const blindBtn = document.getElementById('blindBtn');
                if (blindBtn) blindBtn.classList.toggle('active', this.state.blind);
                window.API.wsSend({ type: 'blind', active: this.state.blind });
                window.API.showToast(this.state.blind ? 'BLIND Mode Active [B]' : 'BLIND Mode Off [B]', 'info');
                return;
            }

            // 'Escape' or 'c' / 'C': Clear Programmer or Close Open Modal
            if (e.code === 'Escape' || e.key === 'c' || e.key === 'C') {
                const openModal = document.querySelector('.modal-overlay.show');
                if (openModal) {
                    openModal.classList.remove('show');
                    return;
                }
                e.preventDefault();
                this.clearAll();
                return;
            }

            // 'l' or 'L': Locate selected fixtures
            if (e.key === 'l' || e.key === 'L') {
                if (this.state.selectedFixtures.length > 0) {
                    e.preventDefault();
                    this.state.selectedFixtures.forEach(fid => {
                        window.API.post(`/api/locate/${fid}`);
                    });
                    window.API.showToast(`Locating ${this.state.selectedFixtures.length} fixture(s) [L]...`, 'info');
                }
                return;
            }

            // Arrow Up: Grand Master +13 (+5%)
            if (e.code === 'ArrowUp') {
                e.preventDefault();
                this.state.master = Math.min(255, this.state.master + 13);
                this.updateMasterUI(this.state.master);
                window.API.wsSend({ type: 'master', value: this.state.master });
                return;
            }

            // Arrow Down: Grand Master -13 (-5%)
            if (e.code === 'ArrowDown') {
                e.preventDefault();
                this.state.master = Math.max(0, this.state.master - 13);
                this.updateMasterUI(this.state.master);
                window.API.wsSend({ type: 'master', value: this.state.master });
                return;
            }

            // Alt + 1-9: Trigger scene 1-9 on active page (safe from accidental keystrokes)
            if (e.altKey && e.key >= '1' && e.key <= '9') {
                const sceneBtns = document.querySelectorAll('#sceneGrid .scene-btn');
                const idx = parseInt(e.key) - 1;
                if (sceneBtns && sceneBtns[idx]) {
                    e.preventDefault();
                    sceneBtns[idx].click();
                }
                return;
            }
        });
    },

    updateMasterUI(val) {
        const valLabel = document.getElementById('masterValue');
        const thumb = document.getElementById('masterThumb');
        if (valLabel) valLabel.textContent = val;
        if (thumb) {
            const maxTravel = 180 - 28;
            const percent = val / 255.0;
            const y = (1 - percent) * maxTravel;
            thumb.style.top = `${y}px`;
        }
    },

    initTopGrandMaster() {
        const slider = document.getElementById('topGrandMaster');
        const valLabel = document.getElementById('topGrandMasterVal');
        if (!slider) return;

        slider.addEventListener('input', (e) => {
            const val = parseInt(e.target.value);
            this.state.master = val;
            if (valLabel) {
                valLabel.textContent = `${Math.round((val / 255) * 100)}%`;
            }
            // Sync bottom fader
            const thumb = document.getElementById('masterThumb');
            const bottomVal = document.getElementById('masterValue');
            if (thumb) {
                const y = (1 - (val / 255.0)) * 152;
                thumb.style.top = `${y}px`;
            }
            if (bottomVal) {
                bottomVal.textContent = val;
            }
            this.throttle('master', 25, () => {
                window.API.wsSend({ type: 'master', value: val });
            });
        });
    },

    initQuickPalettes() {
        const bar = document.getElementById('quickPaletteBar');
        if (!bar) return;

        bar.addEventListener('click', (e) => {
            const btn = e.target.closest('.qp-btn');
            if (!btn) return;

            const targetIds = (this.state.selectedFixtures && this.state.selectedFixtures.length > 0)
                ? this.state.selectedFixtures
                : (this.state.patchData || []).map(f => f.id);

            if (!targetIds || targetIds.length === 0) {
                window.API.showToast('No fixtures patched to apply quick palette', 'warning');
                return;
            }

            if (btn.classList.contains('qp-color')) {
                const palId = btn.dataset.color;
                const palMap = {
                    warm_white: { red: 255, green: 180, blue: 90, white: 255, amber: 255 },
                    cool_white: { red: 220, green: 240, blue: 255, white: 255, amber: 0 },
                    amber: { red: 255, green: 140, blue: 0, white: 0, amber: 255 },
                    neon_cyan: { red: 0, green: 243, blue: 255, white: 255, amber: 0 },
                    deep_blue: { red: 0, green: 50, blue: 255, white: 0, amber: 0 },
                    fire_red: { red: 255, green: 20, blue: 20, white: 0, amber: 0 },
                    electric_pink: { red: 255, green: 0, blue: 127, white: 0, amber: 0 },
                    lime_green: { red: 57, green: 255, blue: 20, white: 0, amber: 0 },
                    sanctuary_violet: { red: 138, green: 43, blue: 226, white: 0, amber: 0 }
                };
                const attrs = Object.assign({}, palMap[palId] || { red: 255, green: 255, blue: 255 }, { dimmer: 255 });
                this.sendProgrammerBatch(targetIds, attrs);
                window.API.showToast(`🎨 Color: ${btn.textContent.trim()}`, 'success');
            } else if (btn.classList.contains('qp-pos')) {
                const posId = btn.dataset.pos;
                const posMap = {
                    center: { pan: 128, tilt: 90 },
                    fan_wide: { pan: 160, tilt: 135 },
                    sky: { pan: 128, tilt: 220 },
                    crowd: { pan: 128, tilt: 50 }
                };
                const pos = posMap[posId];
                if (pos) {
                    const moverIds = (this.state.patchData || [])
                        .filter(f => (f.channels || f.profile?.channels || []).some(c => ['pan', 'tilt'].includes((c.type || '').toLowerCase())))
                        .map(f => f.id);
                    const activeMovers = (this.state.selectedFixtures && this.state.selectedFixtures.length > 0)
                        ? this.state.selectedFixtures.filter(id => moverIds.includes(id))
                        : moverIds;
                    if (activeMovers.length > 0) {
                        this.sendProgrammerBatch(activeMovers, { pan: pos.pan, tilt: pos.tilt });
                        window.API.showToast(`🎯 Position: ${btn.textContent.trim()}`, 'success');
                    }
                }
            }
        });
    },

    initBlackout() {
        const btn = document.getElementById('blackoutBtn');
        if (btn) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                this.toggleBlackout();
            });
        }
    },

    toggleBlackout(forceVal = null) {
        const nextVal = (forceVal !== null) ? forceVal : !this.state.blackout;
        this.updateBlackoutUI(nextVal);
        window.API.wsSend({ type: 'blackout', active: nextVal });
        if (nextVal) {
            window.API.showToast('⚡ DEAD BLACKOUT ENGAGED (All DMX Intensity Cut)', 'error');
        } else {
            window.API.showToast('💡 BLACKOUT RELEASED (DMX Active)', 'success');
        }
    },

    updateBlackoutUI(isActive) {
        this.state.blackout = isActive;
        const btn = document.getElementById('blackoutBtn');
        if (btn) {
            btn.classList.toggle('dbo-engaged', isActive);
            btn.classList.toggle('active', isActive);
            btn.innerHTML = isActive ? '⚡ DBO ON' : '⚡ DBO';
            btn.title = isActive ? 'Dead Blackout ACTIVE — Click to release [Space]' : 'Instant Dead Blackout [Space]';
        }
    },

    initBlind() {
        const btn = document.getElementById('blindBtn');
        if (btn) {
            btn.addEventListener('click', () => {
                this.state.blind = !this.state.blind;
                btn.classList.toggle('active', this.state.blind);
                window.API.wsSend({ type: 'blind', active: this.state.blind });
            });
        }
    },

    initClear() {
        const btn = document.getElementById('clearBtn');
        if (btn) {
            btn.addEventListener('click', () => {
                btn.classList.add('flashing');
                setTimeout(() => btn.classList.remove('flashing'), 300);
                this.clearAll();
            });
        }
    },

    clearAll() {
        this.state.activeScene = null;
        this.state.activeSwitches.clear();
        document.querySelectorAll('.scene-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.switch-btn').forEach(b => b.classList.remove('active'));
        window.API.wsSend({ type: 'clear_all' });
        window.API.showToast('🧹 Cleared all scenes, switches & programmer', 'info');
    },

    initStage3D() {
        if (!window.Stage3D) return;
        window.Stage3D.init('stage3dViewport');

        const btnFOH = document.getElementById('btnCamFOH');
        const btnTop = document.getElementById('btnCamTop');
        const btnLeft = document.getElementById('btnCamLeft');
        const btnRight = document.getElementById('btnCamRight');
        const hazeSlider = document.getElementById('stage3dHazeSlider');
        const gridBtn = document.getElementById('btnToggleGrid');
        const fsBtn = document.getElementById('btnStage3dFullscreen');

        const camBtns = [btnFOH, btnTop, btnLeft, btnRight];
        const setActiveCam = (activeBtn) => {
            camBtns.forEach(b => { if (b) b.classList.remove('active'); });
            if (activeBtn) activeBtn.classList.add('active');
        };

        if (btnFOH) {
            btnFOH.classList.add('active');
            btnFOH.addEventListener('click', () => {
                window.Stage3D.setCameraPreset('foh');
                setActiveCam(btnFOH);
            });
        }
        if (btnTop) {
            btnTop.addEventListener('click', () => {
                window.Stage3D.setCameraPreset('top');
                setActiveCam(btnTop);
            });
        }
        if (btnLeft) {
            btnLeft.addEventListener('click', () => {
                window.Stage3D.setCameraPreset('left');
                setActiveCam(btnLeft);
            });
        }
        if (btnRight) {
            btnRight.addEventListener('click', () => {
                window.Stage3D.setCameraPreset('right');
                setActiveCam(btnRight);
            });
        }

        if (hazeSlider) {
            hazeSlider.addEventListener('input', (e) => {
                window.Stage3D.setHazeDensity(parseFloat(e.target.value) / 100.0);
            });
        }

        if (gridBtn) {
            gridBtn.addEventListener('click', () => {
                window.Stage3D.toggleGrid();
                gridBtn.classList.toggle('active');
            });
        }

        const btnWorkLights = document.getElementById('btnWorkLights');
        const btnDemoBeams = document.getElementById('btnDemoBeams');
        const btnToggleLabels = document.getElementById('btnToggleLabels');
        const btnToggleWideView = document.getElementById('btnToggleWideView');

        if (btnWorkLights) {
            btnWorkLights.addEventListener('click', () => {
                const isOn = window.Stage3D.toggleWorkLights();
                btnWorkLights.classList.toggle('active', isOn);
            });
        }

        if (btnDemoBeams) {
            btnDemoBeams.addEventListener('click', () => {
                const isOn = window.Stage3D.toggleDemoBeams();
                btnDemoBeams.classList.toggle('active', isOn);
                if (isOn) {
                    window.API.showToast('✨ Test Beams Active: Showing simulated live stage look', 'info');
                } else {
                    window.API.showToast('Test Beams Off: Listening to live DMX', 'info');
                }
            });
        }

        if (btnToggleLabels) {
            btnToggleLabels.addEventListener('click', () => {
                const isShown = window.Stage3D.toggleLabels();
                btnToggleLabels.classList.toggle('active', isShown);
            });
        }

        if (btnToggleWideView) {
            btnToggleWideView.addEventListener('click', () => {
                const isWide = window.Stage3D.toggleWideView();
                btnToggleWideView.classList.toggle('active', isWide);
                btnToggleWideView.textContent = isWide ? '⛶ Normal View' : '⛶ Wide View';
            });
        }

        if (fsBtn) {
            fsBtn.addEventListener('click', () => {
                window.Stage3D.toggleFullscreen();
            });
        }
    },

    initMasterFader() {
        const track = document.getElementById('masterTrack');
        const thumb = document.getElementById('masterThumb');
        const valLabel = document.getElementById('masterValue');
        if (!track || !thumb) return;

        const maxTravel = 180 - 28; // 152px
        thumb.style.top = '0px';

        const updateFader = (clientY) => {
            const rect = track.getBoundingClientRect();
            let y = clientY - rect.top - 14;
            y = Math.max(0, Math.min(maxTravel, y));
            const percent = 1 - (y / maxTravel);
            this.state.master = Math.round(percent * 255);
            thumb.style.top = `${y}px`;
            if (valLabel) valLabel.textContent = this.state.master;
            this.throttle('master', 30, () => {
                window.API.wsSend({ type: 'master', value: this.state.master });
            });
        };

        const onMove = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
        };
        const onEnd = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };

        const onStart = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
        };

        track.addEventListener('mousedown', onStart);
        track.addEventListener('touchstart', onStart, { passive: false });
    },

    initFadeTimeFader() {
        const track = document.getElementById('fadeTrack');
        const thumb = document.getElementById('fadeThumb');
        const valLabel = document.getElementById('fadeValue');
        if (!track || !thumb) return;

        const maxTravel = 180 - 28; // 152px
        const initY = (1 - (this.state.fadeTime / 10.0)) * maxTravel;
        thumb.style.top = `${initY}px`;
        if (valLabel) valLabel.textContent = this.state.fadeTime.toFixed(1) + 's';

        const updateFader = (clientY) => {
            const rect = track.getBoundingClientRect();
            let y = clientY - rect.top - 14;
            y = Math.max(0, Math.min(maxTravel, y));
            const percent = 1 - (y / maxTravel);
            const newFade = Math.round((percent * 10.0) * 10) / 10;
            this.setLiveFadeTime(newFade, true);
        };

        const onMove = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
        };
        const onEnd = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };

        const onStart = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
        };

        track.addEventListener('mousedown', onStart);
        track.addEventListener('touchstart', onStart, { passive: false });
    },

    setLiveFadeTime(seconds, enableOverride = true) {
        this.state.fadeTime = Math.max(0, Math.min(10.0, parseFloat(seconds) || 0));
        if (enableOverride !== null) {
            this.state.liveFadeOverride = !!enableOverride;
        }
        this.updateSpeedUI();
    },

    updateSpeedUI() {
        const seconds = this.state.fadeTime;
        // 1. Update Fade Time fader track thumb & label
        const thumb = document.getElementById('fadeThumb');
        const valLabel = document.getElementById('fadeValue');
        if (thumb) {
            const maxTravel = 180 - 28;
            const y = (1 - (seconds / 10.0)) * maxTravel;
            thumb.style.top = `${Math.max(0, Math.min(maxTravel, y))}px`;
        }
        if (valLabel) valLabel.textContent = seconds.toFixed(1) + 's';

        // 2. Update live speed pill
        const pill = document.getElementById('speedActivePill');
        if (pill) pill.textContent = seconds.toFixed(1) + 's';

        // 3. Update override toggle button
        const btn = document.getElementById('btnLiveFadeOverride');
        const lbl = document.getElementById('speedOverrideLabel');
        if (btn) btn.classList.toggle('active', this.state.liveFadeOverride);
        if (lbl) lbl.textContent = this.state.liveFadeOverride ? 'Live Speed Override: ON' : 'Live Speed Override: OFF';

        // 4. Highlight matching quick button if override is active
        document.querySelectorAll('.speed-quick-btn').forEach(b => {
            const s = parseFloat(b.dataset.speed);
            b.classList.toggle('active', Math.abs(s - seconds) < 0.05 && this.state.liveFadeOverride);
        });
    },

    initSceneSpeedControls() {
        const toggleBtn = document.getElementById('btnLiveFadeOverride');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                this.state.liveFadeOverride = !this.state.liveFadeOverride;
                this.updateSpeedUI();
                window.API.showToast(
                    this.state.liveFadeOverride 
                        ? `⚡ Live Speed Override ON (${this.state.fadeTime.toFixed(1)}s applied to all scenes)` 
                        : 'Using individual scene programmed speeds',
                    'info'
                );
            });
        }

        const quickBtns = document.querySelectorAll('.speed-quick-btn');
        quickBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const s = parseFloat(btn.dataset.speed);
                this.setLiveFadeTime(s, true);
                window.API.showToast(`Scene speed set to ${s.toFixed(1)}s (Live Override ON)`, 'success');
            });
        });

        this.updateSpeedUI();
    },

    initSceneFilterControls() {
        const pills = document.querySelectorAll('.scene-filter-pill');
        pills.forEach(pill => {
            pill.addEventListener('click', () => {
                pills.forEach(p => p.classList.remove('active'));
                pill.classList.add('active');
                this.state.sceneFilter = pill.dataset.filter || 'all';
                this.renderPlaybackGrid(this.state.activePage);
                const filterNames = { all: 'All Scenes', steady: '🕊️ Steady Looks only', fx: '✨ Dynamic FX only' };
                window.API.showToast(`View filter: ${filterNames[this.state.sceneFilter] || this.state.sceneFilter}`, 'info');
            });
        });
    },

    initGridZoomControls() {
        const slider = document.getElementById('gridZoomSlider');
        const valText = document.getElementById('gridZoomVal');
        const colsSelect = document.getElementById('gridColsSelect');
        const presetBtns = document.querySelectorAll('.zoom-preset-btn');

        const presets = {
            s: { minW: 160, minH: 52, font: '0.80rem', gap: '8px', leftW: '220px', rightW: '280px' },
            m: { minW: 220, minH: 62, font: '0.88rem', gap: '10px', leftW: '260px', rightW: '320px' },
            l: { minW: 290, minH: 74, font: '0.98rem', gap: '12px', leftW: '300px', rightW: '360px' },
            xl: { minW: 360, minH: 90, font: '1.10rem', gap: '14px', leftW: '340px', rightW: '400px' }
        };

        const applySize = (minW, minH, font, gap, leftW, rightW, activePreset = null) => {
            document.documentElement.style.setProperty('--scene-btn-min-w', `${minW}px`);
            document.documentElement.style.setProperty('--scene-btn-min-h', `${minH}px`);
            document.documentElement.style.setProperty('--scene-font-size', font);
            document.documentElement.style.setProperty('--scene-gap', gap);
            if (leftW) document.documentElement.style.setProperty('--left-panel-w', leftW);
            if (rightW) document.documentElement.style.setProperty('--right-panel-w', rightW);

            if (slider) slider.value = minW;
            if (valText) valText.textContent = `${minW}px`;

            presetBtns.forEach(btn => {
                btn.classList.toggle('active', btn.dataset.preset === activePreset);
            });

            localStorage.setItem('radiance_grid_zoom', minW);
            if (activePreset) localStorage.setItem('radiance_grid_preset', activePreset);
            else localStorage.removeItem('radiance_grid_preset');
        };

        const applyColumns = (cols) => {
            if (cols === 'auto') {
                document.documentElement.style.setProperty('--scene-grid-cols', 'repeat(auto-fill, minmax(var(--scene-btn-min-w), 1fr))');
            } else {
                document.documentElement.style.setProperty('--scene-grid-cols', `repeat(${cols}, 1fr)`);
            }
            localStorage.setItem('radiance_grid_cols', cols);
            if (colsSelect) colsSelect.value = cols;
        };

        // Slider listener
        if (slider) {
            slider.addEventListener('input', (e) => {
                const w = parseInt(e.target.value, 10);
                const h = Math.max(46, Math.round(w * 0.27));
                const font = Math.max(0.75, Math.min(1.22, (w / 240) * 0.9)).toFixed(2) + 'rem';
                const gap = Math.max(6, Math.min(18, Math.round(w * 0.045))) + 'px';
                applySize(w, h, font, gap, null, null, null);
            });
        }

        // Presets listener
        presetBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const p = btn.dataset.preset;
                if (presets[p]) {
                    const cfg = presets[p];
                    applySize(cfg.minW, cfg.minH, cfg.font, cfg.gap, cfg.leftW, cfg.rightW, p);
                }
            });
        });

        // Columns listener
        if (colsSelect) {
            colsSelect.addEventListener('change', (e) => {
                applyColumns(e.target.value);
            });
        }

        // Restore saved settings on boot
        const savedCols = localStorage.getItem('radiance_grid_cols') || 'auto';
        applyColumns(savedCols);

        const savedPreset = localStorage.getItem('radiance_grid_preset');
        const savedZoom = parseInt(localStorage.getItem('radiance_grid_zoom') || '210', 10);

        if (savedPreset && presets[savedPreset]) {
            const cfg = presets[savedPreset];
            applySize(cfg.minW, cfg.minH, cfg.font, cfg.gap, cfg.leftW, cfg.rightW, savedPreset);
        } else if (savedZoom) {
            const h = Math.max(46, Math.round(savedZoom * 0.27));
            const font = Math.max(0.75, Math.min(1.22, (savedZoom / 240) * 0.9)).toFixed(2) + 'rem';
            const gap = Math.max(6, Math.min(18, Math.round(savedZoom * 0.045))) + 'px';
            applySize(savedZoom, h, font, gap, null, null, null);
        }
    },

    hexToRgb(hex) {
        if (!hex) return '210, 153, 34';
        hex = hex.replace('#', '');
        if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
        const num = parseInt(hex, 16);
        if (isNaN(num)) return '210, 153, 34';
        return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
    },

    initConsoleModeToggle() {
        const toggleBtn = document.getElementById('btnConsoleModeToggle');
        if (!toggleBtn) return;

        const updateModeUI = (mode) => {
            const isLive = (mode === 'live');
            document.body.classList.toggle('mode-live-show', isLive);
            document.body.classList.toggle('mode-designer', !isLive);

            toggleBtn.className = `mode-toggle-btn ${isLive ? 'live-mode' : 'designer-mode'}`;
            toggleBtn.innerHTML = isLive
                ? '<span class="mode-icon">🔒</span><span class="mode-text">LIVE SHOW (LOCKED)</span>'
                : '<span class="mode-icon">🛠️</span><span class="mode-text">DESIGNER MODE</span>';
            toggleBtn.title = isLive
                ? 'Console is in LIVE SHOW MODE (editing locked, volunteer-safe touch playback). Click to unlock Designer Mode.'
                : 'Console is in DESIGNER MODE (full editing, patching & recording enabled). Click to lock for Live Show.';

            document.querySelectorAll('.scene-btn, .switch-btn').forEach(b => {
                b.setAttribute('draggable', isLive ? 'false' : 'true');
            });

            localStorage.setItem('radiance_console_mode', mode);
        };

        toggleBtn.addEventListener('click', () => {
            const currentMode = localStorage.getItem('radiance_console_mode') || 'designer';
            const nextMode = (currentMode === 'live') ? 'designer' : 'live';
            updateModeUI(nextMode);
            window.API.showToast(
                nextMode === 'live'
                    ? '🔒 Live Show Mode ACTIVE: Editing locked, volunteer-safe touch console ready!'
                    : '🛠️ Designer Mode UNLOCKED: Full editing, patch & recording enabled.',
                nextMode === 'live' ? 'success' : 'info'
            );
        });

        const savedMode = localStorage.getItem('radiance_console_mode') || 'designer';
        updateModeUI(savedMode);
    },

    initLeftPanelToggle() {
        const btn = document.getElementById('btnToggleLeftPanel');
        const root = document.getElementById('consoleRoot');
        if (!btn || !root) return;

        btn.addEventListener('click', () => {
            const isCollapsed = root.classList.toggle('left-panel-collapsed');
            btn.textContent = isCollapsed ? '▶' : '◀';
            btn.title = isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar for full-screen Playback grid';
            if (window.Stage3D) {
                setTimeout(() => window.Stage3D.onResize(), 100);
            }
        });
    },

    makeCardDraggable(btn, pageKey, itemName, isSwitch, parentGrid) {
        const isLive = document.body.classList.contains('mode-live-show');
        btn.setAttribute('draggable', isLive ? 'false' : 'true');

        btn.addEventListener('dragstart', (e) => {
            if (document.body.classList.contains('mode-live-show')) {
                e.preventDefault();
                return;
            }
            btn.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', JSON.stringify({ page: pageKey, name: itemName, isSwitch }));
        });

        btn.addEventListener('dragend', () => {
            btn.classList.remove('dragging');
            parentGrid.querySelectorAll('.drag-over-before, .drag-over-after').forEach(el => {
                el.classList.remove('drag-over-before', 'drag-over-after');
            });
        });

        btn.addEventListener('dragover', (e) => {
            if (document.body.classList.contains('mode-live-show')) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';

            const draggingElem = parentGrid.querySelector('.dragging');
            if (!draggingElem || draggingElem === btn) return;

            const rect = btn.getBoundingClientRect();
            const midpoint = rect.left + rect.width / 2;
            if (e.clientX < midpoint) {
                btn.classList.add('drag-over-before');
                btn.classList.remove('drag-over-after');
            } else {
                btn.classList.add('drag-over-after');
                btn.classList.remove('drag-over-before');
            }
        });

        btn.addEventListener('dragleave', () => {
            btn.classList.remove('drag-over-before', 'drag-over-after');
        });

        btn.addEventListener('drop', async (e) => {
            if (document.body.classList.contains('mode-live-show')) return;
            e.preventDefault();
            e.stopPropagation();

            const isBefore = btn.classList.contains('drag-over-before');
            btn.classList.remove('drag-over-before', 'drag-over-after');

            let dragData = null;
            try {
                dragData = JSON.parse(e.dataTransfer.getData('text/plain'));
            } catch (err) {}

            if (!dragData || dragData.page !== pageKey || dragData.isSwitch !== isSwitch) return;

            const draggingElem = parentGrid.querySelector('.dragging');
            if (!draggingElem || draggingElem === btn) return;

            if (isBefore) {
                parentGrid.insertBefore(draggingElem, btn);
            } else {
                parentGrid.insertBefore(draggingElem, btn.nextSibling);
            }

            const selector = isSwitch ? '.switch-btn' : '.scene-btn';
            const newOrder = Array.from(parentGrid.querySelectorAll(selector))
                .map(el => el.dataset.name)
                .filter(Boolean);

            try {
                await window.API.post('/api/presets/reorder', {
                    page: pageKey,
                    order: newOrder,
                    is_switch: isSwitch
                });

                if (this.state.presetsData && this.state.presetsData.pages && this.state.presetsData.pages[pageKey]) {
                    const pageObj = this.state.presetsData.pages[pageKey];
                    const dictKey = isSwitch ? 'switches' : 'scenes';
                    const oldDict = pageObj[dictKey] || {};
                    const newDict = {};
                    newOrder.forEach(name => {
                        if (oldDict[name]) newDict[name] = oldDict[name];
                    });
                    Object.keys(oldDict).forEach(name => {
                        if (!newDict[name]) newDict[name] = oldDict[name];
                    });
                    pageObj[dictKey] = newDict;
                }

                window.API.showToast(`Saved new ${isSwitch ? 'switch' : 'scene'} playback order`, 'success');
            } catch (err) {
                console.error("Reorder failed:", err);
                window.API.showToast('Failed to save reordered presets', 'error');
            }
        });
    },

    initFXEngineWorkspace() {
        const pane = document.getElementById('paneFxEngine');
        if (!pane) return;

        this.fxState = {
            activeWave: 'none',
            targetCategory: 'all',
            speedBpm: 60,
            sizePercent: 50,
            phaseSpread: 90,
            multiplier: 1.0,
            tapTimes: []
        };

        const statusPill = document.getElementById('fxEngineStatusPill');
        const filterPills = pane.querySelectorAll('.fx-cat-pill');
        const btnKill = document.getElementById('btnKillAllFX');
        const btnTap = document.getElementById('btnTapTempo');
        const slSpeed = document.getElementById('fxLiveSpeedSlider');
        const slSize = document.getElementById('fxLiveSizeSlider');
        const slPhase = document.getElementById('fxLivePhaseSlider');
        const bpmDisplay = document.getElementById('fxBpmValDisplay');
        const sizeDisplay = document.getElementById('fxSizeValDisplay');
        const phaseDisplay = document.getElementById('fxPhaseValDisplay');
        const snapBtns = pane.querySelectorAll('.bpm-snap-btn');
        const multBtns = pane.querySelectorAll('.fx-mult-btn');

        const getChannels = (f) => f.channels || f.profile?.channels || f.profile_data?.channels || [];

        const getTargetFixtures = (category) => {
            const allFixtures = (this.state.patchData || []);
            if (category === 'selected' || (this.fxState.targetCategory === 'selected' && this.state.selectedFixtures?.length > 0)) {
                return (this.state.selectedFixtures && this.state.selectedFixtures.length > 0)
                    ? this.state.selectedFixtures
                    : allFixtures.map(f => f.id);
            }
            if (category === 'movers') {
                const matched = allFixtures.filter(f => {
                    const types = getChannels(f).map(c => (c.type || '').toLowerCase());
                    return types.includes('pan') || types.includes('tilt');
                }).map(f => f.id);
                return matched.length > 0 ? matched : allFixtures.map(f => f.id);
            }
            if (category === 'washes' || category === 'pars') {
                const matched = allFixtures.filter(f => {
                    const types = getChannels(f).map(c => (c.type || '').toLowerCase());
                    return types.includes('red') || types.includes('green') || types.includes('blue') || types.includes('dimmer') || types.includes('amber') || types.includes('white');
                }).map(f => f.id);
                return matched.length > 0 ? matched : allFixtures.map(f => f.id);
            }
            if (category === 'strobes') {
                const matched = allFixtures.filter(f => {
                    const types = getChannels(f).map(c => (c.type || '').toLowerCase());
                    const n = (f.name || '').toLowerCase();
                    return types.includes('strobe') || types.includes('shutter') || n.includes('blinder') || n.includes('strobe') || types.includes('dimmer');
                }).map(f => f.id);
                return matched.length > 0 ? matched : allFixtures.map(f => f.id);
            }
            return allFixtures.map(f => f.id);
        };

        const triggerFX = (wave, category, customDef = null, displayName = null) => {
            const effectiveSpeed = Math.round(this.fxState.speedBpm * this.fxState.multiplier);
            const targetIds = getTargetFixtures(category || this.fxState.targetCategory);

            window.API.wsSend({
                type: 'fx',
                wave: wave,
                speed_bpm: effectiveSpeed,
                size: this.fxState.sizePercent,
                phase_spread: this.fxState.phaseSpread,
                fixture_ids: targetIds,
                custom_def: customDef || undefined
            });

            this.fxState.activeWave = wave;
            if (statusPill) {
                statusPill.className = 'fx-status-pill running';
                statusPill.textContent = `Active: ${(displayName || wave).toUpperCase()} · ${effectiveSpeed} BPM · ${this.fxState.sizePercent}%`;
            }
        };

        this.triggerFXWave = triggerFX;
        this.getFXTargetFixtures = getTargetFixtures;

        const bindBuiltInCards = () => {
            pane.querySelectorAll('.fx-card:not(.custom-fx-card)').forEach(card => {
                if (card.dataset.bound) return;
                card.dataset.bound = '1';
                card.addEventListener('click', () => {
                    const wave = card.dataset.wave;
                    const type = card.dataset.type;
                    const isCurrentlyActive = card.classList.contains('active');

                    if (isCurrentlyActive) {
                        card.classList.remove('active');
                        window.API.wsSend({ type: 'fx_stop' });
                        this.fxState.activeWave = 'none';
                        if (statusPill) {
                            statusPill.className = 'fx-status-pill idle';
                            statusPill.textContent = 'Engine: OFF (Ready)';
                        }
                        window.API.showToast('FX stopped', 'info');
                    } else {
                        pane.querySelectorAll('.fx-card').forEach(c => c.classList.remove('active'));
                        card.classList.add('active');
                        const waveName = card.querySelector('.fx-wave-name')?.textContent || wave;
                        triggerFX(wave, type, null, waveName);
                        window.API.showToast(`⚡ FX "${waveName}" active on stage`, 'success');
                    }
                });
            });
        };
        bindBuiltInCards();

        filterPills.forEach(pill => {
            pill.addEventListener('click', () => {
                filterPills.forEach(p => p.classList.remove('active'));
                pill.classList.add('active');
                const target = pill.dataset.target;
                this.fxState.targetCategory = target;

                pane.querySelectorAll('.fx-bank-section').forEach(section => {
                    const bankType = section.dataset.bank;
                    if (target === 'all' || target === 'selected' || bankType === target) {
                        section.style.display = 'block';
                    } else {
                        section.style.display = 'none';
                    }
                });
            });
        });

        if (btnKill) {
            btnKill.addEventListener('click', () => {
                window.API.wsSend({ type: 'fx_stop' });
                pane.querySelectorAll('.fx-card').forEach(c => c.classList.remove('active'));
                this.fxState.activeWave = 'none';
                if (statusPill) {
                    statusPill.className = 'fx-status-pill idle';
                    statusPill.textContent = 'Engine: OFF (Ready)';
                }
                window.API.showToast('🛑 All dynamic FX halted. Stage looks steady.', 'info');
            });
        }

        if (btnTap) {
            btnTap.addEventListener('click', () => {
                const now = performance.now();
                this.fxState.tapTimes = (this.fxState.tapTimes || []).filter(t => now - t < 3000);
                this.fxState.tapTimes.push(now);

                btnTap.style.transform = 'scale(0.92)';
                setTimeout(() => { btnTap.style.transform = ''; }, 100);

                if (this.fxState.tapTimes.length >= 2) {
                    const deltas = [];
                    for (let i = 1; i < this.fxState.tapTimes.length; i++) {
                        deltas.push(this.fxState.tapTimes[i] - this.fxState.tapTimes[i - 1]);
                    }
                    const avgMs = deltas.reduce((a, b) => a + b, 0) / deltas.length;
                    const calculatedBpm = Math.min(220, Math.max(15, Math.round(60000 / avgMs)));
                    this.fxState.speedBpm = calculatedBpm;

                    if (slSpeed) slSpeed.value = calculatedBpm;
                    if (bpmDisplay) bpmDisplay.textContent = `${calculatedBpm} BPM`;

                    window.API.wsSend({ type: 'fx_speed', value: calculatedBpm * this.fxState.multiplier });
                    window.API.showToast(`🥁 Tap Tempo: ${calculatedBpm} BPM synced!`, 'info');
                }
            });
        }

        if (slSpeed) {
            slSpeed.addEventListener('input', () => {
                const val = parseInt(slSpeed.value);
                this.fxState.speedBpm = val;
                if (bpmDisplay) bpmDisplay.textContent = `${val} BPM`;
                window.API.wsSend({ type: 'fx_speed', value: val * this.fxState.multiplier });
            });
        }

        if (slSize) {
            slSize.addEventListener('input', () => {
                const val = parseInt(slSize.value);
                this.fxState.sizePercent = val;
                if (sizeDisplay) sizeDisplay.textContent = `${val}%`;
                window.API.wsSend({ type: 'fx_size', value: val });
            });
        }

        if (slPhase) {
            slPhase.addEventListener('input', () => {
                const val = parseInt(slPhase.value);
                this.fxState.phaseSpread = val;
                if (phaseDisplay) phaseDisplay.textContent = `${val}°`;
                window.API.wsSend({ type: 'fx_phase', value: val });
            });
        }

        snapBtns.forEach(b => {
            b.addEventListener('click', () => {
                snapBtns.forEach(el => el.classList.remove('active'));
                b.classList.add('active');
                const bpm = parseInt(b.dataset.bpm);
                this.fxState.speedBpm = bpm;
                if (slSpeed) slSpeed.value = bpm;
                if (bpmDisplay) bpmDisplay.textContent = `${bpm} BPM`;
                window.API.wsSend({ type: 'fx_speed', value: bpm * this.fxState.multiplier });
                window.API.showToast(`Speed set to ${bpm} BPM`, 'info');
            });
        });

        multBtns.forEach(b => {
            b.addEventListener('click', () => {
                multBtns.forEach(el => el.classList.remove('active'));
                b.classList.add('active');
                const mult = parseFloat(b.dataset.mult);
                this.fxState.multiplier = mult;
                const effectiveSpeed = Math.round(this.fxState.speedBpm * mult);
                window.API.wsSend({ type: 'fx_speed', value: effectiveSpeed });
                window.API.showToast(`Speed multiplier: ${mult}x (${effectiveSpeed} BPM)`, 'info');
            });
        });
    },

    renderFXEngineWorkspace() {
        const slSpeed = document.getElementById('fxLiveSpeedSlider');
        const slSize = document.getElementById('fxLiveSizeSlider');
        const slPhase = document.getElementById('fxLivePhaseSlider');
        const bpmDisplay = document.getElementById('fxBpmValDisplay');
        const sizeDisplay = document.getElementById('fxSizeValDisplay');
        const phaseDisplay = document.getElementById('fxPhaseValDisplay');

        if (this.fxState) {
            if (slSpeed && bpmDisplay) {
                slSpeed.value = this.fxState.speedBpm;
                bpmDisplay.textContent = `${this.fxState.speedBpm} BPM`;
            }
            if (slSize && sizeDisplay) {
                slSize.value = this.fxState.sizePercent;
                sizeDisplay.textContent = `${this.fxState.sizePercent}%`;
            }
            if (slPhase && phaseDisplay) {
                slPhase.value = this.fxState.phaseSpread;
                phaseDisplay.textContent = `${this.fxState.phaseSpread}°`;
            }
        }
    },

    initCustomFXManager() {
        const modal = document.getElementById('customFxModal');
        const openBtn = document.getElementById('btnOpenCustomFxModal');
        const bankOpenBtn = document.getElementById('btnBankNewCustomFx');
        const grid = document.getElementById('customFxCardsGrid');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="customFxModal"]');

        const idInput = document.getElementById('customFxId');
        const titleEl = document.getElementById('customFxModalTitle');
        const nameInput = document.getElementById('customFxName');
        const descInput = document.getElementById('customFxDesc');
        const catSelect = document.getElementById('customFxCategory');
        const attrSelect = document.getElementById('customFxAttribute');
        const wave1Select = document.getElementById('customFxWavePrimary');
        const wave2Select = document.getElementById('customFxWaveSecondary');
        const wave2Wrap = document.getElementById('customFxWaveSecWrap');
        const phaseStyleSelect = document.getElementById('customFxPhaseStyle');
        const speedInput = document.getElementById('customFxSpeed');
        const speedV = document.getElementById('customFxSpeedV');
        const sizeInput = document.getElementById('customFxSize');
        const sizeV = document.getElementById('customFxSizeV');
        const spreadInput = document.getElementById('customFxPhaseSpread');
        const spreadV = document.getElementById('customFxPhaseSpreadV');
        const dutyInput = document.getElementById('customFxDuty');
        const dutyV = document.getElementById('customFxDutyV');
        const dutyRow = document.getElementById('customFxDutyRow');
        const colorRow = document.getElementById('customFxColorRow');
        const colorAInput = document.getElementById('customFxColorA');
        const colorBInput = document.getElementById('customFxColorB');

        const scopeCanvas = document.getElementById('fxWaveScope');
        const scopeReadout = document.getElementById('fxScopeReadout');
        const btnTestLive = document.getElementById('btnTestCustomFxLive');
        const btnSave = document.getElementById('btnSaveCustomFx');

        let scopeAnimId = null;
        this.state.customFxList = [];

        const evalWaveJS = (shape, phase, dutyPct = 50) => {
            const twoPi = Math.PI * 2;
            const norm = (((phase / twoPi) % 1.0) + 1.0) % 1.0;
            if (shape === 'sin') return Math.sin(phase);
            if (shape === 'cos') return Math.cos(phase);
            if (shape === 'triangle') return 1.0 - 4.0 * Math.abs(norm - 0.5);
            if (shape === 'saw_up') return (2.0 * norm) - 1.0;
            if (shape === 'saw_down') return 1.0 - (2.0 * norm);
            if (shape === 'square') {
                const duty = Math.max(0.05, Math.min(0.95, dutyPct / 100.0));
                return norm < duty ? 1.0 : -1.0;
            }
            if (shape === 'bounce') return (2.0 * Math.abs(Math.sin(phase * 0.5))) - 1.0;
            if (shape === 'random') {
                return Math.max(-1, Math.min(1,
                    Math.sin(phase * 2.3 + 0.5) * 0.45 +
                    Math.sin(phase * 5.7 + 1.3) * 0.35 +
                    Math.sin(phase * 11.1 + 2.7) * 0.20
                ));
            }
            return Math.sin(phase);
        };

        const computePhaseOffsetJS = (idx, total, spreadRad, style) => {
            if (style === 'symmetrical') {
                const center = Math.max(0, (total - 1) / 2.0);
                return Math.abs(idx - center) * spreadRad;
            }
            if (style === 'odd_even') return (idx % 2) * spreadRad;
            if (style === 'reverse') return Math.max(0, total - 1 - idx) * spreadRad;
            return idx * spreadRad;
        };

        const syncBuilderUI = () => {
            const attr = attrSelect?.value || 'pan_tilt_2d';
            const w1 = wave1Select?.value || 'sin';
            const w2 = wave2Select?.value || 'cos';
            if (wave2Wrap) wave2Wrap.style.display = (attr === 'pan_tilt_2d') ? 'block' : 'none';
            if (colorRow) colorRow.style.display = (attr === 'color_blend') ? 'flex' : 'none';
            if (dutyRow) dutyRow.style.display = (w1 === 'square' || (attr === 'pan_tilt_2d' && w2 === 'square')) ? 'flex' : 'none';

            if (speedV && speedInput) speedV.textContent = `${speedInput.value} BPM`;
            if (sizeV && sizeInput) sizeV.textContent = `${sizeInput.value}%`;
            if (spreadV && spreadInput) spreadV.textContent = `${spreadInput.value}°`;
            if (dutyV && dutyInput) dutyV.textContent = `${dutyInput.value}%`;
            if (scopeReadout) {
                scopeReadout.textContent = `${w1.toUpperCase()} · ${speedInput?.value || 60} BPM · Size ${sizeInput?.value || 60}% · Spread ${spreadInput?.value || 90}°`;
            }
        };

        const drawOscilloscope = () => {
            if (!modal || !modal.classList.contains('show') || !scopeCanvas) {
                scopeAnimId = null;
                return;
            }
            const ctx = scopeCanvas.getContext('2d');
            const w = scopeCanvas.width;
            const h = scopeCanvas.height;
            const t = performance.now() / 1000.0;

            const bpm = parseFloat(speedInput?.value || 60);
            const sizePct = parseFloat(sizeInput?.value || 60) / 100.0;
            const spreadDeg = parseFloat(spreadInput?.value || 90);
            const duty = parseFloat(dutyInput?.value || 50);
            const w1Shape = wave1Select?.value || 'sin';
            const w2Shape = wave2Select?.value || 'cos';
            const attr = attrSelect?.value || 'pan_tilt_2d';
            const pStyle = phaseStyleSelect?.value || 'linear';
            const freq = bpm / 60.0;
            const spreadRad = (spreadDeg * Math.PI) / 180.0;

            ctx.clearRect(0, 0, w, h);

            // Grid lines
            ctx.strokeStyle = 'rgba(88, 166, 255, 0.12)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
            for (let gx = 0; gx < w; gx += 66) {
                ctx.moveTo(gx, 0);
                ctx.lineTo(gx, h);
            }
            ctx.stroke();

            // Primary Wave Curve
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = attr === 'color_blend' ? (colorBInput?.value || '#00f3ff') : '#00f3ff';
            ctx.beginPath();
            for (let x = 0; x <= w; x += 3) {
                const ph = (2 * Math.PI * freq * t) - ((x / w) * 2 * Math.PI);
                const val = evalWaveJS(w1Shape, ph, duty) * sizePct;
                const y = (h / 2) - (val * (h * 0.38));
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();

            // Secondary Wave Curve (for 2D Pan/Tilt)
            if (attr === 'pan_tilt_2d') {
                ctx.lineWidth = 2;
                ctx.strokeStyle = '#bc8cff';
                ctx.setLineDash([5, 4]);
                ctx.beginPath();
                for (let x = 0; x <= w; x += 3) {
                    const ph = (2 * Math.PI * freq * t) - ((x / w) * 2 * Math.PI);
                    const val = evalWaveJS(w2Shape, ph, duty) * sizePct;
                    const y = (h / 2) - (val * (h * 0.38));
                    if (x === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.stroke();
                ctx.setLineDash([]);
            }

            // Virtual Fixture Nodes (6 fixtures distributed across oscilloscope)
            const count = 6;
            for (let idx = 0; idx < count; idx++) {
                const pOff = computePhaseOffsetJS(idx, count, spreadRad, pStyle);
                const ph = (2 * Math.PI * freq * t) + pOff;
                const val = evalWaveJS(w1Shape, ph, duty) * sizePct;
                const fxX = 70 + idx * ((w - 140) / (count - 1));
                const fxY = (h / 2) - (val * (h * 0.38));

                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.arc(fxX, fxY, 5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#ffaa00';
                ctx.lineWidth = 2;
                ctx.stroke();

                ctx.fillStyle = 'rgba(255,255,255,0.65)';
                ctx.font = '10px monospace';
                ctx.fillText(`F${idx + 1}`, fxX - 7, h - 8);
            }

            scopeAnimId = requestAnimationFrame(drawOscilloscope);
        };

        const startScope = () => {
            if (!scopeAnimId) scopeAnimId = requestAnimationFrame(drawOscilloscope);
        };

        const getCurrentBuilderPayload = () => ({
            id: idInput?.value || undefined,
            name: (nameInput?.value || '').trim() || 'Custom Wave FX',
            description: (descInput?.value || '').trim(),
            category: catSelect?.value || 'movers',
            attribute: attrSelect?.value || 'pan_tilt_2d',
            wave_primary: wave1Select?.value || 'sin',
            wave_secondary: wave2Select?.value || 'cos',
            phase_style: phaseStyleSelect?.value || 'linear',
            speed_bpm: parseFloat(speedInput?.value || 60),
            size: parseInt(sizeInput?.value || 60, 10),
            phase_spread: parseFloat(spreadInput?.value || 90),
            duty_cycle: parseFloat(dutyInput?.value || 50),
            color_a: colorAInput?.value || '#0044ff',
            color_b: colorBInput?.value || '#00f3ff'
        });

        const openBuilderModal = (fxObj = null) => {
            if (!modal) return;
            if (fxObj) {
                if (titleEl) titleEl.textContent = `✏️ Edit Custom FX: ${fxObj.name}`;
                if (idInput) idInput.value = fxObj.id || '';
                if (nameInput) nameInput.value = fxObj.name || '';
                if (descInput) descInput.value = fxObj.description || '';
                if (catSelect) catSelect.value = fxObj.category || 'movers';
                if (attrSelect) attrSelect.value = fxObj.attribute || 'pan_tilt_2d';
                if (wave1Select) wave1Select.value = fxObj.wave_primary || 'sin';
                if (wave2Select) wave2Select.value = fxObj.wave_secondary || 'cos';
                if (phaseStyleSelect) phaseStyleSelect.value = fxObj.phase_style || 'linear';
                if (speedInput) speedInput.value = fxObj.speed_bpm ?? 60;
                if (sizeInput) sizeInput.value = fxObj.size ?? 60;
                if (spreadInput) spreadInput.value = fxObj.phase_spread ?? 90;
                if (dutyInput) dutyInput.value = fxObj.duty_cycle ?? 50;
                if (colorAInput) colorAInput.value = fxObj.color_a || '#0044ff';
                if (colorBInput) colorBInput.value = fxObj.color_b || '#00f3ff';
            } else {
                if (titleEl) titleEl.textContent = '🎛️ Create Custom FX Wave & Chase';
                if (idInput) idInput.value = '';
                if (nameInput) nameInput.value = '';
                if (descInput) descInput.value = '';
                if (catSelect) catSelect.value = 'movers';
                if (attrSelect) attrSelect.value = 'pan_tilt_2d';
                if (wave1Select) wave1Select.value = 'sin';
                if (wave2Select) wave2Select.value = 'cos';
                if (phaseStyleSelect) phaseStyleSelect.value = 'linear';
                if (speedInput) speedInput.value = 60;
                if (sizeInput) sizeInput.value = 60;
                if (spreadInput) spreadInput.value = 90;
                if (dutyInput) dutyInput.value = 50;
                if (colorAInput) colorAInput.value = '#0044ff';
                if (colorBInput) colorBInput.value = '#00f3ff';
            }
            syncBuilderUI();
            modal.classList.add('show');
            startScope();
        };

        const syncCustomSelectOptions = (list) => {
            ['fxWave', 'editCueFxWave'].forEach(selectId => {
                const sel = document.getElementById(selectId);
                if (!sel) return;
                const oldOptGroup = sel.querySelector('optgroup[data-custom-fx-group="1"]');
                if (oldOptGroup) oldOptGroup.remove();
                if (!list || list.length === 0) return;

                const grp = document.createElement('optgroup');
                grp.label = '🎨 User Custom FX';
                grp.dataset.customFxGroup = '1';
                list.forEach(fx => {
                    const opt = document.createElement('option');
                    opt.value = `custom:${fx.id}`;
                    opt.textContent = `🎨 ${fx.name}`;
                    grp.appendChild(opt);
                });
                sel.appendChild(grp);
            });
        };

        const renderCustomFXCards = () => {
            if (!grid) return;
            const list = this.state.customFxList || [];
            grid.innerHTML = '';

            if (list.length === 0) {
                grid.innerHTML = `<div class="fx-custom-empty">No custom FX saved yet. Click <strong>➕ Create Custom FX</strong> above to design your own wave!</div>`;
                return;
            }

            const catIcons = { movers: '🌟', washes: '🌈', pars: '💡', strobes: '⚡' };
            const attrLabels = { pan_tilt_2d: '2D Pan/Tilt', pan: 'Pan 1D', tilt: 'Tilt 1D', dimmer: 'Dimmer', color_blend: 'Color Blend', rainbow: 'Rainbow' };

            list.forEach(fx => {
                const card = document.createElement('div');
                card.className = 'fx-card custom-fx-card';
                card.dataset.wave = `custom:${fx.id}`;
                card.dataset.type = fx.category || 'all';
                card.style.setProperty('--fx-hue', fx.attribute === 'color_blend' ? (fx.color_b || '#bc8cff') : '#bc8cff');

                if (this.fxState?.activeWave === `custom:${fx.id}`) {
                    card.classList.add('active');
                }

                card.innerHTML = `
                    <div class="fx-card-header">
                        <span class="fx-wave-icon">${catIcons[fx.category] || '🎨'}</span>
                        <span class="fx-wave-name">${fx.name}</span>
                        <div class="fx-card-actions designer-only">
                            <button type="button" class="fx-card-mini-btn edit" title="Edit Custom FX">✏️</button>
                            <button type="button" class="fx-card-mini-btn del" title="Delete Custom FX">🗑️</button>
                        </div>
                    </div>
                    <div class="fx-card-desc">${fx.description || `${attrLabels[fx.attribute] || fx.attribute} · ${fx.wave_primary} (${fx.phase_style})`}</div>
                    <div class="fx-card-footer">
                        <span class="fx-tag">${attrLabels[fx.attribute] || fx.attribute} · ${fx.speed_bpm} BPM</span>
                        <span class="fx-apply-btn">Trigger</span>
                    </div>
                `;

                card.addEventListener('click', (e) => {
                    if (e.target.closest('.fx-card-mini-btn')) return;
                    const pane = document.getElementById('paneFxEngine');
                    const isActive = card.classList.contains('active');
                    if (isActive) {
                        card.classList.remove('active');
                        window.API.wsSend({ type: 'fx_stop' });
                        this.fxState.activeWave = 'none';
                        const statusPill = document.getElementById('fxEngineStatusPill');
                        if (statusPill) {
                            statusPill.className = 'fx-status-pill idle';
                            statusPill.textContent = 'Engine: OFF (Ready)';
                        }
                        window.API.showToast('Custom FX stopped', 'info');
                    } else {
                        pane?.querySelectorAll('.fx-card').forEach(c => c.classList.remove('active'));
                        card.classList.add('active');
                        // Sync live faders to custom FX defaults on trigger
                        if (fx.speed_bpm) this.fxState.speedBpm = Math.round(fx.speed_bpm);
                        if (fx.size) this.fxState.sizePercent = Math.round(fx.size);
                        if (fx.phase_spread !== undefined) this.fxState.phaseSpread = Math.round(fx.phase_spread);
                        this.renderFXEngineWorkspace();

                        if (this.triggerFXWave) {
                            this.triggerFXWave(`custom:${fx.id}`, fx.category || 'all', fx, fx.name);
                        }
                        window.API.showToast(`🎨 Custom FX "${fx.name}" active on stage!`, 'success');
                    }
                });

                card.querySelector('.fx-card-mini-btn.edit')?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openBuilderModal(fx);
                });

                card.querySelector('.fx-card-mini-btn.del')?.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    if (confirm(`Delete custom FX "${fx.name}"?`)) {
                        await window.API.del(`/api/fx/custom/${fx.id}`);
                        window.API.showToast(`Deleted custom FX "${fx.name}"`, 'info');
                        await loadCustomFXLibrary();
                    }
                });

                grid.appendChild(card);
            });
        };

        const loadCustomFXLibrary = async () => {
            const data = await window.API.get('/api/fx/custom');
            if (Array.isArray(data)) {
                this.state.customFxList = data;
                renderCustomFXCards();
                syncCustomSelectOptions(data);
            }
        };
        this.loadCustomFXLibrary = loadCustomFXLibrary;

        if (openBtn) openBtn.addEventListener('click', () => openBuilderModal(null));
        if (bankOpenBtn) bankOpenBtn.addEventListener('click', () => openBuilderModal(null));

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        [attrSelect, wave1Select, wave2Select, phaseStyleSelect, speedInput, sizeInput, spreadInput, dutyInput, colorAInput, colorBInput].forEach(el => {
            if (el) {
                el.addEventListener('input', syncBuilderUI);
                el.addEventListener('change', syncBuilderUI);
            }
        });

        modal?.querySelectorAll('.cfx-bpm-preset').forEach(btn => {
            btn.addEventListener('click', () => {
                if (speedInput) speedInput.value = btn.dataset.bpm;
                syncBuilderUI();
            });
        });

        modal?.querySelectorAll('.cfx-color-preset').forEach(btn => {
            btn.addEventListener('click', () => {
                if (colorAInput) colorAInput.value = btn.dataset.ca;
                if (colorBInput) colorBInput.value = btn.dataset.cb;
                syncBuilderUI();
            });
        });

        if (btnTestLive) {
            btnTestLive.addEventListener('click', () => {
                const payload = getCurrentBuilderPayload();
                const fids = this.getFXTargetFixtures
                    ? this.getFXTargetFixtures(payload.category)
                    : (this.state.patchData || []).map(f => f.id);
                window.API.wsSend({
                    type: 'fx',
                    wave: 'custom_preview',
                    speed_bpm: payload.speed_bpm,
                    size: payload.size,
                    phase_spread: payload.phase_spread,
                    fixture_ids: fids,
                    custom_def: payload
                });
                const statusPill = document.getElementById('fxEngineStatusPill');
                if (statusPill) {
                    statusPill.className = 'fx-status-pill running';
                    statusPill.textContent = `Preview: ${payload.name.toUpperCase()} · ${payload.speed_bpm} BPM`;
                }
                window.API.showToast(`👁️ Auditioning "${payload.name}" live on rig!`, 'info');
            });
        }

        if (btnSave) {
            btnSave.addEventListener('click', async () => {
                const payload = getCurrentBuilderPayload();
                if (!payload.name) {
                    window.API.showToast('Please enter a name for your custom FX', 'error');
                    return;
                }
                btnSave.disabled = true;
                btnSave.textContent = 'Saving...';
                try {
                    const res = await window.API.post('/api/fx/custom', payload);
                    if (res && res.success) {
                        window.API.showToast(`✅ Saved Custom FX "${res.fx.name}"!`, 'success');
                        await loadCustomFXLibrary();
                        if (modal) modal.classList.remove('show');
                    }
                } finally {
                    btnSave.disabled = false;
                    btnSave.textContent = '💾 Save FX to Console';
                }
            });
        }

        loadCustomFXLibrary();
    },

    initStudioWorkspace() {
        const pane = document.getElementById('paneStudio');
        if (!pane) return;

        const tabBtns = pane.querySelectorAll('.studio-tab-btn');
        tabBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                tabBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const subtab = btn.dataset.studioSubtab;
                pane.querySelectorAll('.studio-subpane').forEach(p => p.style.display = 'none');
                if (subtab === 'color') document.getElementById('studioSubpaneColor').style.display = 'flex';
                else if (subtab === 'pos') document.getElementById('studioSubpanePos').style.display = 'flex';
                else if (subtab === 'beam') document.getElementById('studioSubpaneBeam').style.display = 'flex';
            });
        });

        const selAll = document.getElementById('studioSelAllBtn');
        const selInvert = document.getElementById('studioSelInvertBtn');
        const selClear = document.getElementById('studioSelClearBtn');

        if (selAll) selAll.addEventListener('click', () => {
            this.state.selectedFixtures = (this.state.patchData || []).map(f => f.id);
            this.syncStudioSelections();
        });
        if (selInvert) selInvert.addEventListener('click', () => {
            const allIds = (this.state.patchData || []).map(f => f.id);
            this.state.selectedFixtures = allIds.filter(id => !this.state.selectedFixtures.includes(id));
            this.syncStudioSelections();
        });
        if (selClear) selClear.addEventListener('click', () => {
            this.state.selectedFixtures = [];
            this.syncStudioSelections();
        });

        const btnRecScene = document.getElementById('btnStudioRecordScene');
        const btnRecSwitch = document.getElementById('btnStudioRecordSwitch');
        if (btnRecScene) {
            btnRecScene.addEventListener('click', () => {
                if (this.openRecordModal) this.openRecordModal(false);
            });
        }
        if (btnRecSwitch) {
            btnRecSwitch.addEventListener('click', () => {
                if (this.openRecordModal) this.openRecordModal(true);
            });
        }

        const btnLocate = document.getElementById('btnStudioLocateAll');
        if (btnLocate) {
            btnLocate.addEventListener('click', () => {
                const fids = this.state.selectedFixtures.length > 0
                    ? this.state.selectedFixtures
                    : (this.state.patchData || []).map(f => f.id);
                fids.forEach(fid => {
                    window.API.wsSend({ type: 'locate', fixture_id: fid });
                });
                window.API.showToast(`✨ Located ${fids.length} fixture(s) at 100% white`, 'info');
            });
        }

        const btnClearOverrides = document.getElementById('btnStudioClearOverrides');
        if (btnClearOverrides) {
            btnClearOverrides.addEventListener('click', () => {
                window.API.wsSend({ type: 'programmer_clear' });
                window.API.showToast('🧹 Manual overrides released', 'info');
            });
        }

        const rEl = document.getElementById('studioSlR');
        const gEl = document.getElementById('studioSlG');
        const bEl = document.getElementById('studioSlB');
        const wEl = document.getElementById('studioSlW');
        const wwEl = document.getElementById('studioSlWW');
        const cwEl = document.getElementById('studioSlCW');

        const syncStudioSlidersDisplay = () => {
            const vr = document.getElementById('studioVR'); if (vr && rEl) vr.textContent = rEl.value;
            const vg = document.getElementById('studioVG'); if (vg && gEl) vg.textContent = gEl.value;
            const vb = document.getElementById('studioVB'); if (vb && bEl) vb.textContent = bEl.value;
            const vw = document.getElementById('studioVW'); if (vw && wEl) vw.textContent = wEl.value;
            const vww = document.getElementById('studioVWW'); if (vww && wwEl) vww.textContent = wwEl.value;
            const vcw = document.getElementById('studioVCW'); if (vcw && cwEl) vcw.textContent = cwEl.value;
        };

        const updateStudioColor = (attrsOverride = null) => {
            syncStudioSlidersDisplay();
            const r = parseInt(rEl?.value || 0);
            const g = parseInt(gEl?.value || 0);
            const b = parseInt(bEl?.value || 0);
            const w = parseInt(wEl?.value || 0);
            const ww = parseInt(wwEl?.value || 0);
            const attrs = attrsOverride || { red: r, green: g, blue: b, white: w, amber: ww };
            this.sendProgrammerAttributes(attrs);
        };

        if (rEl) rEl.addEventListener('input', () => { syncStudioSlidersDisplay(); this.sendProgrammerAttributes({ red: parseInt(rEl.value) }); });
        if (gEl) gEl.addEventListener('input', () => { syncStudioSlidersDisplay(); this.sendProgrammerAttributes({ green: parseInt(gEl.value) }); });
        if (bEl) bEl.addEventListener('input', () => { syncStudioSlidersDisplay(); this.sendProgrammerAttributes({ blue: parseInt(bEl.value) }); });
        if (wEl) wEl.addEventListener('input', () => { syncStudioSlidersDisplay(); this.sendProgrammerAttributes({ white: parseInt(wEl.value) }); });
        if (wwEl) wwEl.addEventListener('input', () => { syncStudioSlidersDisplay(); this.sendProgrammerAttributes({ amber: parseInt(wwEl.value) }); });
        if (cwEl) cwEl.addEventListener('input', () => { syncStudioSlidersDisplay(); this.sendProgrammerAttributes({ white: parseInt(cwEl.value) }); });

        // Studio Color Wheel Canvas
        const studioCwCanvas = document.getElementById('studioColorWheel');
        if (studioCwCanvas) {
            const sCtx = studioCwCanvas.getContext('2d');
            const sw = studioCwCanvas.width;
            const sh = studioCwCanvas.height;
            const sRad = sw / 2;
            const hsvToRgb = (h, s, v) => {
                const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
                let r, g, b;
                switch (i % 6) {
                    case 0: r = v; g = t; b = p; break; case 1: r = q; g = v; b = p; break;
                    case 2: r = p; g = v; b = t; break; case 3: r = p; g = q; b = v; break;
                    case 4: r = t; g = p; b = v; break; case 5: r = v; g = p; b = q; break;
                }
                return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
            };
            const imgData = sCtx.createImageData(sw, sh);
            for (let y = 0; y < sh; y++) {
                for (let x = 0; x < sw; x++) {
                    const dx = x - sRad, dy = y - sRad, d = Math.sqrt(dx * dx + dy * dy);
                    if (d <= sRad) {
                        let ang = Math.atan2(dy, dx);
                        if (ang < 0) ang += 2 * Math.PI;
                        const rgb = hsvToRgb(ang / (2 * Math.PI), d / sRad, 1);
                        const idx = (y * sw + x) * 4;
                        imgData.data[idx] = rgb.r; imgData.data[idx + 1] = rgb.g; imgData.data[idx + 2] = rgb.b; imgData.data[idx + 3] = 255;
                    }
                }
            }
            sCtx.putImageData(imgData, 0, 0);

            const pickStudioWheel = (e) => {
                const rect = studioCwCanvas.getBoundingClientRect();
                const cx = e.touches ? e.touches[0].clientX : e.clientX;
                const cy = e.touches ? e.touches[0].clientY : e.clientY;
                const dx = (cx - rect.left) - rect.width / 2;
                const dy = (cy - rect.top) - rect.height / 2;
                const d = Math.sqrt(dx * dx + dy * dy);
                if (d <= rect.width / 2) {
                    let ang = Math.atan2(dy, dx);
                    if (ang < 0) ang += 2 * Math.PI;
                    const rgb = hsvToRgb(ang / (2 * Math.PI), d / (rect.width / 2), 1);
                    if (rEl) rEl.value = rgb.r;
                    if (gEl) gEl.value = rgb.g;
                    if (bEl) bEl.value = rgb.b;
                    syncStudioSlidersDisplay();
                    this.sendProgrammerAttributes({ red: rgb.r, green: rgb.g, blue: rgb.b });
                }
            };
            const onMoveCW = (e) => { e.preventDefault(); pickStudioWheel(e); };
            const onEndCW = () => {
                document.removeEventListener('mousemove', onMoveCW);
                document.removeEventListener('mouseup', onEndCW);
                document.removeEventListener('touchmove', onMoveCW);
                document.removeEventListener('touchend', onEndCW);
            };
            const onStartCW = (e) => {
                e.preventDefault();
                pickStudioWheel(e);
                document.addEventListener('mousemove', onMoveCW);
                document.addEventListener('mouseup', onEndCW);
                document.addEventListener('touchmove', onMoveCW, { passive: false });
                document.addEventListener('touchend', onEndCW);
            };
            studioCwCanvas.addEventListener('mousedown', onStartCW);
            studioCwCanvas.addEventListener('touchstart', onStartCW, { passive: false });
        }

        // Studio XY Pad
        const studioXyPad = document.getElementById('studioXyPad');
        const studioXyCursor = document.getElementById('studioXyCursor');
        if (studioXyPad && studioXyCursor) {
            studioXyCursor.style.left = '50%';
            studioXyCursor.style.top = '50%';
            const updateStudioXY = (e) => {
                const rect = studioXyPad.getBoundingClientRect();
                const cx = e.touches ? e.touches[0].clientX : e.clientX;
                const cy = e.touches ? e.touches[0].clientY : e.clientY;
                const px = Math.max(0, Math.min(1, (cx - rect.left) / rect.width));
                const py = Math.max(0, Math.min(1, (cy - rect.top) / rect.height));
                const pan16 = Math.round(px * 65535);
                const tilt16 = Math.round(py * 65535);
                studioXyCursor.style.left = `${px * 100}%`;
                studioXyCursor.style.top = `${py * 100}%`;
                const pv = document.getElementById('studioPanVal'); if (pv) pv.textContent = pan16;
                const tv = document.getElementById('studioTiltVal'); if (tv) tv.textContent = tilt16;
                this.sendProgrammerAttributes({ pan: pan16, tilt: tilt16 });
            };
            const onMoveXY = (e) => { e.preventDefault(); updateStudioXY(e); };
            const onEndXY = () => {
                document.removeEventListener('mousemove', onMoveXY);
                document.removeEventListener('mouseup', onEndXY);
                document.removeEventListener('touchmove', onMoveXY);
                document.removeEventListener('touchend', onEndXY);
            };
            const onStartXY = (e) => {
                e.preventDefault();
                updateStudioXY(e);
                document.addEventListener('mousemove', onMoveXY);
                document.addEventListener('mouseup', onEndXY);
                document.addEventListener('touchmove', onMoveXY, { passive: false });
                document.addEventListener('touchend', onEndXY);
            };
            studioXyPad.addEventListener('mousedown', onStartXY);
            studioXyPad.addEventListener('touchstart', onStartXY, { passive: false });
        }

        // Studio Beam & Optics Controls
        const stDim = document.getElementById('studioSlDimmer');
        const stDimV = document.getElementById('studioVDimmer');
        const stSht = document.getElementById('studioSlShutter');
        const stShtV = document.getElementById('studioVShutter');
        const stGobo = document.getElementById('studioGoboSelect');
        const stPrism = document.getElementById('studioPrismBtn');

        if (stDim) stDim.addEventListener('input', () => {
            if (stDimV) stDimV.textContent = stDim.value;
            this.sendProgrammerAttributes({ dimmer: parseInt(stDim.value, 10) });
        });
        if (stSht) stSht.addEventListener('input', () => {
            if (stShtV) stShtV.textContent = stSht.value;
            this.sendProgrammerAttributes({ shutter: parseInt(stSht.value, 10) });
        });
        if (stGobo) stGobo.addEventListener('change', () => {
            this.sendProgrammerAttributes({ gobo: parseInt(stGobo.value, 10) });
        });
        if (stPrism) stPrism.addEventListener('click', () => {
            this.state.prismActive = !this.state.prismActive;
            stPrism.classList.toggle('active', this.state.prismActive);
            stPrism.textContent = this.state.prismActive ? 'Prism ON' : 'Prism OFF';
            this.sendProgrammerAttributes({ prism: this.state.prismActive ? 255 : 0 });
        });

        const btnWarm = document.getElementById('studioBtnWarm');
        const btnBoth = document.getElementById('studioBtnBoth');
        const btnCool = document.getElementById('studioBtnCool');

        if (btnWarm) btnWarm.addEventListener('click', () => {
            if (wwEl) wwEl.value = 255;
            if (wEl) wEl.value = 0;
            if (cwEl) cwEl.value = 0;
            updateStudioColor({ amber: 255, white: 0 });
        });
        if (btnBoth) btnBoth.addEventListener('click', () => {
            if (wwEl) wwEl.value = 255;
            if (wEl) wEl.value = 255;
            if (cwEl) cwEl.value = 255;
            updateStudioColor({ amber: 255, white: 255 });
        });
        if (btnCool) btnCool.addEventListener('click', () => {
            if (wwEl) wwEl.value = 0;
            if (wEl) wEl.value = 255;
            if (cwEl) cwEl.value = 255;
            updateStudioColor({ amber: 0, white: 255 });
        });

        const paletteContainer = document.getElementById('studioPaletteGrid');
        if (paletteContainer) {
            const swatches = [
                { name: 'Warm White', color: '#ffe0b2' },
                { name: 'Cool White', color: '#f0f8ff' },
                { name: 'Gold Amber', color: '#ffaa00' },
                { name: 'Neon Cyan', color: '#00f3ff' },
                { name: 'Royal Blue', color: '#0055ff' },
                { name: 'Fire Red', color: '#ff2222' },
                { name: 'Electric Pink', color: '#ff007f' },
                { name: 'Lime Green', color: '#39ff14' },
                { name: 'Violet', color: '#8a2be2' },
                { name: 'Blackout', color: '#000000' }
            ];
            paletteContainer.innerHTML = '';
            swatches.forEach(sw => {
                const sBtn = document.createElement('button');
                sBtn.type = 'button';
                sBtn.className = 'palette-swatch';
                sBtn.style.backgroundColor = sw.color;
                sBtn.title = sw.name;
                sBtn.addEventListener('click', () => {
                    const rgb = this.hexToRgb(sw.color).split(',').map(n => parseInt(n.trim()));
                    if (rEl) rEl.value = rgb[0] || 0;
                    if (gEl) gEl.value = rgb[1] || 0;
                    if (bEl) bEl.value = rgb[2] || 0;
                    syncStudioSlidersDisplay();
                    this.sendProgrammerAttributes({ red: rgb[0] || 0, green: rgb[1] || 0, blue: rgb[2] || 0 });
                });
                paletteContainer.appendChild(sBtn);
            });
        }

        const posPresets = document.getElementById('studioPosPresets');
        if (posPresets) {
            posPresets.querySelectorAll('.pos-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const posKey = btn.dataset.pos;
                    const coords = {
                        center: { pan: 32768, tilt: 32768 },
                        fan_wide: { pan: 20000, tilt: 40000 },
                        sky: { pan: 32768, tilt: 55000 },
                        crowd: { pan: 32768, tilt: 15000 },
                        cross: { pan: 24000, tilt: 30000 },
                        straight_down: { pan: 32768, tilt: 0 }
                    }[posKey] || { pan: 32768, tilt: 32768 };

                    this.sendProgrammerAttributes({ pan: coords.pan, tilt: coords.tilt });

                    const pv = document.getElementById('studioPanVal'); if (pv) pv.textContent = coords.pan;
                    const tv = document.getElementById('studioTiltVal'); if (tv) tv.textContent = coords.tilt;
                    window.API.showToast(`🎯 Movers focused to ${btn.textContent}`, 'info');
                });
            });
        }
    },

    syncStudioSelections() {
        const badge = document.getElementById('studioSelCountBadge');
        if (badge) {
            badge.textContent = `${this.state.selectedFixtures.length} Selected`;
        }
        document.querySelectorAll('.studio-chip').forEach(chip => {
            const fid = chip.dataset.fid;
            chip.classList.toggle('selected', this.state.selectedFixtures.includes(fid));
        });
        document.querySelectorAll('.studio-fix-card').forEach(card => {
            const fid = card.dataset.fid;
            card.classList.toggle('selected', this.state.selectedFixtures.includes(fid));
        });
    },

    renderStudioWorkspace() {
        const groupContainer = document.getElementById('studioGroupList');
        const fixContainer = document.getElementById('studioFixtureList');
        const matrixGrid = document.getElementById('studioMatrixGrid');
        const fixtures = this.state.patchData || [];
        const groups = this.state.groupsData || [];

        if (groupContainer) {
            groupContainer.innerHTML = '';
            groups.forEach(g => {
                const chip = document.createElement('div');
                chip.className = 'studio-chip';
                chip.innerHTML = `<span>👥 ${g.name}</span><span style="font-size:0.7rem; color:var(--text-muted)">${(g.fixture_ids || []).length} fixtures</span>`;
                chip.addEventListener('click', () => {
                    this.state.selectedFixtures = [...(g.fixture_ids || [])];
                    this.syncStudioSelections();
                });
                groupContainer.appendChild(chip);
            });
        }

        if (fixContainer) {
            fixContainer.innerHTML = '';
            fixtures.forEach(f => {
                const chip = document.createElement('div');
                chip.className = 'studio-chip' + (this.state.selectedFixtures.includes(f.id) ? ' selected' : '');
                chip.dataset.fid = f.id;
                chip.innerHTML = `<span>💡 ${f.name}</span><span style="font-size:0.68rem; font-family:monospace; color:var(--accent-blue)">Ch.${f.start_address}</span>`;
                chip.addEventListener('click', () => {
                    if (this.state.selectedFixtures.includes(f.id)) {
                        this.state.selectedFixtures = this.state.selectedFixtures.filter(id => id !== f.id);
                    } else {
                        this.state.selectedFixtures.push(f.id);
                    }
                    this.syncStudioSelections();
                });
                fixContainer.appendChild(chip);
            });
        }

        if (matrixGrid) {
            matrixGrid.innerHTML = '';
            fixtures.forEach(f => {
                const card = document.createElement('div');
                card.className = 'studio-fix-card' + (this.state.selectedFixtures.includes(f.id) ? ' selected' : '');
                card.dataset.fid = f.id;

                const channels = f.channels || f.profile?.channels || f.profile_data?.channels || [];
                const hasPanTilt = channels.some(c => ['pan', 'tilt'].includes((c.type || '').toLowerCase()));

                card.innerHTML = `
                    <div class="studio-fix-header">
                        <span class="studio-fix-name">${f.name}</span>
                        <span class="studio-fix-swatch" id="studioSwatch_${f.id}"></span>
                    </div>
                    <div style="font-size:0.7rem; color:var(--text-muted); font-family:monospace">
                        DMX Ch.${f.start_address} · ${f.profile_name || 'Generic'}
                    </div>
                    <div class="studio-fix-body">
                        <div class="studio-meter-row">
                            <span style="width:28px">DIM</span>
                            <div class="studio-meter-bar"><div class="studio-meter-fill" id="studioDimFill_${f.id}" style="width:0%"></div></div>
                            <span id="studioDimVal_${f.id}">0%</span>
                        </div>
                        ${hasPanTilt ? `
                        <div style="font-size:0.7rem; color:var(--text-muted); font-family:monospace; display:flex; justify-content:space-between">
                            <span>Pan: <span id="studioPanVal_${f.id}">50%</span></span><span>Tilt: <span id="studioTiltVal_${f.id}">50%</span></span>
                        </div>` : ''}
                    </div>
                    <div class="studio-fix-actions">
                        <button type="button" class="btn-sm-action studio-locate-btn" style="flex:1; font-size:0.68rem; color:var(--accent-yellow); border-color:rgba(210,153,34,0.3)">Locate</button>
                    </div>
                `;

                card.addEventListener('click', (e) => {
                    if (e.target.closest('.studio-locate-btn')) return;
                    if (this.state.selectedFixtures.includes(f.id)) {
                        this.state.selectedFixtures = this.state.selectedFixtures.filter(id => id !== f.id);
                    } else {
                        this.state.selectedFixtures.push(f.id);
                    }
                    this.syncStudioSelections();
                });

                const locateBtn = card.querySelector('.studio-locate-btn');
                if (locateBtn) {
                    locateBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        window.API.wsSend({ type: 'locate', fixture_id: f.id });
                    });
                }

                matrixGrid.appendChild(card);
            });
        }

        this.syncStudioSelections();
    },

    initServiceMoods() {
        const moodGroup = document.getElementById('moodButtonsGroup');
        const btnConfig = document.getElementById('btnConfigureMoods');
        const modal = document.getElementById('customizeMoodsModal');
        const slotsContainer = document.getElementById('moodSlotsConfigContainer');
        const btnSave = document.getElementById('btnSaveMoodsConfig');
        const btnReset = document.getElementById('btnResetDefaultMoods');

        const defaultMoods = [
            { id: 'welcome', label: 'Walk-In / Welcome', icon: '🌅', page: '_ALL', scene: 'pre_service', color: '#ffaa00' },
            { id: 'praise', label: 'High Praise', icon: '🎸', page: '_ALL', scene: 'praise', color: '#bc8cff' },
            { id: 'worship', label: 'Deep Worship', icon: '🕊️', page: '_ALL', scene: 'worship', color: '#00f3ff' },
            { id: 'sermon', label: 'Sermon / Preach', icon: '📖', page: '_ALL', scene: 'preaching', color: '#ffe0b2' },
            { id: 'house', label: 'Full House / End', icon: '💡', page: '_ALL', scene: 'sunday_classic_wash', color: '#3fb950' }
        ];

        const getMoods = () => {
            try {
                const stored = localStorage.getItem('radiance_service_moods');
                if (stored) return JSON.parse(stored);
            } catch (err) {}
            return defaultMoods;
        };

        const renderMoodButtons = () => {
            if (!moodGroup) return;
            moodGroup.innerHTML = '';
            const moods = getMoods();

            moods.forEach(mood => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'mood-btn';
                btn.dataset.mood = mood.id;
                btn.dataset.page = mood.page;
                btn.dataset.scene = mood.scene;
                btn.style.setProperty('--mood-color', mood.color || '#58a6ff');
                btn.innerHTML = `<span class="mood-icon">${mood.icon || '✨'}</span><span class="mood-label">${mood.label}</span>`;
                btn.title = `Trigger "${mood.label}" [Page: ${mood.page}, Scene: ${mood.scene}]`;

                btn.addEventListener('click', () => {
                    const isCurrentlyActive = btn.classList.contains('active');
                    if (isCurrentlyActive) {
                        btn.classList.remove('active');
                        window.API.wsSend({ type: 'scene_deactivate', page: mood.page, name: mood.scene, fade_time: 2.0 });
                        window.API.showToast(`Mood "${mood.label}" released (OFF)`, 'info');
                    } else {
                        moodGroup.querySelectorAll('.mood-btn').forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                        window.API.wsSend({ type: 'scene', page: mood.page, name: mood.scene, fade_time: 2.0 });
                        window.API.showToast(`Church Mood "${mood.label}" LIVE`, 'success');
                    }
                });

                moodGroup.appendChild(btn);
            });
        };

        if (btnConfig && modal) {
            btnConfig.addEventListener('click', async () => {
                let presetsData = {};
                try {
                    presetsData = await window.API.get('/api/presets');
                } catch (err) {
                    presetsData = {};
                }

                const pages = presetsData.pages || {};
                const moods = getMoods();

                if (slotsContainer) {
                    slotsContainer.innerHTML = '';
                    moods.forEach((mood) => {
                        const row = document.createElement('div');
                        row.className = 'mood-config-row';
                        row.style.cssText = 'background:var(--bg-secondary); border:1px solid var(--border-primary); border-radius:8px; padding:10px; display:flex; flex-direction:column; gap:6px;';

                        let pageOptionsHtml = '';
                        Object.keys(pages).forEach(pKey => {
                            const pLabel = pages[pKey].label || pKey;
                            pageOptionsHtml += `<option value="${pKey}" ${pKey === mood.page ? 'selected' : ''}>${pLabel}</option>`;
                        });

                        const activePage = pages[mood.page] || pages[Object.keys(pages)[0]] || { scenes: {} };
                        let sceneOptionsHtml = '';
                        Object.keys(activePage.scenes || {}).forEach(sKey => {
                            const s = activePage.scenes[sKey];
                            sceneOptionsHtml += `<option value="${sKey}" ${sKey === mood.scene ? 'selected' : ''}>${s.label || sKey}</option>`;
                        });

                        row.innerHTML = `
                            <div style="display:flex; justify-content:space-between; align-items:center">
                                <div style="display:flex; align-items:center; gap:6px; font-weight:700; font-size:0.82rem; color:var(--text-primary)">
                                    <input type="text" class="form-input mood-icon-input" value="${mood.icon}" style="width:38px; text-align:center; padding:4px">
                                    <input type="text" class="form-input mood-label-input" value="${mood.label}" style="width:170px; padding:4px 8px">
                                </div>
                                <input type="color" class="mood-color-input" value="${mood.color || '#58a6ff'}" style="width:32px; height:28px; border:none; border-radius:4px; background:none; cursor:pointer">
                            </div>
                            <div style="display:flex; gap:8px; align-items:center; margin-top:4px">
                                <div style="flex:1">
                                    <label style="font-size:0.68rem; color:var(--text-muted); display:block; margin-bottom:2px">Target Page:</label>
                                    <select class="form-select mood-page-select" style="padding:4px 8px; font-size:0.75rem">${pageOptionsHtml}</select>
                                </div>
                                <div style="flex:1">
                                    <label style="font-size:0.68rem; color:var(--text-muted); display:block; margin-bottom:2px">Linked Scene Look:</label>
                                    <select class="form-select mood-scene-select" style="padding:4px 8px; font-size:0.75rem">${sceneOptionsHtml}</select>
                                </div>
                            </div>
                        `;

                        const pSelect = row.querySelector('.mood-page-select');
                        const sSelect = row.querySelector('.mood-scene-select');
                        pSelect.addEventListener('change', () => {
                            const selectedPageKey = pSelect.value;
                            const targetPage = pages[selectedPageKey] || { scenes: {} };
                            let updatedScenes = '';
                            Object.keys(targetPage.scenes || {}).forEach(sk => {
                                updatedScenes += `<option value="${sk}">${targetPage.scenes[sk].label || sk}</option>`;
                            });
                            sSelect.innerHTML = updatedScenes;
                        });

                        row.dataset.slotId = mood.id;
                        slotsContainer.appendChild(row);
                    });
                }

                modal.classList.add('show');
            });
        }

        if (btnSave && modal) {
            btnSave.addEventListener('click', () => {
                const rows = slotsContainer.querySelectorAll('.mood-config-row');
                const updatedMoods = [];
                rows.forEach(r => {
                    updatedMoods.push({
                        id: r.dataset.slotId,
                        icon: r.querySelector('.mood-icon-input').value.trim() || '✨',
                        label: r.querySelector('.mood-label-input').value.trim() || 'Custom Mood',
                        color: r.querySelector('.mood-color-input').value,
                        page: r.querySelector('.mood-page-select').value,
                        scene: r.querySelector('.mood-scene-select').value
                    });
                });
                localStorage.setItem('radiance_service_moods', JSON.stringify(updatedMoods));
                renderMoodButtons();
                modal.classList.remove('show');
                window.API.showToast('✅ Church Service Moods updated & saved!', 'success');
            });
        }

        if (btnReset && modal) {
            btnReset.addEventListener('click', () => {
                if (confirm('Reset Church Service Moods to standard factory defaults?')) {
                    localStorage.removeItem('radiance_service_moods');
                    renderMoodButtons();
                    modal.classList.remove('show');
                    window.API.showToast('Church Service Moods reset to defaults', 'info');
                }
            });
        }

        modal?.querySelectorAll('.modal-close').forEach(b => {
            b.addEventListener('click', () => modal.classList.remove('show'));
        });

        renderMoodButtons();
    },

    openQuickSpeedPopover(e, pageKey, sceneName, scene, fadeBadge) {
        const existing = document.getElementById('quickSpeedPopover');
        if (existing) existing.remove();

        const popover = document.createElement('div');
        popover.id = 'quickSpeedPopover';
        popover.className = 'speed-popover';

        const rect = fadeBadge.getBoundingClientRect();
        popover.style.top = `${window.scrollY + rect.bottom + 6}px`;
        popover.style.left = `${Math.max(10, Math.min(window.innerWidth - 240, window.scrollX + rect.left - 60))}px`;

        popover.innerHTML = `
            <div class="speed-popover-header">
                <span>⏱️ Set Speed: ${scene.label || sceneName}</span>
                <button type="button" class="speed-popover-close">&times;</button>
            </div>
            <div style="font-size:0.68rem; color:var(--text-muted)">Quick Presets:</div>
            <div class="speed-popover-grid">
                <button type="button" class="speed-popover-btn" data-spd="0">0s Cut</button>
                <button type="button" class="speed-popover-btn" data-spd="0.5">0.5s</button>
                <button type="button" class="speed-popover-btn" data-spd="1.0">1.0s</button>
                <button type="button" class="speed-popover-btn" data-spd="1.5">1.5s</button>
                <button type="button" class="speed-popover-btn" data-spd="2.0">2.0s</button>
                <button type="button" class="speed-popover-btn" data-spd="3.0">3.0s</button>
                <button type="button" class="speed-popover-btn" data-spd="4.0">4.0s</button>
                <button type="button" class="speed-popover-btn" data-spd="5.0">5.0s</button>
            </div>
            <div class="speed-popover-custom">
                <input type="number" step="0.1" min="0" max="60" class="speed-popover-input" value="${(scene.fade_time !== undefined ? scene.fade_time : 2.0).toFixed(1)}">
                <span style="font-size:0.75rem; color:var(--text-muted)">sec</span>
                <button type="button" class="speed-popover-save">✓ Save</button>
            </div>
        `;

        document.body.appendChild(popover);

        const closePopover = () => {
            popover.remove();
            document.removeEventListener('click', onDocClick);
            document.removeEventListener('keydown', onKeyDown);
        };

        const onDocClick = (evt) => {
            if (!popover.contains(evt.target) && evt.target !== fadeBadge) {
                closePopover();
            }
        };

        const onKeyDown = (evt) => {
            if (evt.key === 'Escape') closePopover();
        };

        setTimeout(() => {
            document.addEventListener('click', onDocClick);
            document.addEventListener('keydown', onKeyDown);
        }, 10);

        popover.querySelector('.speed-popover-close').addEventListener('click', closePopover);

        const saveSpeed = async (val) => {
            const num = Math.max(0, Math.min(60, parseFloat(val) || 0));
            scene.fade_time = num;
            fadeBadge.textContent = '⏱️ ' + num.toFixed(1) + 's';
            closePopover();

            await window.API.post('/api/presets/scene/update', {
                page: pageKey,
                scene_id: sceneName,
                label: scene.label || sceneName,
                color: scene.color || '#58a6ff',
                fade_time: num,
                is_switch: false,
                overwrite_look: false
            });
            window.API.showToast(`Scene "${scene.label || sceneName}" speed saved to ${num.toFixed(1)}s`, 'success');
        };

        popover.querySelectorAll('.speed-popover-btn').forEach(b => {
            b.addEventListener('click', () => saveSpeed(b.dataset.spd));
        });

        const numInput = popover.querySelector('.speed-popover-input');
        const saveBtn = popover.querySelector('.speed-popover-save');

        saveBtn.addEventListener('click', () => saveSpeed(numInput.value));
        numInput.addEventListener('keydown', (evt) => {
            if (evt.key === 'Enter') saveSpeed(numInput.value);
        });
        numInput.focus();
        numInput.select();
    },

    initSpeedFader() {
        const track = document.getElementById('speedTrack');
        const thumb = document.getElementById('speedThumb');
        const valLabel = document.getElementById('speedValue');
        if (!track || !thumb) return;

        const maxTravel = 180 - 28; // 152px
        const minBpm = 5, maxBpm = 240;
        const initY = (1 - ((this.state.speedBpm - minBpm) / (maxBpm - minBpm))) * maxTravel;
        thumb.style.top = `${Math.max(0, Math.min(maxTravel, initY))}px`;
        if (valLabel) valLabel.textContent = Math.round(this.state.speedBpm) + ' BPM';

        const updateFader = (clientY) => {
            const rect = track.getBoundingClientRect();
            let y = clientY - rect.top - 14;
            y = Math.max(0, Math.min(maxTravel, y));
            const percent = 1 - (y / maxTravel);
            this.state.speedBpm = minBpm + (percent * (maxBpm - minBpm));
            thumb.style.top = `${y}px`;
            const bpmVal = Math.round(this.state.speedBpm);
            if (valLabel) valLabel.textContent = bpmVal + ' BPM';

            this.throttle('speed_fader', 30, () => {
                window.API.wsSend({ type: 'fx_speed', value: bpmVal });
            });
        };

        const onMove = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
        };
        const onEnd = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };
        const onStart = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
        };

        track.addEventListener('mousedown', onStart);
        track.addEventListener('touchstart', onStart, { passive: false });
    },

    initFXSizeFader() {
        const track = document.getElementById('fxSizeTrack');
        const thumb = document.getElementById('fxSizeThumb');
        const valLabel = document.getElementById('fxSizeValue');
        if (!track || !thumb) return;

        const maxTravel = 180 - 28; // 152px
        const initY = (1 - (this.state.fxSize / 100.0)) * maxTravel;
        thumb.style.top = `${Math.max(0, Math.min(maxTravel, initY))}px`;
        if (valLabel) valLabel.textContent = Math.round(this.state.fxSize) + '%';

        const updateFader = (clientY) => {
            const rect = track.getBoundingClientRect();
            let y = clientY - rect.top - 14;
            y = Math.max(0, Math.min(maxTravel, y));
            const percent = 1 - (y / maxTravel);
            this.state.fxSize = Math.round(percent * 100);
            thumb.style.top = `${y}px`;
            if (valLabel) valLabel.textContent = this.state.fxSize + '%';

            this.throttle('fx_size_fader', 30, () => {
                window.API.wsSend({ type: 'fx_size', value: this.state.fxSize });
            });
        };

        const onMove = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
        };
        const onEnd = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };
        const onStart = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
        };

        track.addEventListener('mousedown', onStart);
        track.addEventListener('touchstart', onStart, { passive: false });
    },

    initStrobeMasterFader() {
        const track = document.getElementById('strobeTrack');
        const thumb = document.getElementById('strobeThumb');
        const valLabel = document.getElementById('strobeValue');
        if (!track || !thumb) return;

        const maxTravel = 180 - 28; // 152px
        const initY = (1 - (this.state.strobeMaster / 255.0)) * maxTravel;
        thumb.style.top = `${Math.max(0, Math.min(maxTravel, initY))}px`;
        const initialHz = (0.5 + (this.state.strobeMaster / 255.0) * 19.5).toFixed(1);
        if (valLabel) valLabel.textContent = this.state.strobeMaster === 0 ? 'OFF' : `${initialHz} Hz`;

        const updateFader = (clientY) => {
            const rect = track.getBoundingClientRect();
            let y = clientY - rect.top - 14;
            y = Math.max(0, Math.min(maxTravel, y));
            const percent = 1 - (y / maxTravel);
            this.state.strobeMaster = Math.round(percent * 255);
            thumb.style.top = `${y}px`;
            const hz = (0.5 + (this.state.strobeMaster / 255.0) * 19.5).toFixed(1);
            if (valLabel) valLabel.textContent = this.state.strobeMaster === 0 ? 'OFF' : `${hz} Hz`;

            this.throttle('strobe_fader', 30, () => {
                window.API.wsSend({ type: 'strobe_master', value: this.state.strobeMaster });
            });
        };

        const onMove = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
        };
        const onEnd = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };
        const onStart = (e) => {
            e.preventDefault();
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateFader(clientY);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
        };

        track.addEventListener('mousedown', onStart);
        track.addEventListener('touchstart', onStart, { passive: false });
    },

    sendProgrammerAttributes(attributes) {
        if (!this.state.selectedFixtures.length) {
            const allFixtures = (this.state.patchData || []).map(f => f.id);
            if (allFixtures.length > 0) {
                this.state.selectedFixtures = [...allFixtures];
                this.updateSelectionUI();
                this.updateColorGroupPillsUI();
                window.API.showToast(`Auto-targeted all ${allFixtures.length} fixtures`, 'info');
            } else {
                window.API.showToast('Please patch fixtures first!', 'info');
                return;
            }
        }
        this.throttle('prog_batch', 25, () => {
            window.API.wsSend({
                action: 'set_fixture_attributes',
                fixture_ids: this.state.selectedFixtures,
                attributes: attributes
            });
        });
    },

    initDirectControls() {
        const pDim = document.getElementById('slParDimmer');
        const pStr = document.getElementById('slParStrobe');
        const vDim = document.getElementById('vParDimmer');
        const vStr = document.getElementById('vParStrobe');

        if (pDim) {
            pDim.addEventListener('input', (e) => {
                if (vDim) vDim.textContent = e.target.value;
                this.sendProgrammerAttributes({ dimmer: parseInt(e.target.value) });
            });
        }
        if (pStr) {
            pStr.addEventListener('input', (e) => {
                const rawVal = parseInt(e.target.value);
                if (vStr) {
                    if (rawVal === 0) {
                        vStr.textContent = '0';
                    } else {
                        const hz = (0.5 + (rawVal / 255.0) * 19.5).toFixed(1);
                        vStr.textContent = `${hz}Hz`;
                    }
                }
                this.sendProgrammerAttributes({ strobe: rawVal, shutter: rawVal });
            });
        }

        const pWW = document.getElementById('slParWW');
        const vWW = document.getElementById('vParWW');
        const pCW = document.getElementById('slParCW');
        const vCW = document.getElementById('vParCW');

        const ensureParDimmerOpen = () => {
            if (pDim && parseInt(pDim.value) === 0) {
                pDim.value = 255;
                if (vDim) vDim.textContent = 255;
            }
        };

        if (pWW) {
            pWW.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vWW) vWW.textContent = val;
                const slWW = document.getElementById('slWW');
                const vlWW = document.getElementById('vWW');
                if (slWW) slWW.value = val;
                if (vlWW) vlWW.textContent = val;
                ensureParDimmerOpen();
                this.sendProgrammerAttributes({ amber: val });
            });
        }
        if (pCW) {
            pCW.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vCW) vCW.textContent = val;
                const slCW = document.getElementById('slCW');
                const vlCW = document.getElementById('vCW');
                if (slCW) slCW.value = val;
                if (vlCW) vlCW.textContent = val;
                ensureParDimmerOpen();
                this.sendProgrammerAttributes({ white: val });
            });
        }

        const setParCct = (wwVal, cwVal) => {
            ensureParDimmerOpen();
            if (pWW) pWW.value = wwVal;
            if (vWW) vWW.textContent = wwVal;
            if (pCW) pCW.value = cwVal;
            if (vCW) vCW.textContent = cwVal;
            const slWW = document.getElementById('slWW');
            const vlWW = document.getElementById('vWW');
            const slCW = document.getElementById('slCW');
            const vlCW = document.getElementById('vCW');
            if (slWW) slWW.value = wwVal;
            if (vlWW) vlWW.textContent = wwVal;
            if (slCW) slCW.value = cwVal;
            if (vlCW) vlCW.textContent = cwVal;
            this.sendProgrammerAttributes({ amber: wwVal, white: cwVal });
        };

        const btnParWarm = document.getElementById('btnParCctWarm');
        const btnParBoth = document.getElementById('btnParCctBoth');
        const btnParCool = document.getElementById('btnParCctCool');
        if (btnParWarm) btnParWarm.addEventListener('click', () => setParCct(255, 0));
        if (btnParBoth) btnParBoth.addEventListener('click', () => setParCct(255, 255));
        if (btnParCool) btnParCool.addEventListener('click', () => setParCct(0, 255));

        const mDim = document.getElementById('slMhDimmer');
        const mSht = document.getElementById('slMhShutter');
        const vmDim = document.getElementById('vMhDimmer');
        const vmSht = document.getElementById('vMhShutter');
        const mGobo = document.getElementById('mhGoboSelect');
        const mPrism = document.getElementById('mhPrismBtn');

        if (mDim) {
            mDim.addEventListener('input', (e) => {
                if (vmDim) vmDim.textContent = e.target.value;
                this.sendProgrammerAttributes({ dimmer: parseInt(e.target.value) });
            });
        }
        if (mSht) {
            mSht.addEventListener('input', (e) => {
                if (vmSht) vmSht.textContent = e.target.value;
                this.sendProgrammerAttributes({ shutter: parseInt(e.target.value) });
            });
        }
        if (mGobo) {
            mGobo.addEventListener('change', (e) => {
                this.sendProgrammerAttributes({ gobo: parseInt(e.target.value) });
            });
        }
        if (mPrism) {
            mPrism.addEventListener('click', () => {
                this.state.prismActive = !this.state.prismActive;
                mPrism.classList.toggle('active', this.state.prismActive);
                mPrism.textContent = this.state.prismActive ? 'Prism ON' : 'Prism OFF';
                this.sendProgrammerAttributes({ prism: this.state.prismActive ? 255 : 0 });
            });
        }
    },

    initProgrammerTabs() {
        const bar = document.getElementById('programmerTabBar');
        const panel = document.getElementById('rightPanel');
        if (!bar) return;

        const tabBtns = bar.querySelectorAll('.prog-tab-btn');
        const panes = {
            color: document.getElementById('progPaneColor'),
            position: document.getElementById('progPanePosition'),
            beam: document.getElementById('progPaneBeam'),
            fx: document.getElementById('progPaneFX')
        };

        const switchTab = (tabName) => {
            this.state.activeProgTab = tabName;
            tabBtns.forEach(btn => {
                btn.classList.toggle('active', btn.dataset.progTab === tabName);
            });

            if (tabName === 'all') {
                if (panel) panel.classList.add('show-all');
                Object.values(panes).forEach(p => { if (p) p.classList.add('active'); });
            } else {
                if (panel) panel.classList.remove('show-all');
                Object.entries(panes).forEach(([k, p]) => {
                    if (p) p.classList.toggle('active', k === tabName);
                });
            }
        };

        this.switchProgrammerTab = switchTab;

        tabBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                switchTab(btn.dataset.progTab);
            });
        });
    },

    initXYPad() {
        const pad = document.getElementById('xyPad');
        const cursor = document.getElementById('xyCursor');
        const panVal = document.getElementById('panVal');
        const tiltVal = document.getElementById('tiltVal');
        if (!pad || !cursor) return;

        cursor.style.left = '50%';
        cursor.style.top = '50%';
        if (panVal) panVal.textContent = '32768';
        if (tiltVal) tiltVal.textContent = '32768';

        const updateXY = (e) => {
            const rect = pad.getBoundingClientRect();
            let clientX = e.clientX, clientY = e.clientY;
            if (e.touches && e.touches.length > 0) {
                clientX = e.touches[0].clientX;
                clientY = e.touches[0].clientY;
            }
            let x = clientX - rect.left;
            let y = clientY - rect.top;
            x = Math.max(0, Math.min(rect.width, x));
            y = Math.max(0, Math.min(rect.height, y));
            
            const px = x / rect.width;
            const py = y / rect.height;
            
            this.state.pan = Math.round(px * 65535);
            this.state.tilt = Math.round(py * 65535);
            
            cursor.style.left = `${px * 100}%`;
            cursor.style.top = `${py * 100}%`;
            if (panVal) panVal.textContent = this.state.pan;
            if (tiltVal) tiltVal.textContent = this.state.tilt;

            this.sendProgrammerAttributes({ pan: this.state.pan, tilt: this.state.tilt });
        };

        const onMove = (e) => { e.preventDefault(); updateXY(e); };
        const onEnd = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };
        const onStart = (e) => {
            e.preventDefault();
            const clientX = e.touches ? e.touches[0].clientX : e.clientY;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            updateXY(e);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
        };

        pad.addEventListener('mousedown', onStart);
        pad.addEventListener('touchstart', onStart, { passive: false });
    },

    initColorWheel() {
        const canvas = document.getElementById('colorWheel');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const width = canvas.width;
        const height = canvas.height;
        const radius = width / 2;
        const cx = width / 2;
        const cy = height / 2;

        const hsvToRgb = (h, s, v) => {
            let r, g, b, i, f, p, q, t;
            i = Math.floor(h * 6);
            f = h * 6 - i;
            p = v * (1 - s);
            q = v * (1 - f * s);
            t = v * (1 - (1 - f) * s);
            switch (i % 6) {
                case 0: r = v, g = t, b = p; break;
                case 1: r = q, g = v, b = p; break;
                case 2: r = p, g = v, b = t; break;
                case 3: r = p, g = q, b = v; break;
                case 4: r = t, g = p, b = v; break;
                case 5: r = v, g = p, b = q; break;
            }
            return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
        };

        const imgData = ctx.createImageData(width, height);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const dx = x - cx;
                const dy = y - cy;
                const d = Math.sqrt(dx * dx + dy * dy);
                if (d <= radius) {
                    let angle = Math.atan2(dy, dx);
                    if (angle < 0) angle += 2 * Math.PI;
                    const hue = angle / (2 * Math.PI);
                    const sat = d / radius;
                    const rgb = hsvToRgb(hue, sat, 1);
                    const idx = (y * width + x) * 4;
                    imgData.data[idx] = rgb.r;
                    imgData.data[idx+1] = rgb.g;
                    imgData.data[idx+2] = rgb.b;
                    imgData.data[idx+3] = 255;
                }
            }
        }
        ctx.putImageData(imgData, 0, 0);

        const updateColor = (e) => {
            const rect = canvas.getBoundingClientRect();
            let clientX = e.clientX, clientY = e.clientY;
            if (e.touches && e.touches.length > 0) {
                clientX = e.touches[0].clientX;
                clientY = e.touches[0].clientY;
            }
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            const dx = x - (rect.width / 2);
            const dy = y - (rect.height / 2);
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d <= rect.width / 2) {
                let angle = Math.atan2(dy, dx);
                if (angle < 0) angle += 2 * Math.PI;
                const hue = angle / (2 * Math.PI);
                const sat = d / (rect.width / 2);
                const rgb = hsvToRgb(hue, sat, 1);
                
                const slR = document.getElementById('slR');
                const slG = document.getElementById('slG');
                const slB = document.getElementById('slB');
                if (slR) slR.value = rgb.r;
                if (slG) slG.value = rgb.g;
                if (slB) slB.value = rgb.b;
                
                this.updateColorValues();
                this.sendProgrammerAttributes({ red: rgb.r, green: rgb.g, blue: rgb.b });
            }
        };

        const onMove = (e) => { e.preventDefault(); updateColor(e); };
        const onEnd = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };
        const onStart = (e) => {
            e.preventDefault();
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
            updateColor(e);
        };

        canvas.addEventListener('mousedown', onStart);
        canvas.addEventListener('touchstart', onStart, { passive: false });
    },

    updateColorValues() {
        ['R', 'G', 'B', 'W', 'WW', 'CW'].forEach(c => {
            const sl = document.getElementById(`sl${c}`);
            const vl = document.getElementById(`v${c}`);
            if (sl && vl) vl.textContent = sl.value;
        });
    },

    renderColorGroupPills() {
        const container = document.getElementById('colorGroupPills');
        const statusLabel = document.getElementById('colorTargetStatus');
        if (!container) return;

        container.innerHTML = '';
        const groups = this.state.groupsData || [];
        const allFixtures = (this.state.patchData || []).map(f => f.id);

        const arraysEqual = (a, b) => {
            if (!a || !b) return false;
            if (a.length !== b.length) return false;
            const setA = new Set(a);
            return b.every(x => setA.has(x));
        };

        // 1. "All Fixtures" pill
        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = 'color-group-pill';
        allBtn.textContent = `All (${allFixtures.length})`;
        allBtn.dataset.target = 'ALL';
        if (allFixtures.length > 0 && arraysEqual(this.state.selectedFixtures, allFixtures)) {
            allBtn.classList.add('active');
        }

        allBtn.addEventListener('click', () => {
            this.state.selectedFixtures = [...allFixtures];
            this.state.activeGroupId = null;
            this.updateSelectionUI();
            this.updateColorGroupPillsUI();
            window.API.showToast(`Color Wheel targeting ALL fixtures (${allFixtures.length})`, 'info');
        });
        container.appendChild(allBtn);

        // 2. Individual group pills
        groups.forEach(g => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'color-group-pill';
            const memberCount = (g.fixture_ids || []).length;
            btn.innerHTML = `<span class="pill-dot" style="background:${g.color || '#58a6ff'}"></span>${g.name} (${memberCount})`;
            btn.dataset.groupId = g.id;

            if (memberCount > 0 && arraysEqual(this.state.selectedFixtures, g.fixture_ids)) {
                btn.classList.add('active');
            }

            btn.addEventListener('click', () => {
                if (memberCount === 0) {
                    window.API.showToast(`Group "${g.name}" has no fixtures assigned!`, 'warning');
                    return;
                }
                this.state.selectedFixtures = [...g.fixture_ids];
                this.state.activeGroupId = g.id;
                this.updateSelectionUI();
                this.updateColorGroupPillsUI();
                window.API.showToast(`Color Wheel targeting: ${g.name} (${memberCount} fixtures)`, 'info');
            });
            container.appendChild(btn);
        });

        this.updateColorGroupPillsUI();
    },

    updateColorGroupPillsUI() {
        const container = document.getElementById('colorGroupPills');
        const statusLabel = document.getElementById('colorTargetStatus');
        if (!container) return;

        const groups = this.state.groupsData || [];
        const allFixtures = (this.state.patchData || []).map(f => f.id);
        const sel = this.state.selectedFixtures || [];

        const arraysEqual = (a, b) => {
            if (!a || !b) return false;
            if (a.length !== b.length) return false;
            const setA = new Set(a);
            return b.every(x => setA.has(x));
        };

        let matched = false;
        container.querySelectorAll('.color-group-pill').forEach(btn => {
            btn.classList.remove('active');
            if (btn.dataset.target === 'ALL' && allFixtures.length > 0 && arraysEqual(sel, allFixtures)) {
                btn.classList.add('active');
                matched = true;
                if (statusLabel) {
                    statusLabel.textContent = `All Fixtures (${allFixtures.length})`;
                    statusLabel.style.color = 'var(--accent-blue)';
                }
            } else if (btn.dataset.groupId) {
                const grp = groups.find(g => g.id === btn.dataset.groupId);
                if (grp && grp.fixture_ids && grp.fixture_ids.length > 0 && arraysEqual(sel, grp.fixture_ids)) {
                    btn.classList.add('active');
                    matched = true;
                    if (statusLabel) {
                        statusLabel.textContent = `Group: ${grp.name} (${grp.fixture_ids.length})`;
                        statusLabel.style.color = grp.color || 'var(--accent-blue)';
                    }
                }
            }
        });

        if (!matched && statusLabel) {
            if (sel.length === 0) {
                statusLabel.textContent = 'None Selected (Tap a group)';
                statusLabel.style.color = 'var(--text-muted)';
            } else {
                statusLabel.textContent = `Custom (${sel.length} fixtures)`;
                statusLabel.style.color = 'var(--accent-yellow)';
            }
        }
    },

    initColorSliders() {
        const slR = document.getElementById('slR');
        const slG = document.getElementById('slG');
        const slB = document.getElementById('slB');
        const slW = document.getElementById('slW');
        const slWW = document.getElementById('slWW');
        const slCW = document.getElementById('slCW');

        const vR = document.getElementById('vR');
        const vG = document.getElementById('vG');
        const vB = document.getElementById('vB');
        const vW = document.getElementById('vW');
        const vWW = document.getElementById('vWW');
        const vCW = document.getElementById('vCW');

        if (slR) {
            slR.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vR) vR.textContent = val;
                this.sendProgrammerAttributes({ red: val });
            });
        }
        if (slG) {
            slG.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vG) vG.textContent = val;
                this.sendProgrammerAttributes({ green: val });
            });
        }
        if (slB) {
            slB.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vB) vB.textContent = val;
                this.sendProgrammerAttributes({ blue: val });
            });
        }
        if (slW) {
            slW.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vW) vW.textContent = val;
                this.sendProgrammerAttributes({ white: val });
            });
        }
        if (slWW) {
            slWW.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vWW) vWW.textContent = val;
                const pWW = document.getElementById('slParWW');
                const vpWW = document.getElementById('vParWW');
                if (pWW) pWW.value = val;
                if (vpWW) vpWW.textContent = val;
                this.sendProgrammerAttributes({ amber: val });
            });
        }
        if (slCW) {
            slCW.addEventListener('input', (e) => {
                const val = parseInt(e.target.value);
                if (vCW) vCW.textContent = val;
                const pCW = document.getElementById('slParCW');
                const vpCW = document.getElementById('vParCW');
                if (pCW) pCW.value = val;
                if (vpCW) vpCW.textContent = val;
                this.sendProgrammerAttributes({ white: val });
            });
        }

        const btnColWarm = document.getElementById('btnColorCctWarm');
        const btnColBoth = document.getElementById('btnColorCctBoth');
        const btnColCool = document.getElementById('btnColorCctCool');
        if (btnColWarm) {
            btnColWarm.addEventListener('click', () => {
                if (slWW) slWW.value = 255;
                if (vWW) vWW.textContent = 255;
                if (slCW) slCW.value = 0;
                if (vCW) vCW.textContent = 0;
                const pWW = document.getElementById('slParWW');
                const vpWW = document.getElementById('vParWW');
                const pCW = document.getElementById('slParCW');
                const vpCW = document.getElementById('vParCW');
                if (pWW) pWW.value = 255;
                if (vpWW) vpWW.textContent = 255;
                if (pCW) pCW.value = 0;
                if (vpCW) vpCW.textContent = 0;
                this.sendProgrammerAttributes({ amber: 255, white: 0 });
            });
        }
        if (btnColBoth) {
            btnColBoth.addEventListener('click', () => {
                if (slWW) slWW.value = 255;
                if (vWW) vWW.textContent = 255;
                if (slCW) slCW.value = 255;
                if (vCW) vCW.textContent = 255;
                const pWW = document.getElementById('slParWW');
                const vpWW = document.getElementById('vParWW');
                const pCW = document.getElementById('slParCW');
                const vpCW = document.getElementById('vParCW');
                if (pWW) pWW.value = 255;
                if (vpWW) vpWW.textContent = 255;
                if (pCW) pCW.value = 255;
                if (vpCW) vpCW.textContent = 255;
                this.sendProgrammerAttributes({ amber: 255, white: 255 });
            });
        }
        if (btnColCool) {
            btnColCool.addEventListener('click', () => {
                if (slWW) slWW.value = 0;
                if (vWW) vWW.textContent = 0;
                if (slCW) slCW.value = 255;
                if (vCW) vCW.textContent = 255;
                const pWW = document.getElementById('slParWW');
                const vpWW = document.getElementById('vParWW');
                const pCW = document.getElementById('slParCW');
                const vpCW = document.getElementById('vParCW');
                if (pWW) pWW.value = 0;
                if (vpWW) vpWW.textContent = 0;
                if (pCW) pCW.value = 255;
                if (vpCW) vpCW.textContent = 255;
                this.sendProgrammerAttributes({ amber: 0, white: 255 });
            });
        }
    },

    initFXControls() {
        const els = {
            wave: document.getElementById('fxWave'),
            speed: document.getElementById('fxSpeed'),
            size: document.getElementById('fxSize'),
            phase: document.getElementById('fxPhase'),
            speedV: document.getElementById('fxSpeedV'),
            sizeV: document.getElementById('fxSizeV'),
            phaseV: document.getElementById('fxPhaseV')
        };

        const updateFX = () => {
            if (!els.wave) return;
            const wave = els.wave.value;
            if (els.speed && els.speedV) els.speedV.textContent = els.speed.value;
            if (els.size && els.sizeV) els.sizeV.textContent = els.size.value;
            if (els.phase && els.phaseV) els.phaseV.textContent = els.phase.value;

            if (wave !== 'off') {
                const targetFids = this.state.selectedFixtures.length > 0
                    ? this.state.selectedFixtures
                    : this.getVisibleFixtures().map(f => f.id);

                window.API.wsSend({
                    type: 'fx',
                    wave: wave,
                    speed_bpm: parseInt(els.speed?.value || 60),
                    size: parseInt(els.size?.value || 50),
                    phase_spread: parseInt(els.phase?.value || 90),
                    fixture_ids: targetFids
                });
            } else {
                window.API.wsSend({ type: 'fx_stop' });
            }
        };

        Object.values(els).forEach(el => {
            if (el) el.addEventListener('input', updateFX);
        });
    },

    initClearProg() {
        const btn = document.getElementById('clearProgBtn');
        if (btn) {
            btn.addEventListener('click', () => {
                window.API.wsSend({ type: 'programmer_clear' });
                window.API.showToast('Programmer cleared — cues resumed', 'info');
            });
        }
    },

    allProfiles: null,
    activeProfileCategory: 'ALL',

    async loadProfiles(force = false) {
        if (!this.allProfiles || force) {
            const data = await window.API.get('/api/profiles');
            if (data && typeof data === 'object') {
                this.allProfiles = data;
            }
        }
        return this.allProfiles || {};
    },

    libState: {
        initialized: false,
        manufacturersLoaded: false,
        manufacturers: [],
        selectedFixture: null,
        selectedModeIndex: 0,
        searchTimer: null,
        lastSearchQuery: '',
        lastSearchMfg: ''
    },

    switchPatchTab(tabName) {
        const tabQuick = document.getElementById('tabBtnQuickProfiles');
        const tabUniv = document.getElementById('tabBtnUniversalLib');
        const paneQuick = document.getElementById('patchTabQuick');
        const paneUniv = document.getElementById('patchTabUniversal');

        if (tabName === 'universal') {
            tabQuick?.classList.remove('active');
            tabUniv?.classList.add('active');
            if (paneQuick) paneQuick.style.display = 'none';
            if (paneUniv) paneUniv.style.display = 'flex';
            this.initUniversalLibraryBrowser();
        } else {
            tabUniv?.classList.remove('active');
            tabQuick?.classList.add('active');
            if (paneUniv) paneUniv.style.display = 'none';
            if (paneQuick) paneQuick.style.display = 'block';
        }
    },

    initPatchModal() {
        const openBtn = document.getElementById('openPatchModal');
        const openUnivBtn = document.getElementById('openUniversalLibBtn');
        const quickOpenUnivBtn = document.getElementById('btnQuickOpenUniversal');
        const modal = document.getElementById('patchModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="patchModal"]');
        const addBtn = document.getElementById('patchAddBtn');
        const searchInput = document.getElementById('patchProfileSearch');
        const select = document.getElementById('patchProfile');
        const nameInput = document.getElementById('patchName');
        const addrInput = document.getElementById('patchAddr');

        const tabQuick = document.getElementById('tabBtnQuickProfiles');
        const tabUniv = document.getElementById('tabBtnUniversalLib');

        if (tabQuick) tabQuick.addEventListener('click', () => this.switchPatchTab('quick'));
        if (tabUniv) tabUniv.addEventListener('click', () => this.switchPatchTab('universal'));

        const openQuickModal = async () => {
            this.switchPatchTab('quick');
            if (searchInput) searchInput.value = '';
            if (nameInput) nameInput.dataset.autoFilled = 'true';
            if (addrInput) addrInput.value = '';
            await this.loadPatchModalProfiles();
            this.updatePatchAddressValidation();
            if (modal) modal.classList.add('show');
            if (searchInput) setTimeout(() => searchInput.focus(), 60);
        };

        const openUniversalModal = async () => {
            this.switchPatchTab('universal');
            if (modal) modal.classList.add('show');
            const libSearch = document.getElementById('libSearchInput');
            if (libSearch) setTimeout(() => libSearch.focus(), 60);
        };

        if (openBtn) openBtn.addEventListener('click', openQuickModal);
        if (openUnivBtn) openUnivBtn.addEventListener('click', openUniversalModal);
        if (quickOpenUnivBtn) quickOpenUnivBtn.addEventListener('click', openUniversalModal);

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        if (searchInput) {
            searchInput.addEventListener('input', () => {
                const cur = select?.value;
                this.populatePatchModalProfiles(searchInput.value.trim(), cur);
            });
        }

        if (select) {
            const onSelectProfile = () => {
                const profileId = select?.value;
                const prof = (this.allProfiles && profileId) ? this.allProfiles[profileId] : null;
                if (prof && nameInput) {
                    nameInput.value = `${prof.name} 1`;
                    nameInput.dataset.autoFilled = 'true';
                }
                this.updatePatchProfilePreview();
            };
            select.addEventListener('change', onSelectProfile);
            select.addEventListener('input', onSelectProfile);
        }

        if (nameInput) {
            nameInput.addEventListener('input', () => {
                nameInput.dataset.autoFilled = 'false';
            });
        }

        if (addrInput) {
            addrInput.addEventListener('input', () => {
                this.updatePatchAddressValidation();
            });
        }

        const clearPatchBtn = document.getElementById('btnClearPatch');
        if (clearPatchBtn) {
            clearPatchBtn.addEventListener('click', async () => {
                if (confirm('Are you sure you want to clear all fixtures from the patch? This allows you to patch your physical lights from scratch.')) {
                    await window.API.del('/api/patch/all');
                    window.API.showToast('Patch cleared — 0 fixtures', 'info');
                    this.loadFixtures();
                }
            });
        }

        if (addBtn) {
            addBtn.addEventListener('click', async () => {
                const profile_id = document.getElementById('patchProfile')?.value;
                const name = document.getElementById('patchName')?.value;
                const start_address = parseInt(document.getElementById('patchAddr')?.value);
                
                if (!profile_id) {
                    window.API.showToast('Please select a profile', 'error');
                    return;
                }
                
                const body = { profile_id };
                if (name) body.name = name;
                if (!isNaN(start_address)) body.start_address = start_address;

                const res = await window.API.post('/api/patch', body);
                if (res && !res.error) {
                    window.API.showToast('Fixture patched successfully', 'success');
                    if (modal) modal.classList.remove('show');
                    const nIn = document.getElementById('patchName');
                    const aIn = document.getElementById('patchAddr');
                    if (nIn) nIn.value = '';
                    if (aIn) aIn.value = '';
                    this.loadFixtures();
                } else if (res && res.error) {
                    window.API.showToast(`Error: ${res.error}`, 'error');
                }
            });
        }
    },

    async loadPatchModalProfiles(selectProfileId = null, forceRefresh = false) {
        await this.loadProfiles(forceRefresh);
        const searchInput = document.getElementById('patchProfileSearch');
        const filterText = searchInput ? searchInput.value.trim() : '';
        this.populatePatchModalProfiles(filterText, selectProfileId);
        this.renderProfileLibrary();
    },

    populatePatchModalProfiles(filterText = '', selectProfileId = null) {
        const select = document.getElementById('patchProfile');
        if (!select || !this.allProfiles) return;

        const q = (filterText || '').toLowerCase();
        const entries = Object.entries(this.allProfiles);
        
        const matches = entries.filter(([id, prof]) => {
            if (!q) return true;
            const name = (prof.name || '').toLowerCase();
            const mfg = (prof.manufacturer || '').toLowerCase();
            const cat = (prof.category || '').toLowerCase();
            const chStr = `${prof.channel_count}ch`;
            const idStr = id.toLowerCase();
            return name.includes(q) || mfg.includes(q) || cat.includes(q) || chStr.includes(q) || idStr.includes(q);
        });

        select.innerHTML = '';
        if (matches.length === 0) {
            const opt = document.createElement('option');
            opt.disabled = true;
            opt.textContent = 'No matching profiles found';
            select.appendChild(opt);
            this.updatePatchProfilePreview();
            return;
        }

        matches.forEach(([id, prof]) => {
            const opt = document.createElement('option');
            opt.value = id;
            opt.textContent = `${prof.manufacturer} ${prof.name} (${prof.channel_count}ch)`;
            if (selectProfileId && id === selectProfileId) {
                opt.selected = true;
            }
            select.appendChild(opt);
        });

        if (selectProfileId && matches.some(([id]) => id === selectProfileId)) {
            select.value = selectProfileId;
        } else if (matches.length > 0) {
            select.selectedIndex = 0;
        }

        const nameInput = document.getElementById('patchName');
        const chosenId = select.value;
        const prof = (this.allProfiles && chosenId) ? this.allProfiles[chosenId] : null;
        if (prof && nameInput && nameInput.dataset.autoFilled === 'true') {
            nameInput.value = `${prof.name} 1`;
        }

        this.updatePatchProfilePreview();
    },

    updatePatchProfilePreview() {
        const select = document.getElementById('patchProfile');
        const previewBox = document.getElementById('patchProfilePreview');
        const nameInput = document.getElementById('patchName');
        if (!previewBox) return;

        const profileId = select?.value;
        const prof = (this.allProfiles && profileId) ? this.allProfiles[profileId] : null;

        if (!prof) {
            previewBox.style.display = 'none';
            return;
        }

        previewBox.style.display = 'block';
        const channels = Array.isArray(prof.channels) ? prof.channels : [];
        const chTagsHtml = channels.slice(0, 12).map((ch, idx) => 
            `<span class="ch-tag">${idx + 1}: ${ch.name || ch.type}</span>`
        ).join('') + (channels.length > 12 ? `<span class="ch-tag">+${channels.length - 12} more</span>` : '');

        const fixtureImg = this.getFixtureImage(profileId, prof);
        previewBox.innerHTML = `
            <div style="display:flex; gap:12px; align-items:flex-start">
                <div style="width:58px; height:58px; min-width:58px; border-radius:6px; overflow:hidden; background:#0d1117; border:1px solid var(--border-primary)">
                    <img src="${fixtureImg}" alt="${prof.name}" style="width:100%; height:100%; object-fit:cover; display:block">
                </div>
                <div style="flex:1; min-width:0">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:6px">
                        <div>
                            <span style="font-weight:700; color:var(--text-primary); font-size:0.88rem">${prof.name}</span>
                            <span style="font-size:0.75rem; color:var(--text-muted); margin-left:6px">${prof.manufacturer} • ${prof.category || 'General'}</span>
                        </div>
                        <span class="profile-card-badge">${prof.channel_count} Channels</span>
                    </div>
                    <div class="profile-ch-tags" style="margin:4px 0 0; max-height:85px; overflow-y:auto">
                        ${chTagsHtml}
                    </div>
                </div>
            </div>
        `;

        if (nameInput && (!nameInput.value || nameInput.dataset.autoFilled === 'true')) {
            const countExisting = (this.state.patchData || []).filter(f => f.profile_id === profileId).length + 1;
            nameInput.value = `${prof.name} ${countExisting}`;
            nameInput.dataset.autoFilled = 'true';
        }

        this.updatePatchAddressValidation();
    },

    getNextAvailableAddress(footprint = 1) {
        const patch = this.state.patchData || [];
        if (!patch.length) return 1;
        for (let addr = 1; addr <= 513 - footprint; addr++) {
            const end = addr + footprint - 1;
            const collision = patch.some(f => {
                const fStart = f.start_address || 1;
                const fEnd = fStart + (f.channel_count || 1) - 1;
                return Math.max(addr, fStart) <= Math.min(end, fEnd);
            });
            if (!collision) return addr;
        }
        return 1;
    },

    updatePatchAddressValidation() {
        const select = document.getElementById('patchProfile');
        const addrInput = document.getElementById('patchAddr');
        const hint = document.getElementById('patchAddrHint');
        if (!hint || !addrInput) return;

        const profileId = select?.value;
        const prof = (this.allProfiles && profileId) ? this.allProfiles[profileId] : null;
        const footprint = prof?.channel_count || 1;
        const nextFree = this.getNextAvailableAddress(footprint);

        addrInput.placeholder = `Auto (next free: ${nextFree})`;

        const valStr = addrInput.value.trim();
        if (!valStr) {
            hint.innerHTML = `<span style="color:var(--text-muted)">💡 Auto-assign will use next free address: <strong style="color:var(--accent-blue)">${nextFree}</strong> (Channels ${nextFree}–${nextFree + footprint - 1})</span>`;
            return;
        }

        const addr = parseInt(valStr);
        if (isNaN(addr) || addr < 1 || addr > 512) {
            hint.innerHTML = `<span style="color:var(--accent-red); font-weight:600">❌ Address must be between 1 and 512</span>`;
            return;
        }

        const end = addr + footprint - 1;
        if (end > 512) {
            hint.innerHTML = `<span style="color:var(--accent-red); font-weight:600">❌ Footprint (${footprint}ch) exceeds 512 universe channels (ends at ${end})</span>`;
            return;
        }

        const patch = this.state.patchData || [];
        const collisions = patch.filter(f => {
            const fStart = f.start_address || 1;
            const fEnd = fStart + (f.channel_count || 1) - 1;
            return Math.max(addr, fStart) <= Math.min(end, fEnd);
        });

        if (collisions.length > 0) {
            const collNames = collisions.map(c => `'${c.name}' (Ch ${c.start_address}–${c.start_address + c.channel_count - 1})`).join(', ');
            hint.innerHTML = `<span style="color:var(--accent-red); font-weight:600">⚠️ Collision: Channels ${addr}–${end} overlap with ${collNames}. Next free address: <strong style="color:var(--accent-blue); text-decoration:underline; cursor:pointer" id="btnUseNextFree">${nextFree}</strong></span>`;
            const useBtn = hint.querySelector('#btnUseNextFree');
            if (useBtn) {
                useBtn.addEventListener('click', () => {
                    addrInput.value = nextFree;
                    this.updatePatchAddressValidation();
                });
            }
        } else {
            hint.innerHTML = `<span style="color:var(--accent-green); font-weight:600">✓ Address ${addr} (Channels ${addr}–${end}) is available!</span>`;
        }
    },

    async openPatchModalWithProfile(profileId) {
        const modal = document.getElementById('patchModal');
        const searchInput = document.getElementById('patchProfileSearch');
        const nameInput = document.getElementById('patchName');
        const addrInput = document.getElementById('patchAddr');
        if (!modal) return;

        this.switchPatchTab('quick');
        if (searchInput) searchInput.value = '';
        if (nameInput) nameInput.dataset.autoFilled = 'true';
        if (addrInput) addrInput.value = '';
        await this.loadProfiles();
        this.populatePatchModalProfiles('', profileId);
        this.updatePatchAddressValidation();

        modal.classList.add('show');
        if (nameInput) {
            setTimeout(() => {
                nameInput.focus();
                nameInput.select();
            }, 60);
        }
    },

    /* ==========================================================================
       RADIANCE OPEN-STANDARD FIXTURE DATABASE BROWSER
       ========================================================================== */
    initUniversalLibraryBrowser() {
        if (this.libState.initialized) {
            // Already initialized event listeners; just ensure data is loaded
            this.loadUniversalManufacturers();
            if (!this.libState.selectedFixture && (!this.libState.lastSearchQuery && !this.libState.lastSearchMfg)) {
                this.performUniversalSearch('', '');
            }
            return;
        }
        this.libState.initialized = true;

        const searchInput = document.getElementById('libSearchInput');
        const clearBtn = document.getElementById('libSearchClear');
        const mfgSelect = document.getElementById('libMfgSelect');
        const modeSelect = document.getElementById('libModeSelect');
        const qtyInput = document.getElementById('libPatchQty');
        const addrInput = document.getElementById('libPatchAddr');
        const btnPatch = document.getElementById('btnLibImportAndPatch');
        const btnOnly = document.getElementById('btnLibImportOnly');

        // Search Input with Debouncing
        if (searchInput) {
            searchInput.addEventListener('input', () => {
                const q = searchInput.value.trim();
                if (clearBtn) clearBtn.style.display = q ? 'block' : 'none';

                if (this.libState.searchTimer) clearTimeout(this.libState.searchTimer);
                this.libState.searchTimer = setTimeout(() => {
                    const mfg = mfgSelect ? mfgSelect.value : '';
                    this.performUniversalSearch(q, mfg);
                }, 180);
            });

            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    if (this.libState.searchTimer) clearTimeout(this.libState.searchTimer);
                    const q = searchInput.value.trim();
                    const mfg = mfgSelect ? mfgSelect.value : '';
                    this.performUniversalSearch(q, mfg);
                }
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
                clearBtn.style.display = 'none';
                const mfg = mfgSelect ? mfgSelect.value : '';
                this.performUniversalSearch('', mfg);
            });
        }

        if (mfgSelect) {
            mfgSelect.addEventListener('change', () => {
                const mfg = mfgSelect.value;
                const q = searchInput ? searchInput.value.trim() : '';
                this.performUniversalSearch(q, mfg);
            });
        }

        if (modeSelect) {
            modeSelect.addEventListener('change', () => {
                const modeIdx = parseInt(modeSelect.value) || 0;
                this.libState.selectedModeIndex = modeIdx;
                if (this.libState.selectedFixture) {
                    this.renderUniversalFixtureChannels(this.libState.selectedFixture, modeIdx);
                    this.updateUniversalAddressValidation();
                }
            });
        }

        if (qtyInput) {
            qtyInput.addEventListener('input', () => {
                this.updateUniversalAddressValidation();
            });
        }

        if (addrInput) {
            addrInput.addEventListener('input', () => {
                this.updateUniversalAddressValidation();
            });
        }

        if (btnPatch) {
            btnPatch.addEventListener('click', () => {
                this.executeUniversalPatch(false);
            });
        }

        if (btnOnly) {
            btnOnly.addEventListener('click', () => {
                this.executeUniversalPatch(true);
            });
        }

        this.loadUniversalManufacturers();
        this.performUniversalSearch('', '');
    },

    async loadUniversalManufacturers() {
        if (this.libState.manufacturersLoaded) return;
        const select = document.getElementById('libMfgSelect');
        const statusText = document.getElementById('libCountText');
        if (!select) return;

        try {
            const [status, mfgs] = await Promise.all([
                window.API.get('/api/library/status'),
                window.API.get('/api/library/manufacturers')
            ]);

            if (status && status.total_fixtures) {
                if (statusText) statusText.textContent = `${status.total_fixtures.toLocaleString()} Modes Ready (${status.total_manufacturers} Brands)`;
                const tabBadge = document.getElementById('patchModalLibBadge');
                if (tabBadge) tabBadge.textContent = '26k+';
            }

            if (Array.isArray(mfgs) && mfgs.length) {
                this.libState.manufacturers = mfgs;
                this.libState.manufacturersLoaded = true;

                select.innerHTML = `<option value="">🏢 All Manufacturers (${mfgs.length})</option>`;

                const popularNames = [
                    'Generic', 'American DJ', 'Chauvet', 'Martin', 'Robe', 
                    'Clay Paky', 'Acme', 'Cameo', 'Shehds', 'Blizzard', 
                    'Elation', 'Ayrton', 'Showtec', 'Briteq', 'Stairville', 'BeamZ', 'Eurolite'
                ];

                const popularMatches = [];
                const otherMfgs = [];

                mfgs.forEach(m => {
                    const isPop = popularNames.some(p => m.name.toLowerCase() === p.toLowerCase() || m.name.toLowerCase().startsWith(p.toLowerCase()));
                    if (isPop) popularMatches.push(m);
                    else otherMfgs.push(m);
                });

                if (popularMatches.length) {
                    const popGroup = document.createElement('optgroup');
                    popGroup.label = '── Popular Lighting Brands ──';
                    popularMatches.forEach(m => {
                        const opt = document.createElement('option');
                        opt.value = m.name;
                        opt.textContent = `${m.name} (${m.count})`;
                        popGroup.appendChild(opt);
                    });
                    select.appendChild(popGroup);
                }

                const allGroup = document.createElement('optgroup');
                allGroup.label = '── All Manufacturers (A–Z) ──';
                mfgs.forEach(m => {
                    const opt = document.createElement('option');
                    opt.value = m.name;
                    opt.textContent = `${m.name} (${m.count})`;
                    allGroup.appendChild(opt);
                });
                select.appendChild(allGroup);
            }
        } catch (err) {
            console.error('Failed to load library manufacturers:', err);
        }
    },

    async performUniversalSearch(query = '', mfg = '') {
        const list = document.getElementById('libResultsList');
        const countBadge = document.getElementById('libResultCount');
        const summary = document.getElementById('libResultSummary');
        if (!list) return;

        this.libState.lastSearchQuery = query;
        this.libState.lastSearchMfg = mfg;

        list.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:center; height:120px; color:var(--text-muted); font-size:0.8rem; gap:8px">
                <span class="lib-pulse-dot"></span> Searching Open Fixture Database...
            </div>
        `;

        const data = await window.API.get(`/api/library/search?q=${encodeURIComponent(query)}&mfg=${encodeURIComponent(mfg)}&limit=100`);
        if (!Array.isArray(data)) {
            list.innerHTML = `<div class="lib-empty-state">Error searching library</div>`;
            return;
        }

        if (countBadge) countBadge.textContent = data.length >= 100 ? '100+' : data.length;
        if (summary) {
            if (mfg && query) summary.textContent = `Found in ${mfg}:`;
            else if (mfg) summary.textContent = `${mfg} fixtures:`;
            else if (query) summary.textContent = `Search results:`;
            else summary.textContent = `Showing fixtures:`;
        }

        list.innerHTML = '';
        if (data.length === 0) {
            list.innerHTML = `
                <div class="lib-empty-state">
                    <div style="font-size:1.6rem; margin-bottom:6px">🔍</div>
                    <div style="font-weight:600; color:var(--text-secondary)">No fixtures found</div>
                    <div style="font-size:0.75rem; color:var(--text-muted); margin-top:4px">No models match "${query}"${mfg ? ` under ${mfg}` : ''}. Try another keyword.</div>
                </div>
            `;
            return;
        }

        data.forEach(item => {
            const card = document.createElement('div');
            card.className = 'lib-result-card';
            if (this.libState.selectedFixture && 
                this.libState.selectedFixture.manufacturer === item.manufacturer && 
                this.libState.selectedFixture.model === item.model) {
                card.classList.add('selected');
            }

            const top = document.createElement('div');
            top.className = 'lib-result-top';
            top.style.display = 'flex';
            top.style.justifyContent = 'space-between';
            top.style.alignItems = 'center';

            const mfgSpan = document.createElement('span');
            mfgSpan.className = 'lib-result-mfg';
            mfgSpan.textContent = item.manufacturer;

            const modeBadge = document.createElement('span');
            modeBadge.className = 'lib-result-mode-badge';
            modeBadge.textContent = item.mode_name || `${item.channel_count}CH`;
            modeBadge.style.cssText = 'font-size:0.68rem; padding:1px 6px; border-radius:4px; background:var(--bg-surface); color:var(--text-muted); border:1px solid var(--border-primary)';

            top.appendChild(mfgSpan);
            top.appendChild(modeBadge);

            const modelSpan = document.createElement('div');
            modelSpan.className = 'lib-result-model';
            modelSpan.textContent = item.model;
            modelSpan.title = `${item.manufacturer} ${item.model}`;

            card.appendChild(top);
            card.appendChild(modelSpan);

            card.addEventListener('click', () => {
                list.querySelectorAll('.lib-result-card').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
                this.loadUniversalFixtureDetails(item.manufacturer, item.model);
            });

            list.appendChild(card);
        });

        // Auto-select first card if user explicitly typed a search
        if (data.length > 0 && query.length >= 2) {
            const firstCard = list.querySelector('.lib-result-card');
            if (firstCard) {
                firstCard.classList.add('selected');
                this.loadUniversalFixtureDetails(data[0].manufacturer, data[0].model);
            }
        }
    },

    async loadUniversalFixtureDetails(mfg, model) {
        const placeholder = document.getElementById('libDetailPlaceholder');
        const content = document.getElementById('libDetailContent');
        const mfgEl = document.getElementById('libDetailMfg');
        const modelEl = document.getElementById('libDetailModel');
        const catEl = document.getElementById('libDetailCategory');
        const modeSelect = document.getElementById('libModeSelect');
        const nameInput = document.getElementById('libPatchName');

        if (placeholder) {
            placeholder.style.display = 'flex';
            placeholder.innerHTML = `
                <div style="font-size:2rem; margin-bottom:8px" class="lib-pulse-dot"></div>
                <div style="font-weight:700; color:var(--text-secondary)">Loading Fixture Profile...</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:4px">Reading hardware attributes from Radiance SQLite database...</div>
            `;
        }
        if (content) content.style.display = 'none';

        const data = await window.API.get(`/api/library/fixture?mfg=${encodeURIComponent(mfg)}&model=${encodeURIComponent(model)}`);
        if (!data || data.error) {
            if (placeholder) {
                placeholder.innerHTML = `
                    <div style="font-size:2rem; margin-bottom:8px">⚠️</div>
                    <div style="font-weight:700; color:var(--accent-red)">Failed to Load Profile</div>
                    <div style="font-size:0.75rem; color:var(--text-muted); margin-top:4px">${data?.error || 'Unable to load fixture definition'}</div>
                `;
            }
            return;
        }

        this.libState.selectedFixture = data;
        this.libState.selectedModeIndex = 0;

        if (placeholder) placeholder.style.display = 'none';
        if (content) content.style.display = 'flex';

        if (mfgEl) mfgEl.textContent = data.manufacturer;
        if (modelEl) modelEl.textContent = data.model;
        
        // Modes
        const modes = Array.isArray(data.modes) && data.modes.length ? data.modes : [];
        if (modeSelect) {
            modeSelect.innerHTML = '';
            modes.forEach((m, idx) => {
                const opt = document.createElement('option');
                opt.value = idx;
                opt.textContent = `${m.mode_name || `Mode ${idx + 1}`} (${m.channel_count} Channels)`;
                modeSelect.appendChild(opt);
            });
            modeSelect.value = 0;
        }

        const currentMode = modes[0] || {};
        if (catEl) catEl.textContent = currentMode.category || data.lamp_type || 'General Fixture';

        if (nameInput) {
            const countExisting = (this.state.patchData || []).filter(f => (f.name || '').includes(data.model)).length + 1;
            nameInput.value = `${data.model} ${countExisting}`;
        }

        this.renderUniversalFixtureChannels(data, 0);
        this.updateUniversalAddressValidation();
    },

    renderUniversalFixtureChannels(fixture, modeIndex = 0) {
        const chList = document.getElementById('libChannelList');
        const chCount = document.getElementById('libChannelCount');
        const footprintBadge = document.getElementById('libModeFootprintBadge');
        if (!chList || !fixture || !fixture.modes) return;

        const mode = fixture.modes[modeIndex] || fixture.modes[0];
        if (!mode) return;

        const channels = Array.isArray(mode.channels) ? mode.channels : [];
        if (chCount) chCount.textContent = channels.length;
        if (footprintBadge) footprintBadge.textContent = `${channels.length} CH`;

        chList.innerHTML = '';
        channels.forEach((ch, idx) => {
            const chip = document.createElement('div');
            const chType = (ch.type || 'generic').toLowerCase();
            chip.className = `lib-ch-chip ch-${chType}`;
            chip.title = `Channel ${idx + 1}: ${ch.name || chType} (Type: ${chType}, Default: ${ch.default_value || 0})`;

            const num = document.createElement('span');
            num.className = 'lib-ch-num';
            num.textContent = `${idx + 1}`;

            const name = document.createElement('span');
            name.className = 'lib-ch-name';
            name.textContent = ch.name || chType;

            chip.appendChild(num);
            chip.appendChild(name);
            chList.appendChild(chip);
        });
    },

    updateUniversalAddressValidation() {
        const addrInput = document.getElementById('libPatchAddr');
        const qtyInput = document.getElementById('libPatchQty');
        const hint = document.getElementById('libPatchAddrHint');
        if (!addrInput || !hint) return;

        const fix = this.libState.selectedFixture;
        if (!fix || !fix.modes) return;

        const mode = fix.modes[this.libState.selectedModeIndex || 0] || fix.modes[0];
        const footprint = mode ? (mode.channel_count || 1) : 1;
        const qty = Math.max(1, Math.min(16, parseInt(qtyInput?.value) || 1));
        const totalSpan = footprint * qty;

        const nextFree = this.getNextAvailableAddress(totalSpan);
        addrInput.placeholder = `Auto (next free: ${nextFree})`;

        const valStr = addrInput.value.trim();
        const addr = valStr ? parseInt(valStr) : nextFree;

        if (isNaN(addr) || addr < 1 || addr > 512) {
            hint.innerHTML = `<span style="color:var(--accent-red); font-weight:600">❌ Address must be between 1 and 512</span>`;
            return;
        }

        const end = addr + totalSpan - 1;
        if (end > 512) {
            hint.innerHTML = `<span style="color:var(--accent-red); font-weight:600">❌ Rig exceeds DMX universe: ${qty} fixtures × ${footprint}ch = ${totalSpan}ch (reaches DMX ${end} > 512)</span>`;
            return;
        }

        const patch = this.state.patchData || [];
        const collisions = patch.filter(f => {
            const fStart = f.start_address || 1;
            const fEnd = fStart + (f.channel_count || 1) - 1;
            return Math.max(addr, fStart) <= Math.min(end, fEnd);
        });

        if (collisions.length > 0) {
            const collNames = collisions.map(c => `'${c.name}' (${c.start_address}–${c.start_address + c.channel_count - 1})`).join(', ');
            hint.innerHTML = `<span style="color:var(--accent-red); font-weight:600">⚠️ Collision: DMX ${addr}–${end} overlaps with ${collNames}. Next free address: <strong style="color:var(--accent-blue); text-decoration:underline; cursor:pointer" id="btnUseLibNextFree">${nextFree}</strong></span>`;
            const useBtn = hint.querySelector('#btnUseLibNextFree');
            if (useBtn) {
                useBtn.addEventListener('click', () => {
                    addrInput.value = nextFree;
                    this.updateUniversalAddressValidation();
                });
            }
        } else {
            if (!valStr) {
                hint.innerHTML = `<span style="color:var(--text-muted)">💡 Auto-assign: <strong style="color:var(--accent-blue)">DMX ${addr}–${end}</strong> (${qty} fixtures × ${footprint}ch, no collisions)</span>`;
            } else {
                hint.innerHTML = `<span style="color:var(--accent-green); font-weight:600">✓ DMX ${addr}–${end} (${totalSpan} channels total) is completely free!</span>`;
            }
        }
    },

    async executeUniversalPatch(importOnly = false) {
        const fix = this.libState.selectedFixture;
        if (!fix) {
            window.API.showToast('Please select a fixture from the list', 'error');
            return;
        }
        const modeIdx = this.libState.selectedModeIndex || 0;
        const mode = fix.modes ? fix.modes[modeIdx] : null;
        const footprint = mode ? (mode.channel_count || 1) : 1;
        const mfg = fix.manufacturer;
        const model = fix.model;

        const btnPatch = document.getElementById('btnLibImportAndPatch');
        const btnOnly = document.getElementById('btnLibImportOnly');

        if (importOnly) {
            if (btnOnly) { btnOnly.disabled = true; btnOnly.textContent = 'Importing...'; }
            const res = await window.API.post('/api/library/import', {
                manufacturer: mfg,
                model: model,
                mode_index: modeIdx,
                patch_fixture: false
            });
            if (btnOnly) { btnOnly.disabled = false; btnOnly.textContent = '📥 Import Profile Only'; }
            if (res && res.success) {
                window.API.showToast(`✅ Profile "${model}" imported to your local library!`, 'success');
                await this.loadProfiles(true);
                this.switchPatchTab('quick');
                this.populatePatchModalProfiles('', res.profile_id);
            } else {
                window.API.showToast(`Failed to import profile: ${res?.error || 'Unknown error'}`, 'error');
            }
            return;
        }

        // Patch to rig
        const nameInput = document.getElementById('libPatchName');
        const qtyInput = document.getElementById('libPatchQty');
        const addrInput = document.getElementById('libPatchAddr');

        const baseName = (nameInput?.value.trim()) || `${model}`;
        const qty = Math.max(1, Math.min(16, parseInt(qtyInput?.value) || 1));
        let startAddr = parseInt(addrInput?.value);

        if (isNaN(startAddr) || startAddr < 1) {
            startAddr = this.getNextAvailableAddress(footprint * qty);
        }

        const totalChannels = footprint * qty;
        const endAddr = startAddr + totalChannels - 1;

        if (endAddr > 512) {
            window.API.showToast(`Cannot patch: ${qty} fixtures × ${footprint}ch exceeds DMX 512 (ends at ${endAddr})`, 'error');
            return;
        }

        if (btnPatch) { btnPatch.disabled = true; btnPatch.textContent = '🚀 Patching Rig...'; }

        try {
            // Step 1: Import profile
            const importRes = await window.API.post('/api/library/import', {
                manufacturer: mfg,
                model: model,
                mode_index: modeIdx,
                patch_fixture: false
            });

            if (!importRes || !importRes.success) {
                throw new Error(importRes?.error || 'Failed to import fixture profile');
            }

            const profileId = importRes.profile_id;

            // Step 2: Patch sequential fixtures
            let patchedCount = 0;
            for (let i = 0; i < qty; i++) {
                const fixName = qty > 1 ? `${baseName} ${i + 1}` : baseName;
                const fixAddr = startAddr + (i * footprint);
                const patchRes = await window.API.post('/api/patch', {
                    profile_id: profileId,
                    name: fixName,
                    start_address: fixAddr
                });
                if (patchRes && !patchRes.error) {
                    patchedCount++;
                }
            }

            const modal = document.getElementById('patchModal');
            if (modal) modal.classList.remove('show');

            if (qty === 1) {
                window.API.showToast(`✅ Patched "${baseName}" at DMX ${startAddr} (${footprint}ch)`, 'success');
            } else {
                window.API.showToast(`✅ Patched ${patchedCount} × "${model}" (DMX ${startAddr}–${endAddr})`, 'success');
            }

            await this.loadFixtures();
        } catch (err) {
            window.API.showToast(`Patch error: ${err.message}`, 'error');
        } finally {
            if (btnPatch) { btnPatch.disabled = false; btnPatch.textContent = '🚀 Import & Patch to Rig'; }
        }
    },

    initEditFixtureModal() {
        const modal = document.getElementById('editFixtureModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="editFixtureModal"]');
        const saveBtn = document.getElementById('btnSaveFixtureChanges');
        const deleteBtn = document.getElementById('btnDeleteFixtureFromModal');
        const locateBtn = document.getElementById('btnEditFixLocate');
        const searchInput = document.getElementById('editFixProfileSearch');
        const select = document.getElementById('editFixProfile');
        const addrInput = document.getElementById('editFixAddr');

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        if (searchInput) {
            searchInput.addEventListener('input', () => {
                const curProfId = select?.value;
                this.populateEditModalProfiles(searchInput.value.trim(), curProfId);
            });
        }

        if (select) {
            const onSelectEditProf = () => {
                const profileId = select?.value;
                const prof = (this.allProfiles && profileId) ? this.allProfiles[profileId] : null;
                const nameInput = document.getElementById('editFixName');
                if (prof && nameInput) {
                    nameInput.value = `${prof.name}`;
                }
                this.updateEditFixturePreview();
            };
            select.addEventListener('change', onSelectEditProf);
            select.addEventListener('click', onSelectEditProf);
            select.addEventListener('input', onSelectEditProf);
        }

        if (addrInput) {
            addrInput.addEventListener('input', () => {
                this.updateEditFixturePreview();
            });
        }

        if (locateBtn) {
            locateBtn.addEventListener('click', () => {
                const fixId = document.getElementById('editFixId')?.value;
                if (fixId) {
                    window.API.post(`/api/locate/${fixId}`);
                    window.API.showToast('💡 Flashing fixture white for 5s...', 'info');
                }
            });
        }

        if (deleteBtn) {
            deleteBtn.addEventListener('click', async () => {
                const fixId = document.getElementById('editFixId')?.value;
                const name = document.getElementById('editFixName')?.value || fixId;
                if (!fixId) return;
                if (confirm(`Are you sure you want to delete fixture "${name}"?`)) {
                    await window.API.del(`/api/patch/${fixId}`);
                    if (modal) modal.classList.remove('show');
                    window.API.showToast(`Fixture "${name}" deleted`, 'info');
                    await this.loadFixtures();
                }
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', async () => {
                const id = document.getElementById('editFixId')?.value;
                const name = document.getElementById('editFixName')?.value.trim();
                const profile_id = document.getElementById('editFixProfile')?.value;
                const start_address = parseInt(document.getElementById('editFixAddr')?.value);

                if (!id) return;
                if (!name) {
                    window.API.showToast('Please provide a fixture name', 'error');
                    return;
                }
                if (!profile_id) {
                    window.API.showToast('Please select a profile', 'error');
                    return;
                }
                if (isNaN(start_address) || start_address < 1 || start_address > 512) {
                    window.API.showToast('Invalid start address (1–512)', 'error');
                    return;
                }

                const res = await window.API.post('/api/patch/update', {
                    id,
                    name,
                    profile_id,
                    start_address
                });

                if (res && !res.error) {
                    window.API.showToast(`✅ Fixture "${name}" updated successfully (Ch ${start_address})`, 'success');
                    if (modal) modal.classList.remove('show');
                    await this.loadFixtures();
                } else if (res && res.error) {
                    window.API.showToast(`Error: ${res.error}`, 'error');
                }
            });
        }
    },

    populateEditModalProfiles(filterText = '', selectProfileId = null) {
        const select = document.getElementById('editFixProfile');
        if (!select || !this.allProfiles) return;

        const q = (filterText || '').toLowerCase();
        const entries = Object.entries(this.allProfiles);
        
        const matches = entries.filter(([id, prof]) => {
            if (!q) return true;
            const name = (prof.name || '').toLowerCase();
            const mfg = (prof.manufacturer || '').toLowerCase();
            const cat = (prof.category || '').toLowerCase();
            const chStr = `${prof.channel_count}ch`;
            const idStr = id.toLowerCase();
            return name.includes(q) || mfg.includes(q) || cat.includes(q) || chStr.includes(q) || idStr.includes(q);
        });

        select.innerHTML = '';
        if (matches.length === 0) {
            const opt = document.createElement('option');
            opt.disabled = true;
            opt.textContent = 'No matching profiles found';
            select.appendChild(opt);
            this.updateEditFixturePreview();
            return;
        }

        matches.forEach(([id, prof]) => {
            const opt = document.createElement('option');
            opt.value = id;
            opt.textContent = `${prof.manufacturer} ${prof.name} (${prof.channel_count}ch)`;
            if (selectProfileId && id === selectProfileId) {
                opt.selected = true;
            }
            select.appendChild(opt);
        });

        if (selectProfileId && matches.some(([id]) => id === selectProfileId)) {
            select.value = selectProfileId;
        } else if (!select.value && matches.length > 0) {
            select.selectedIndex = 0;
        }

        this.updateEditFixturePreview();
    },

    updateEditFixturePreview() {
        const select = document.getElementById('editFixProfile');
        const previewBox = document.getElementById('editFixProfilePreview');
        const addrInput = document.getElementById('editFixAddr');
        const hint = document.getElementById('editFixAddrHint');
        const currentFixId = document.getElementById('editFixId')?.value;

        if (!previewBox || !select) return;

        const profileId = select.value;
        const prof = (this.allProfiles && profileId) ? this.allProfiles[profileId] : null;

        if (!prof) {
            previewBox.style.display = 'none';
            return;
        }

        previewBox.style.display = 'block';
        const channels = Array.isArray(prof.channels) ? prof.channels : [];
        const chTagsHtml = channels.slice(0, 12).map((ch, idx) => 
            `<span class="ch-tag">${idx + 1}: ${ch.name || ch.type}</span>`
        ).join('') + (channels.length > 12 ? `<span class="ch-tag">+${channels.length - 12} more</span>` : '');

        const fixtureImg = this.getFixtureImage(profileId, prof);
        previewBox.innerHTML = `
            <div style="display:flex; gap:12px; align-items:flex-start">
                <div style="width:58px; height:58px; min-width:58px; border-radius:6px; overflow:hidden; background:#0d1117; border:1px solid var(--border-primary)">
                    <img src="${fixtureImg}" alt="${prof.name}" style="width:100%; height:100%; object-fit:cover; display:block">
                </div>
                <div style="flex:1; min-width:0">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:6px">
                        <div>
                            <span style="font-weight:700; color:var(--text-primary); font-size:0.88rem">${prof.name}</span>
                            <span style="font-size:0.75rem; color:var(--text-muted); margin-left:6px">${prof.manufacturer} • ${prof.category || 'General'}</span>
                        </div>
                        <span class="profile-card-badge">${prof.channel_count} Channels</span>
                    </div>
                    <div class="profile-ch-tags" style="margin:4px 0 0; max-height:85px; overflow-y:auto">
                        ${chTagsHtml}
                    </div>
                </div>
            </div>
        `;

        if (!hint || !addrInput) return;
        const footprint = prof.channel_count || 1;
        const valStr = addrInput.value.trim();
        if (!valStr) {
            hint.innerHTML = `<span style="color:var(--text-muted)">Please enter a start address (1–512)</span>`;
            return;
        }

        const addr = parseInt(valStr);
        if (isNaN(addr) || addr < 1 || addr > 512) {
            hint.innerHTML = `<span class="addr-hint-badge danger">❌ Address must be between 1 and 512</span>`;
            return;
        }

        const end = addr + footprint - 1;
        if (end > 512) {
            hint.innerHTML = `<span class="addr-hint-badge danger">❌ Footprint (${footprint} channels) exceeds DMX 512 limit (ends at ${end})</span>`;
            return;
        }

        const patch = this.state.patchData || [];
        const collisions = patch.filter(f => {
            if (f.id === currentFixId) return false;
            const fStart = f.start_address || 1;
            const fEnd = fStart + (f.channel_count || 1) - 1;
            return Math.max(addr, fStart) <= Math.min(end, fEnd);
        });

        if (collisions.length > 0) {
            const collNames = collisions.map(c => `'${c.name}' (Ch ${c.start_address}–${c.start_address + c.channel_count - 1})`).join(', ');
            hint.innerHTML = `<span class="addr-hint-badge danger">⚠️ Collision: Channels ${addr}–${end} overlap with ${collNames}</span>`;
        } else {
            hint.innerHTML = `<span class="addr-hint-badge success">✓ Available! Uses Channels ${addr}–${end} (${footprint} channels)</span>`;
        }
    },

    async openEditFixtureModal(fixtureId) {
        const modal = document.getElementById('editFixtureModal');
        const idBadge = document.getElementById('editFixIdBadge');
        const idInput = document.getElementById('editFixId');
        const nameInput = document.getElementById('editFixName');
        const addrInput = document.getElementById('editFixAddr');
        const searchInput = document.getElementById('editFixProfileSearch');
        const titleEl = document.getElementById('editFixtureModalTitle');

        if (!modal) return;
        const fix = (this.state.patchData || []).find(f => f.id === fixtureId);
        if (!fix) {
            window.API.showToast('Fixture not found in patch', 'error');
            return;
        }

        await this.loadProfiles();

        if (idInput) idInput.value = fix.id;
        if (idBadge) idBadge.textContent = fix.id;
        if (nameInput) nameInput.value = fix.name;
        if (addrInput) addrInput.value = fix.start_address;
        if (searchInput) searchInput.value = '';
        if (titleEl) titleEl.textContent = `✏️ Edit Fixture: ${fix.name}`;

        this.populateEditModalProfiles('', fix.profile_id);
        this.updateEditFixturePreview();

        modal.classList.add('show');
        if (nameInput) {
            setTimeout(() => {
                nameInput.focus();
                nameInput.select();
            }, 60);
        }
    },

    initProfileLibrary() {

        const searchInput = document.getElementById('profileSearchInput');
        const pillsContainer = document.getElementById('profileCatPills');

        if (searchInput) {
            searchInput.addEventListener('input', () => {
                this.renderProfileLibrary();
            });
        }

        if (pillsContainer) {
            pillsContainer.addEventListener('click', (e) => {
                const pill = e.target.closest('.cat-pill-btn');
                if (!pill) return;
                pillsContainer.querySelectorAll('.cat-pill-btn').forEach(btn => btn.classList.remove('active'));
                pill.classList.add('active');
                this.activeProfileCategory = pill.dataset.cat || 'ALL';
                this.renderProfileLibrary();
            });
        }

        this.renderProfileLibrary();
    },

    getFixtureImage(profileId, profileData) {
        const idLower = profileId.toLowerCase();
        const nameLower = (profileData.name || '').toLowerCase();
        const cat = (profileData.category || '').toLowerCase();

        // Specific profile ID matches
        if (idLower.includes('cob_par') || idLower.includes('cob par') || idLower === '3 channel cob par can' || idLower === '4 channel cob par can' || idLower === '3ch probe light') return '/static/images/fixtures/cob_par.jpg';
        if (idLower.includes('spider')) return '/static/images/fixtures/spider_beam.jpg';
        if (idLower.includes('beam_230') || idLower.includes('beam_260') || idLower.includes('hybrid_bsw')) return '/static/images/fixtures/beam_sharpy.jpg';
        if (idLower.includes('moving_head_beam')) return '/static/images/fixtures/beam_sharpy.jpg';
        if (idLower.includes('mini_wash') || idLower.includes('moving_head_wash')) return '/static/images/fixtures/moving_head_wash.jpg';
        if (idLower.includes('moving_head_spot')) return '/static/images/fixtures/moving_head_spot.jpg';
        if (idLower.includes('led_bar')) return '/static/images/fixtures/led_bar.jpg';
        if (idLower.includes('blinder')) return '/static/images/fixtures/blinder_cob.jpg';
        if (idLower.includes('atomic_strobe')) return '/static/images/fixtures/strobe_atomic.jpg';
        if (idLower.includes('derby')) return '/static/images/fixtures/derby_effect.jpg';
        if (idLower.includes('laser')) return '/static/images/fixtures/laser_rgb.jpg';
        if (idLower.includes('fog') || idLower.includes('hazer') || idLower.includes('co2')) return '/static/images/fixtures/fog_machine.jpg';
        if (idLower.includes('water_wave')) return '/static/images/fixtures/derby_effect.jpg';
        if (idLower.includes('pinspot')) return '/static/images/fixtures/par_led.jpg';
        if (idLower.includes('par_') || idLower.includes('par ') || idLower === 'flat par ') return '/static/images/fixtures/par_led.jpg';

        // Category-based fallbacks
        if (cat.includes('moving head')) return '/static/images/fixtures/moving_head_spot.jpg';
        if (cat.includes('par') || cat.includes('wash')) return '/static/images/fixtures/par_led.jpg';
        if (cat.includes('strobe') || cat.includes('effect')) return '/static/images/fixtures/strobe_atomic.jpg';
        if (cat.includes('atmospheric')) return '/static/images/fixtures/fog_machine.jpg';
        if (cat.includes('laser') || cat.includes('scanner')) return '/static/images/fixtures/laser_rgb.jpg';
        if (cat.includes('bar') || cat.includes('batten')) return '/static/images/fixtures/led_bar.jpg';
        if (cat.includes('blinder')) return '/static/images/fixtures/blinder_cob.jpg';

        // Name-based fallbacks
        if (nameLower.includes('fresnel') || nameLower.includes('house light')) return '/static/images/fixtures/cob_par.jpg';
        if (nameLower.includes('dimmer')) return '/static/images/fixtures/cob_par.jpg';

        return '/static/images/fixtures/par_led.jpg';
    },

    async renderProfileLibrary() {
        const grid = document.getElementById('profileLibraryGrid');
        const countLabel = document.getElementById('profileLibraryCount');
        const searchInput = document.getElementById('profileSearchInput');
        if (!grid) return;

        await this.loadProfiles();
        if (!this.allProfiles) return;

        const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
        const catFilter = this.activeProfileCategory || 'ALL';
        const entries = Object.entries(this.allProfiles);
        const total = entries.length;

        const filtered = entries.filter(([id, prof]) => {
            if (catFilter !== 'ALL' && prof.category !== catFilter) {
                return false;
            }

            if (!query) return true;

            const name = (prof.name || '').toLowerCase();
            const mfg = (prof.manufacturer || '').toLowerCase();
            const cat = (prof.category || '').toLowerCase();
            const idStr = id.toLowerCase();
            const chCount = `${prof.channel_count}ch`;

            if (name.includes(query) || mfg.includes(query) || cat.includes(query) || idStr.includes(query) || chCount.includes(query)) {
                return true;
            }

            if (Array.isArray(prof.channels)) {
                return prof.channels.some(ch => 
                    (ch.name || '').toLowerCase().includes(query) || 
                    (ch.type || '').toLowerCase().includes(query)
                );
            }
            return false;
        });

        if (countLabel) {
            countLabel.textContent = `(${filtered.length} of ${total} models available)`;
        }

        grid.innerHTML = '';

        if (filtered.length === 0) {
            const emptyDiv = document.createElement('div');
            emptyDiv.style.gridColumn = '1 / -1';
            emptyDiv.style.padding = '36px 20px';
            emptyDiv.style.textAlign = 'center';
            emptyDiv.style.color = 'var(--text-muted)';
            emptyDiv.style.fontSize = '0.9rem';
            emptyDiv.innerHTML = `
                <div style="font-size:1.5rem; margin-bottom:8px">🔍</div>
                <div>No fixture profiles match "<strong>${query}</strong>" ${catFilter !== 'ALL' ? `in category <em>${catFilter}</em>` : ''}.</div>
                <button class="btn-primary" id="btnClearProfileSearch" style="margin-top:14px; font-size:0.8rem; padding:6px 14px">Clear Filters</button>
            `;
            grid.appendChild(emptyDiv);

            const clearBtn = emptyDiv.querySelector('#btnClearProfileSearch');
            if (clearBtn) {
                clearBtn.addEventListener('click', () => {
                    if (searchInput) searchInput.value = '';
                    this.activeProfileCategory = 'ALL';
                    const pillsContainer = document.getElementById('profileCatPills');
                    if (pillsContainer) {
                        pillsContainer.querySelectorAll('.cat-pill-btn').forEach(b => {
                            b.classList.toggle('active', b.dataset.cat === 'ALL');
                        });
                    }
                    this.renderProfileLibrary();
                });
            }
            return;
        }

        filtered.forEach(([id, prof]) => {
            const card = document.createElement('div');
            card.className = 'profile-card';

            const channels = Array.isArray(prof.channels) ? prof.channels : [];
            const tagPreview = channels.slice(0, 8).map((ch, idx) => 
                `<span class="ch-tag">${idx + 1}: ${ch.name || ch.type}</span>`
            ).join('') + (channels.length > 8 ? `<span class="ch-tag">+${channels.length - 8} more</span>` : '');

            const fixtureImg = this.getFixtureImage(id, prof);

            card.innerHTML = `
                <div class="profile-card-body">
                    <div class="profile-card-img">
                        <img src="${fixtureImg}" alt="${prof.name}" loading="lazy">
                    </div>
                    <div class="profile-card-info">
                        <div class="profile-card-top">
                            <div>
                                <div class="profile-card-title">${prof.name}</div>
                                <div class="profile-card-meta">${prof.manufacturer} • ${prof.category || 'Stage Fixture'}</div>
                            </div>
                            <span class="profile-card-badge">${prof.channel_count} CH</span>
                        </div>
                        <div class="profile-ch-tags">
                            ${tagPreview}
                        </div>
                    </div>
                </div>
                <div class="profile-card-actions" style="display:flex; gap:6px; justify-content:flex-end">
                    <button class="btn-sm-action edit-profile-btn" data-profile-id="${id}" style="padding:4px 10px; font-size:0.75rem; color:var(--text-secondary); border-color:var(--border-primary)">✏️ Edit</button>
                    <button class="patch-quick-btn" data-profile-id="${id}">+ Patch Fixture</button>
                </div>
            `;

            const editProfileBtn = card.querySelector('.edit-profile-btn');
            if (editProfileBtn) {
                editProfileBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (window.FixtureBuilder && window.FixtureBuilder.editProfile) {
                        window.FixtureBuilder.editProfile(id);
                    }
                });
            }

            const patchBtn = card.querySelector('.patch-quick-btn');
            if (patchBtn) {
                patchBtn.addEventListener('click', () => {
                    this.openPatchModalWithProfile(id);
                });
            }

            grid.appendChild(card);
        });

    },

    initPageModal() {
        const openBtn = document.getElementById('openNewPageModal');
        const modal = document.getElementById('pageModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="pageModal"]');
        const saveBtn = document.getElementById('pageSaveBtn');

        if (openBtn) {
            openBtn.addEventListener('click', () => {
                this.populatePageFixtureChecklist();
                if (modal) modal.classList.add('show');
            });
        }

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', async () => {
                const idInput = document.getElementById('pageIdInput');
                const labelInput = document.getElementById('pageLabelInput');
                const page_id = idInput?.value.trim().toUpperCase().replace(/\s+/g, '_');
                const label = labelInput?.value.trim();

                if (!page_id || !label) {
                    window.API.showToast('Please enter both Page ID and Label', 'error');
                    return;
                }

                const checkedFids = [];
                document.querySelectorAll('.page-fix-checkbox:checked').forEach(cb => {
                    checkedFids.push(cb.value);
                });

                const res = await window.API.post('/api/presets/page', {
                    page_id: page_id,
                    label: label,
                    fixture_ids: checkedFids
                });

                if (res && res.success) {
                    window.API.showToast(`Page "${label}" created`, 'success');
                    if (modal) modal.classList.remove('show');
                    if (idInput) idInput.value = '';
                    if (labelInput) labelInput.value = '';
                    this.state.activePage = page_id;
                    await this.loadPlayback();
                    this.renderFilteredFixtures();
                } else {
                    window.API.showToast('Failed to create page', 'error');
                }
            });
        }
    },

    populatePageFixtureChecklist() {
        const container = document.getElementById('pageFixtureCheckboxes');
        if (!container || !this.state.patchData) return;
        container.innerHTML = '';

        this.state.patchData.forEach(fix => {
            const label = document.createElement('label');
            label.className = 'page-fixture-check-item';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'page-fix-checkbox';
            cb.value = fix.id;
            cb.checked = true;

            const txt = document.createElement('span');
            txt.textContent = `${fix.name} (${fix.start_address})`;

            label.appendChild(cb);
            label.appendChild(txt);
            container.appendChild(label);
        });
    },

    initEditPageModal() {
        const openBtn = document.getElementById('openEditPageModal');
        const modal = document.getElementById('editPageModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="editPageModal"]');
        const pageSelect = document.getElementById('editPageSelect');
        const labelInput = document.getElementById('editPageLabelInput');
        const checkboxesContainer = document.getElementById('editPageFixtureCheckboxes');
        const selAllBtn = document.getElementById('btnEditPageSelectAll');
        const deselAllBtn = document.getElementById('btnEditPageDeselectAll');
        const saveBtn = document.getElementById('btnSavePageChanges');
        const deleteBtn = document.getElementById('btnDeletePage');

        const populateForSelectedPage = () => {
            if (!pageSelect) return;
            const pageId = pageSelect.value;
            const pageData = this.state.presetsData?.pages?.[pageId];
            if (!pageData) return;

            if (labelInput) labelInput.value = pageData.label || pageId;
            
            if (checkboxesContainer && this.state.patchData) {
                checkboxesContainer.innerHTML = '';
                const assignedSet = new Set(pageData.fixture_ids || []);
                this.state.patchData.forEach(fix => {
                    const label = document.createElement('label');
                    label.className = 'page-fixture-check-item';

                    const cb = document.createElement('input');
                    cb.type = 'checkbox';
                    cb.className = 'edit-page-fix-checkbox';
                    cb.value = fix.id;
                    cb.checked = assignedSet.has(fix.id);

                    const txt = document.createElement('span');
                    txt.textContent = `${fix.name} (Ch ${fix.start_address}) [${fix.profile_name || fix.profile_id}]`;

                    label.appendChild(cb);
                    label.appendChild(txt);
                    checkboxesContainer.appendChild(label);
                });
            }

            if (deleteBtn) {
                deleteBtn.style.display = (pageId === '_ALL') ? 'none' : 'block';
            }
        };

        if (pageSelect) {
            pageSelect.addEventListener('change', populateForSelectedPage);
        }

        if (selAllBtn) {
            selAllBtn.addEventListener('click', () => {
                document.querySelectorAll('.edit-page-fix-checkbox').forEach(cb => cb.checked = true);
            });
        }
        if (deselAllBtn) {
            deselAllBtn.addEventListener('click', () => {
                document.querySelectorAll('.edit-page-fix-checkbox').forEach(cb => cb.checked = false);
            });
        }

        const openModal = (targetPageId = null) => {
            if (!this.state.presetsData || !this.state.presetsData.pages) return;
            if (pageSelect) {
                pageSelect.innerHTML = '';
                for (const [k, p] of Object.entries(this.state.presetsData.pages)) {
                    const opt = document.createElement('option');
                    opt.value = k;
                    opt.textContent = `${p.label || k} (${k})`;
                    pageSelect.appendChild(opt);
                }
                pageSelect.value = targetPageId || this.state.activePage || Object.keys(this.state.presetsData.pages)[0];
            }
            populateForSelectedPage();
            if (modal) modal.classList.add('show');
            if (labelInput) setTimeout(() => { labelInput.focus(); labelInput.select(); }, 60);
        };

        this.openEditPageModalForPage = openModal;

        if (openBtn) {
            openBtn.addEventListener('click', () => openModal(this.state.activePage));
        }

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', async () => {
                const pageId = pageSelect?.value;
                if (!pageId) return;
                const newLabel = labelInput?.value.trim() || pageId;
                const checkedFids = [];
                document.querySelectorAll('.edit-page-fix-checkbox:checked').forEach(cb => {
                    checkedFids.push(cb.value);
                });

                const res = await window.API.post('/api/presets/page/update', {
                    page_id: pageId,
                    label: newLabel,
                    fixture_ids: checkedFids
                });

                if (res && res.success) {
                    window.API.showToast(`Page "${newLabel}" updated successfully`, 'success');
                    if (modal) modal.classList.remove('show');
                    await this.loadPlayback();
                    this.renderFilteredFixtures();
                } else {
                    window.API.showToast('Failed to update page', 'error');
                }
            });
        }

        if (deleteBtn) {
            deleteBtn.addEventListener('click', async () => {
                const pageId = pageSelect?.value;
                if (!pageId || pageId === '_ALL') return;
                if (confirm(`Are you sure you want to delete page "${pageId}"? Scenes and switches inside this page will be removed, but your patched fixtures will remain intact.`)) {
                    const res = await window.API.del(`/api/presets/page/${pageId}`);
                    if (res && res.success) {
                        window.API.showToast(`Page "${pageId}" deleted`, 'info');
                        if (modal) modal.classList.remove('show');
                        this.state.activePage = '_ALL';
                        await this.loadPlayback();
                        this.renderFilteredFixtures();
                    } else {
                        window.API.showToast('Failed to delete page', 'error');
                    }
                }
            });
        }
    },

    initGroupModal() {
        const openBtn = document.getElementById('openNewGroupBtn');
        const modal = document.getElementById('groupModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="groupModal"]');
        const idInput = document.getElementById('groupModalId');
        const nameInput = document.getElementById('groupModalName');
        const colorInput = document.getElementById('groupModalColor');
        const checkboxesContainer = document.getElementById('groupFixtureCheckboxes');
        const selAllBtn = document.getElementById('btnGroupSelectAll');
        const deselAllBtn = document.getElementById('btnGroupDeselectAll');
        const saveBtn = document.getElementById('btnSaveGroup');
        const deleteBtn = document.getElementById('btnDeleteGroup');
        const titleEl = document.getElementById('groupModalTitle');

        const populateFixtures = (selectedIds = []) => {
            if (!checkboxesContainer) return;
            checkboxesContainer.innerHTML = '';
            const patch = this.state.patchData || [];
            if (patch.length === 0) {
                checkboxesContainer.innerHTML = '<div style="font-size:0.75rem; color:var(--text-muted); padding:6px">No fixtures patched yet</div>';
                return;
            }
            const selSet = new Set(selectedIds);
            patch.forEach(fix => {
                const label = document.createElement('label');
                label.className = 'page-fixture-check-item';

                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.className = 'group-fix-checkbox';
                cb.value = fix.id;
                cb.checked = selSet.has(fix.id);

                const txt = document.createElement('span');
                txt.textContent = `${fix.name} (Ch ${fix.start_address}) • ${fix.profile_name || fix.profile_id}`;

                label.appendChild(cb);
                label.appendChild(txt);
                checkboxesContainer.appendChild(label);
            });
        };

        const openModal = (groupId = null) => {
            if (!modal) return;
            if (groupId) {
                const grp = (this.state.groupsData || []).find(g => g.id === groupId);
                if (!grp) return;
                if (idInput) idInput.value = grp.id;
                if (nameInput) nameInput.value = grp.name;
                if (colorInput) colorInput.value = grp.color || '#58a6ff';
                if (titleEl) titleEl.textContent = `⚙️ Edit Group: ${grp.name}`;
                if (deleteBtn) deleteBtn.style.display = 'block';
                populateFixtures(grp.fixture_ids || []);
            } else {
                if (idInput) idInput.value = '';
                if (nameInput) nameInput.value = '';
                if (colorInput) colorInput.value = '#58a6ff';
                if (titleEl) titleEl.textContent = '📁 New Fixture Group';
                if (deleteBtn) deleteBtn.style.display = 'none';
                populateFixtures(this.state.selectedFixtures || []);
            }
            modal.classList.add('show');
            if (nameInput) setTimeout(() => { nameInput.focus(); nameInput.select(); }, 60);
        };

        this.openGroupModal = openModal;

        if (openBtn) {
            openBtn.addEventListener('click', () => openModal(null));
        }

        if (selAllBtn) {
            selAllBtn.addEventListener('click', () => {
                document.querySelectorAll('.group-fix-checkbox').forEach(cb => cb.checked = true);
            });
        }

        if (deselAllBtn) {
            deselAllBtn.addEventListener('click', () => {
                document.querySelectorAll('.group-fix-checkbox').forEach(cb => cb.checked = false);
            });
        }

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', async () => {
                const name = nameInput?.value?.trim();
                const color = colorInput?.value || '#58a6ff';
                const fids = Array.from(document.querySelectorAll('.group-fix-checkbox:checked')).map(cb => cb.value);
                const gid = idInput?.value?.trim();

                if (!name) {
                    window.API.showToast('Please enter a group name', 'error');
                    return;
                }

                if (gid) {
                    const res = await window.API.post('/api/groups/update', {
                        id: gid,
                        name: name,
                        fixture_ids: fids,
                        color: color
                    });
                    if (res && !res.error) {
                        window.API.showToast(`Group "${name}" updated`, 'success');
                        if (modal) modal.classList.remove('show');
                        await this.loadGroups();
                    } else {
                        window.API.showToast(res?.error || 'Failed to update group', 'error');
                    }
                } else {
                    const res = await window.API.post('/api/groups', {
                        name: name,
                        fixture_ids: fids,
                        color: color
                    });
                    if (res && !res.error) {
                        window.API.showToast(`Group "${name}" created`, 'success');
                        if (modal) modal.classList.remove('show');
                        await this.loadGroups();
                    } else {
                        window.API.showToast(res?.error || 'Failed to create group', 'error');
                    }
                }
            });
        }

        if (deleteBtn) {
            deleteBtn.addEventListener('click', async () => {
                const gid = idInput?.value?.trim();
                const name = nameInput?.value || 'this group';
                if (!gid) return;
                if (confirm(`Delete group "${name}"? Patched fixtures will not be deleted.`)) {
                    const res = await window.API.del(`/api/groups/${gid}`);
                    if (res && res.success) {
                        window.API.showToast(`Group "${name}" deleted`, 'info');
                        if (modal) modal.classList.remove('show');
                        await this.loadGroups();
                    } else {
                        window.API.showToast('Failed to delete group', 'error');
                    }
                }
            });
        }
    },

    initRecordSceneModal() {
        const modal = document.getElementById('recordSceneModal');
        const btnRecScene = document.getElementById('btnRecordScene');
        const btnRecSwitch = document.getElementById('btnRecordSwitch');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="recordSceneModal"]');
        const title = document.getElementById('recModalTitle');
        const pageSelect = document.getElementById('recPageSelect');
        const typeSelect = document.getElementById('recTypeSelect');
        const nameInput = document.getElementById('recNameInput');
        const colorInput = document.getElementById('recColorInput');
        const fadeRow = document.getElementById('recFadeRow');
        const fadeInput = document.getElementById('recFadeInput');
        const scopeSelect = document.getElementById('recScopeSelect');
        const previewBox = document.getElementById('recSummaryPreview');
        const saveBtn = document.getElementById('btnSaveRecordedCue');

        const updateTypeUI = () => {
            const isSwitch = (typeSelect?.value === 'switch');
            if (fadeRow) fadeRow.style.display = isSwitch ? 'none' : 'block';
            if (title) title.textContent = isSwitch ? '⚡ Record Switch (Additive Toggle)' : '🔴 Record Scene (Mutually Exclusive)';
            if (colorInput && !colorInput.dataset.userModified) {
                colorInput.value = isSwitch ? '#f85149' : '#58a6ff';
            }
        };

        if (typeSelect) {
            typeSelect.addEventListener('change', () => {
                updateTypeUI();
                updateLivePreview();
            });
        }

        document.querySelectorAll('.rec-swatch').forEach(sw => {
            sw.addEventListener('click', () => {
                if (colorInput) {
                    colorInput.value = sw.dataset.color;
                    colorInput.dataset.userModified = 'true';
                }
            });
        });

        const updateLivePreview = async () => {
            if (!previewBox) return;
            const page = pageSelect?.value || this.state.activePage;
            const scope = scopeSelect?.value || 'all_active';
            previewBox.textContent = 'Fetching current output levels...';
            
            try {
                const data = await window.API.get(`/api/engine/live_look?page=${page}&scope=${scope}`);
                if (!data || Object.keys(data).length === 0) {
                    previewBox.innerHTML = '<span style="color:var(--accent-yellow)">⚠️ No active levels found for this scope. Select fixtures and raise dimmers or colors to record.</span>';
                    return;
                }

                let html = '';
                for (const [fid, channels] of Object.entries(data)) {
                    const fix = this.state.patchData?.find(f => f.id === fid);
                    const name = fix ? fix.name : fid;
                    const chList = Object.entries(channels).map(([k, v]) => `${k}:${v}`).join(', ');
                    html += `<div style="margin-bottom:3px"><strong>${name}</strong>: <span style="color:var(--accent-blue)">${chList}</span></div>`;
                }
                previewBox.innerHTML = html;
            } catch (e) {
                previewBox.textContent = 'Error loading preview.';
            }
        };

        if (scopeSelect) scopeSelect.addEventListener('change', updateLivePreview);
        if (pageSelect) pageSelect.addEventListener('change', updateLivePreview);

        const openRecordModal = (isSwitch = false) => {
            if (!this.state.presetsData?.pages) return;
            if (pageSelect) {
                pageSelect.innerHTML = '';
                for (const [k, p] of Object.entries(this.state.presetsData.pages)) {
                    const opt = document.createElement('option');
                    opt.value = k;
                    opt.textContent = `${p.label || k} (${k})`;
                    pageSelect.appendChild(opt);
                }
                pageSelect.value = this.state.activePage || Object.keys(this.state.presetsData.pages)[0];
            }

            if (typeSelect) typeSelect.value = isSwitch ? 'switch' : 'scene';
            if (nameInput) nameInput.value = '';
            if (colorInput) {
                colorInput.dataset.userModified = '';
                colorInput.value = isSwitch ? '#f85149' : '#58a6ff';
            }
            if (fadeInput) fadeInput.value = this.state.fadeTime ? this.state.fadeTime.toFixed(1) : '1.5';

            updateTypeUI();
            updateLivePreview();

            if (modal) modal.classList.add('show');
            if (nameInput) setTimeout(() => nameInput.focus(), 60);
        };

        this.openRecordModal = openRecordModal;

        if (btnRecScene) btnRecScene.addEventListener('click', () => openRecordModal(false));
        if (btnRecSwitch) btnRecSwitch.addEventListener('click', () => openRecordModal(true));

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', async () => {
                const page = pageSelect?.value;
                const label = nameInput?.value.trim();
                const isSwitch = (typeSelect?.value === 'switch');
                const color = colorInput?.value || (isSwitch ? '#f85149' : '#58a6ff');
                const fadeTime = parseFloat(fadeInput?.value || 1.0);
                const scope = scopeSelect?.value || 'all_active';

                if (!page || !label) {
                    window.API.showToast('Please enter a Cue Name / Label', 'error');
                    return;
                }

                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';

                const res = await window.API.post('/api/presets/record', {
                    page: page,
                    label: label,
                    color: color,
                    fade_time: fadeTime,
                    is_switch: isSwitch,
                    scope: scope
                });

                saveBtn.disabled = false;
                saveBtn.textContent = '💾 Record to Console';

                if (res && res.success) {
                    window.API.showToast(`${isSwitch ? 'Switch' : 'Scene'} "${label}" recorded to page "${page}"!`, 'success');
                    if (modal) modal.classList.remove('show');
                    this.state.activePage = page;
                    await this.loadPlayback();
                } else {
                    window.API.showToast('Failed to record cue', 'error');
                }
            });
        }
    },

    initEditSceneModal() {
        const modal = document.getElementById('editSceneModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="editSceneModal"]');
        const title = document.getElementById('editCueModalTitle');
        const pageInput = document.getElementById('editCuePage');
        const idInput = document.getElementById('editCueId');
        const isSwitchInput = document.getElementById('editCueIsSwitch');
        const nameInput = document.getElementById('editCueNameInput');
        const fadeRow = document.getElementById('editCueFadeRow');
        const fadeInput = document.getElementById('editCueFadeInput');
        const colorInput = document.getElementById('editCueColorInput');
        const overwriteChk = document.getElementById('chkOverwriteCueLook');
        const saveBtn = document.getElementById('btnSaveCueChanges');
        const deleteBtn = document.getElementById('btnDeleteCueFromModal');

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        // Pro Scene Editor Sub-Tabs
        const modalTabs = document.querySelectorAll('#editSceneModalTabs .modal-tab-btn');
        modalTabs.forEach(t => {
            t.addEventListener('click', () => {
                modalTabs.forEach(btn => btn.classList.remove('active'));
                t.classList.add('active');
                const target = t.dataset.tab;
                document.querySelectorAll('#editSceneModal .edit-tab-content').forEach(c => c.classList.remove('active'));
                if (target === 'general') document.getElementById('editTabGeneral')?.classList.add('active');
                if (target === 'fixtures') document.getElementById('editTabFixtures')?.classList.add('active');
                if (target === 'motion') document.getElementById('editTabMotion')?.classList.add('active');
            });
        });

        // Speed snap buttons
        document.querySelectorAll('.edit-fade-snap').forEach(b => {
            b.addEventListener('click', () => {
                const fVal = b.dataset.fade;
                if (fadeInput) fadeInput.value = fVal;
                const disp = document.getElementById('editCueFadeDisplay');
                if (disp) disp.textContent = `${fVal}s`;
            });
        });
        if (fadeInput) {
            fadeInput.addEventListener('input', () => {
                const disp = document.getElementById('editCueFadeDisplay');
                if (disp) disp.textContent = `${fadeInput.value}s`;
            });
        }

        // Color swatches
        document.querySelectorAll('.rec-swatch-bar .edit-swatch').forEach(sw => {
            sw.addEventListener('click', () => {
                if (colorInput) {
                    colorInput.value = sw.dataset.color;
                    document.querySelectorAll('.rec-swatch-bar .edit-swatch').forEach(s => s.classList.remove('active'));
                    sw.classList.add('active');
                }
            });
        });

        // FX Sliders
        const fxWaveSelect = document.getElementById('editCueFxWave');
        const fxSpeedSlider = document.getElementById('editCueFxSpeed');
        const fxSizeSlider = document.getElementById('editCueFxSize');
        const fxSpeedV = document.getElementById('editCueFxSpeedV');
        const fxSizeV = document.getElementById('editCueFxSizeV');

        if (fxSpeedSlider && fxSpeedV) {
            fxSpeedSlider.addEventListener('input', () => {
                fxSpeedV.textContent = `${fxSpeedSlider.value} BPM`;
            });
        }
        if (fxSizeSlider && fxSizeV) {
            fxSizeSlider.addEventListener('input', () => {
                fxSizeV.textContent = `${fxSizeSlider.value}%`;
            });
        }

        let currentCueValues = {};
        const renderFixtureList = (valuesObj) => {
            currentCueValues = JSON.parse(JSON.stringify(valuesObj || {}));
            const fixList = document.getElementById('editSceneFixtureList');
            const fixCountBadge = document.getElementById('editSceneFixCount');
            if (!fixList) return;
            fixList.innerHTML = '';

            const allFixtures = this.getVisibleFixtures();
            const fixMap = {};
            allFixtures.forEach(f => { fixMap[f.id] = f; });

            const fids = Object.keys(currentCueValues);
            if (fixCountBadge) fixCountBadge.textContent = fids.length;

            if (fids.length === 0) {
                fixList.innerHTML = '<div style="color:var(--text-muted); font-size:0.75rem; text-align:center; padding:12px">No specific fixture levels stored in this cue. Click "🔴 Overwrite with stage output" to capture current look!</div>';
                return;
            }

            fids.forEach(fid => {
                const fixObj = fixMap[fid] || { name: fid, type: 'Fixture' };
                const vals = currentCueValues[fid] || {};
                const dim = vals.dimmer !== undefined ? `${Math.round((vals.dimmer / 255) * 100)}%` : '—';

                let colorTag = '';
                if (vals.red !== undefined || vals.green !== undefined || vals.blue !== undefined) {
                    const r = vals.red || 0, g = vals.green || 0, b = vals.blue || 0;
                    colorTag = `<span style="display:inline-block; width:12px; height:12px; border-radius:50%; background:rgb(${r},${g},${b}); border:1px solid #fff; vertical-align:middle; margin-right:4px"></span>`;
                } else if (vals.white || vals.amber) {
                    colorTag = `<span style="display:inline-block; width:12px; height:12px; border-radius:50%; background:#ffe0b2; border:1px solid #fff; vertical-align:middle; margin-right:4px"></span>`;
                }

                const row = document.createElement('div');
                row.className = 'edit-fixture-row';
                row.innerHTML = `
                    <div style="display:flex; align-items:center; gap:8px">
                        <input type="checkbox" class="fix-include-chk" data-fid="${fid}" checked style="cursor:pointer">
                        <div>
                            <span style="font-weight:700; font-size:0.8rem; color:var(--text-primary)">${fixObj.name}</span>
                            <span style="font-size:0.68rem; color:var(--text-muted); font-family:monospace; margin-left:6px">${fid}</span>
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:10px; font-size:0.75rem; color:var(--text-secondary)">
                        ${colorTag ? colorTag : ''}
                        <span>Dim: <strong style="color:var(--accent-yellow)">${dim}</strong></span>
                        ${vals.pan !== undefined ? `<span style="font-family:monospace; font-size:0.7rem; color:var(--text-muted)">Pan:${Math.round(vals.pan/255*100)}% Tilt:${Math.round(vals.tilt/255*100)}%</span>` : ''}
                    </div>
                `;

                row.querySelector('.fix-include-chk').addEventListener('change', (e) => {
                    if (!e.target.checked) {
                        delete currentCueValues[fid];
                    } else {
                        currentCueValues[fid] = vals;
                    }
                    if (fixCountBadge) fixCountBadge.textContent = Object.keys(currentCueValues).length;
                });

                fixList.appendChild(row);
            });
        };

        // Select All / Deselect All
        document.getElementById('btnEditSceneSelectAll')?.addEventListener('click', () => {
            document.querySelectorAll('#editSceneFixtureList .fix-include-chk').forEach(c => {
                c.checked = true;
                c.dispatchEvent(new Event('change'));
            });
        });
        document.getElementById('btnEditSceneDeselectAll')?.addEventListener('click', () => {
            document.querySelectorAll('#editSceneFixtureList .fix-include-chk').forEach(c => {
                c.checked = false;
                c.dispatchEvent(new Event('change'));
            });
        });

        // Live Stage Preview & Load into Programmer
        document.getElementById('btnPreviewCueLive')?.addEventListener('click', () => {
            const page = pageInput?.value;
            const cueId = idInput?.value;
            if (!page || !cueId) return;
            window.API.wsSend({ type: 'scene', page, name: cueId, fade_time: 0.5 });
            window.API.showToast(`Previewing "${nameInput?.value || cueId}" on stage & 3D`, 'info');
        });

        document.getElementById('btnLoadCueToProgrammer')?.addEventListener('click', () => {
            if (!currentCueValues || Object.keys(currentCueValues).length === 0) {
                window.API.showToast('No fixture levels stored in this cue', 'info');
                return;
            }
            Object.entries(currentCueValues).forEach(([fid, channels]) => {
                window.API.wsSend({ type: 'programmer', fixture_id: fid, channels });
            });
            window.API.showToast('Look loaded into Programmer! Tweak colors & pan/tilt on right panel', 'success');
        });

        const openModal = (pageKey, cueId, cueObj, isSwitch = false) => {
            if (pageInput) pageInput.value = pageKey;
            if (idInput) idInput.value = cueId;
            if (isSwitchInput) isSwitchInput.value = isSwitch ? 'true' : 'false';
            if (nameInput) nameInput.value = cueObj.label || cueId;
            if (colorInput) colorInput.value = cueObj.color || (isSwitch ? '#f85149' : '#58a6ff');
            if (fadeInput) fadeInput.value = cueObj.fade_time !== undefined ? cueObj.fade_time : 1.5;
            const disp = document.getElementById('editCueFadeDisplay');
            if (disp) disp.textContent = `${fadeInput ? fadeInput.value : 1.5}s`;
            if (overwriteChk) overwriteChk.checked = false;

            if (fadeRow) fadeRow.style.display = isSwitch ? 'none' : 'block';
            if (title) title.textContent = `✏️ Pro Editor: ${isSwitch ? 'Switch' : 'Scene'} "${cueObj.label || cueId}"`;

            // Reset sub-tab to general
            modalTabs.forEach(b => b.classList.toggle('active', b.dataset.tab === 'general'));
            document.querySelectorAll('#editSceneModal .edit-tab-content').forEach(c => c.classList.remove('active'));
            document.getElementById('editTabGeneral')?.classList.add('active');

            // Set FX
            if (fxWaveSelect) fxWaveSelect.value = cueObj.fx?.wave || 'off';
            if (fxSpeedSlider) {
                fxSpeedSlider.value = cueObj.fx?.speed_bpm || 40;
                if (fxSpeedV) fxSpeedV.textContent = `${cueObj.fx?.speed_bpm || 40} BPM`;
            }
            if (fxSizeSlider) {
                fxSizeSlider.value = cueObj.fx?.size || 50;
                if (fxSizeV) fxSizeV.textContent = `${cueObj.fx?.size || 50}%`;
            }

            // Highlight matching color swatch
            document.querySelectorAll('.rec-swatch-bar .edit-swatch').forEach(sw => {
                sw.classList.toggle('active', sw.dataset.color.toLowerCase() === (cueObj.color || '').toLowerCase());
            });

            // Populate Fixtures
            renderFixtureList(cueObj.values);

            if (modal) modal.classList.add('show');
            if (nameInput) setTimeout(() => { nameInput.focus(); nameInput.select(); }, 60);
        };

        this.openEditSceneModal = openModal;

        if (saveBtn) {
            saveBtn.addEventListener('click', async () => {
                const page = pageInput?.value;
                const cueId = idInput?.value;
                const isSwitch = (isSwitchInput?.value === 'true');
                const label = nameInput?.value.trim() || cueId;
                const color = colorInput?.value;
                const fadeTime = parseFloat(fadeInput?.value || 1.0);
                const overwriteLook = overwriteChk?.checked || false;

                if (!page || !cueId) return;

                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';

                const fxWave = fxWaveSelect ? fxWaveSelect.value : 'off';
                const fxObj = (fxWave && fxWave !== 'off') ? {
                    wave: fxWave,
                    speed_bpm: parseInt(fxSpeedSlider?.value || 40),
                    size: parseInt(fxSizeSlider?.value || 50)
                } : null;

                const res = await window.API.post('/api/presets/scene/update', {
                    page: page,
                    scene_id: cueId,
                    label: label,
                    color: color,
                    fade_time: fadeTime,
                    is_switch: isSwitch,
                    overwrite_look: overwriteLook,
                    values: overwriteLook ? null : currentCueValues,
                    fx: fxObj
                });

                saveBtn.disabled = false;
                saveBtn.textContent = '💾 Save Changes';

                if (res && res.success) {
                    window.API.showToast(`${isSwitch ? 'Switch' : 'Scene'} "${label}" updated!${overwriteLook ? ' (Look Captured)' : ''}`, 'success');
                    if (modal) modal.classList.remove('show');
                    await this.loadPlayback();
                } else {
                    window.API.showToast('Failed to update cue', 'error');
                }
            });
        }

        if (deleteBtn) {
            deleteBtn.addEventListener('click', async () => {
                const page = pageInput?.value;
                const cueId = idInput?.value;
                const isSwitch = (isSwitchInput?.value === 'true');
                const label = nameInput?.value || cueId;
                if (!page || !cueId) return;

                if (confirm(`Delete ${isSwitch ? 'switch' : 'scene'} "${label}" from page "${page}"?`)) {
                    await window.API.del(`/api/presets/scene/${page}/${cueId}?is_switch=${isSwitch}`);
                    window.API.showToast(`Deleted "${label}"`, 'info');
                    if (modal) modal.classList.remove('show');
                    await this.loadPlayback();
                }
            });
        }
    },

    initShowfileModal() {
        const openBtn = document.getElementById('openShowfileModal');
        const modal = document.getElementById('showfileModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="showfileModal"]');
        const btnSave = document.getElementById('btnSaveSetupToLibrary');
        const btnExport = document.getElementById('btnExportShowfile');
        const btnApplyImport = document.getElementById('btnApplyImportedShowfile');
        const btnRefresh = document.getElementById('btnRefreshSetupsList');
        const nameInput = document.getElementById('saveSetupNameInput');
        const fileInput = document.getElementById('importShowfileInput');

        if (openBtn) {
            openBtn.addEventListener('click', () => {
                this.loadSavedSetupsList();
                if (modal) modal.classList.add('show');
            });
        }

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        if (btnRefresh) {
            btnRefresh.addEventListener('click', () => this.loadSavedSetupsList());
        }

        if (btnSave) {
            btnSave.addEventListener('click', async () => {
                const name = nameInput?.value.trim();
                if (!name) {
                    window.API.showToast('Please enter a setup name', 'error');
                    return;
                }
                const res = await window.API.post('/api/setups/save', { name });
                if (res && res.success) {
                    window.API.showToast(`✅ Setup "${res.name}" saved to library`, 'success');
                    if (nameInput) nameInput.value = '';
                    this.loadSavedSetupsList();
                } else {
                    window.API.showToast(`Error: ${res?.error || 'Failed to save setup'}`, 'error');
                }
            });
        }

        if (btnExport) {
            btnExport.addEventListener('click', async () => {
                const data = await window.API.get('/api/setup/export');
                if (!data) return;
                const jsonStr = JSON.stringify(data, null, 2);
                const blob = new Blob([jsonStr], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                const ts = new Date().toISOString().slice(0, 10);
                a.href = url;
                a.download = `church_showfile_${ts}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                window.API.showToast('📥 Showfile exported and downloaded', 'success');
            });
        }

        if (btnApplyImport) {
            btnApplyImport.addEventListener('click', async () => {
                const file = fileInput?.files?.[0];
                if (!file) {
                    window.API.showToast('Please choose a .json showfile to import', 'error');
                    return;
                }
                const reader = new FileReader();
                reader.onload = async (e) => {
                    try {
                        const parsed = JSON.parse(e.target.result);
                        if (!parsed || (typeof parsed !== 'object')) {
                            throw new Error('Invalid JSON file format');
                        }
                        const res = await window.API.post('/api/setup/import', parsed);
                        if (res && res.success) {
                            window.API.showToast(`✅ Showfile "${parsed.name || file.name}" applied! (${res.fixture_count} fixtures, ${res.page_count} pages)`, 'success');
                            if (modal) modal.classList.remove('show');
                            if (fileInput) fileInput.value = '';
                            await this.reloadAllConsoleUI();
                        } else {
                            window.API.showToast(`Error: ${res?.error || 'Failed to apply showfile'}`, 'error');
                        }
                    } catch (err) {
                        window.API.showToast(`Failed to parse file: ${err.message}`, 'error');
                    }
                };
                reader.readAsText(file);
            });
        }
    },

    async loadSavedSetupsList() {
        const container = document.getElementById('savedSetupsContainer');
        if (!container) return;
        container.innerHTML = '<div style="font-size:0.75rem; color:var(--text-muted); padding:10px; text-align:center">Loading saved setups...</div>';

        const setups = await window.API.get('/api/setups');
        if (!setups || !Array.isArray(setups) || setups.length === 0) {
            container.innerHTML = `
                <div style="text-align:center; padding:20px; color:var(--text-muted); font-size:0.8rem">
                    <div>📁 No saved setups found in library yet.</div>
                    <div style="font-size:0.72rem; margin-top:4px">Type a name above and click "Save Setup" to create your first saved preset!</div>
                </div>
            `;
            return;
        }

        container.innerHTML = '';
        setups.forEach(s => {
            const card = document.createElement('div');
            card.className = 'setup-card';

            const dateStr = s.created_at ? new Date(s.created_at).toLocaleString() : '';

            card.innerHTML = `
                <div>
                    <div class="setup-card-name">${s.name}</div>
                    <div class="setup-card-meta">
                        <span>📅 ${dateStr}</span> • 
                        <span style="color:var(--accent-blue)">${s.fixture_count} Fixtures</span> • 
                        <span>${s.page_count} Pages (${s.cue_count} Cues)</span>
                    </div>
                </div>
                <div class="setup-card-actions">
                    <button class="btn-primary btn-load-setup" style="padding:4px 10px; font-size:0.75rem; font-weight:700">📂 Load</button>
                    <button class="btn-danger btn-del-setup" style="padding:4px 8px; font-size:0.75rem">🗑️</button>
                </div>
            `;

            const loadBtn = card.querySelector('.btn-load-setup');
            if (loadBtn) {
                loadBtn.addEventListener('click', async () => {
                    if (confirm(`Load setup "${s.name}"? This will update live patch, pages, scenes, and presets.`)) {
                        loadBtn.disabled = true;
                        loadBtn.textContent = 'Loading...';
                        const res = await window.API.post('/api/setups/load', { filename: s.filename });
                        if (res && res.success) {
                            window.API.showToast(`✅ Setup "${s.name}" loaded into console!`, 'success');
                            const modal = document.getElementById('showfileModal');
                            if (modal) modal.classList.remove('show');
                            await this.reloadAllConsoleUI();
                        } else {
                            window.API.showToast(`Error: ${res?.error || 'Failed to load setup'}`, 'error');
                            loadBtn.disabled = false;
                            loadBtn.textContent = '📂 Load';
                        }
                    }
                });
            }

            const delBtn = card.querySelector('.btn-del-setup');
            if (delBtn) {
                delBtn.addEventListener('click', async () => {
                    if (confirm(`Delete saved setup "${s.name}" from library?`)) {
                        await window.API.del(`/api/setups/${s.filename}`);
                        window.API.showToast(`Setup "${s.name}" deleted`, 'info');
                        this.loadSavedSetupsList();
                    }
                });
            }

            container.appendChild(card);
        });
    },

    initOutputInterfaceModal() {
        const modal = document.getElementById('outputInterfaceModal');
        const openBtnRibbon = document.getElementById('openInterfaceModalBtn');
        const openBtnDmx = document.getElementById('openInterfaceModalDmxBtn');
        const statusBadge = document.getElementById('statusBadge');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="outputInterfaceModal"]');

        const modeCards = document.querySelectorAll('.iface-mode-card');
        const artnetSection = document.getElementById('ifaceArtnetSection');
        const serialSection = document.getElementById('ifaceSerialSection');
        const virtualNotice = document.getElementById('ifaceVirtualNotice');

        const adapterSelect = document.getElementById('ifaceAdapterSelect');
        const targetIpInput = document.getElementById('ifaceTargetIp');
        const portInput = document.getElementById('ifacePort');
        const universeInput = document.getElementById('ifaceUniverse');
        const subnetInput = document.getElementById('ifaceSubnet');
        const netInput = document.getElementById('ifaceNet');
        const serialPortSelect = document.getElementById('ifaceSerialPortSelect');
        const serialIndexInput = document.getElementById('ifaceSerialIndex');
        const ftdiStatusBadge = document.getElementById('ifaceFtdiStatusBadge');

        const diagStatus = document.getElementById('ifaceDiagStatus');
        const diagFps = document.getElementById('ifaceDiagFps');
        const diagFrames = document.getElementById('ifaceDiagFrames');

        const testFrameBtn = document.getElementById('btnSendTestFrame');
        const saveBtn = document.getElementById('btnSaveInterfaceConfig');
        const ipPresets = document.querySelectorAll('.iface-ip-preset');

        let currentMode = 'artnet';

        const updateSectionVisibility = (mode) => {
            currentMode = mode;
            modeCards.forEach(card => {
                if (card.dataset.mode === mode) card.classList.add('active');
                else card.classList.remove('active');
            });

            if (artnetSection) {
                artnetSection.style.display = (mode === 'artnet' || mode === 'both') ? 'block' : 'none';
            }
            if (serialSection) {
                serialSection.style.display = (mode === 'serial' || mode === 'both') ? 'block' : 'none';
            }
            if (virtualNotice) {
                virtualNotice.style.display = (mode === 'virtual') ? 'block' : 'none';
            }
        };

        const updateIpPresetButtons = (ip) => {
            ipPresets.forEach(btn => {
                const btnIp = btn.dataset.ip;
                if (btnIp === ip) btn.classList.add('active');
                else if (btnIp === 'custom' && ip !== '255.255.255.255' && ip !== '127.0.0.1') btn.classList.add('active');
                else btn.classList.remove('active');
            });
        };

        const loadInterfaceStatus = async () => {
            try {
                const data = await window.API.get('/api/interface/status');
                if (!data) return;

                currentMode = data.mode || 'artnet';
                updateSectionVisibility(currentMode);

                if (targetIpInput) targetIpInput.value = data.target_ip || '255.255.255.255';
                if (portInput) portInput.value = data.port !== undefined ? data.port : 6454;
                if (universeInput) universeInput.value = data.universe !== undefined ? data.universe : 0;
                if (subnetInput) subnetInput.value = data.subnet !== undefined ? data.subnet : 0;
                if (netInput) netInput.value = data.net !== undefined ? data.net : 0;
                if (serialIndexInput) serialIndexInput.value = data.serial_index !== undefined ? data.serial_index : 0;

                // Populate COM ports dropdown (COM3, etc.)
                if (serialPortSelect) {
                    const currentCom = data.com_port || 'AUTO';
                    serialPortSelect.innerHTML = '<option value="AUTO">🔄 Auto-Detect (FTDI / COM Port)</option>';
                    if (Array.isArray(data.available_serial_ports)) {
                        data.available_serial_ports.forEach(sp => {
                            const opt = document.createElement('option');
                            opt.value = sp.port;
                            opt.textContent = `⚡ ${sp.port} — ${sp.description}`;
                            if (sp.port === currentCom) opt.selected = true;
                            serialPortSelect.appendChild(opt);
                        });
                    }
                    if (currentCom !== 'AUTO' && !Array.from(serialPortSelect.options).some(o => o.value === currentCom)) {
                        const opt = document.createElement('option');
                        opt.value = currentCom;
                        opt.textContent = `⚡ ${currentCom} (Saved)`;
                        opt.selected = true;
                        serialPortSelect.appendChild(opt);
                    }
                    serialPortSelect.value = currentCom;
                }

                updateIpPresetButtons(targetIpInput ? targetIpInput.value : '');

                // Populate network adapters dropdown
                if (adapterSelect && Array.isArray(data.available_interfaces)) {
                    adapterSelect.innerHTML = '';
                    data.available_interfaces.forEach(iface => {
                        const opt = document.createElement('option');
                        opt.value = iface.ip;
                        opt.textContent = `${iface.name}`;
                        if (iface.ip === data.target_ip) opt.selected = true;
                        adapterSelect.appendChild(opt);
                    });
                }

                if (ftdiStatusBadge) {
                    if (data.serial_connected) {
                        ftdiStatusBadge.textContent = `● Live (${data.active_com_port || data.com_port || 'USB'})`;
                        ftdiStatusBadge.style.color = 'var(--accent-green)';
                    } else if (data.ftdi_driver_installed) {
                        ftdiStatusBadge.textContent = 'USB / Serial Driver Ready';
                        ftdiStatusBadge.style.color = 'var(--accent-cyan)';
                    } else {
                        ftdiStatusBadge.textContent = 'USB Driver Not Found';
                        ftdiStatusBadge.style.color = 'var(--accent-yellow)';
                    }
                }

                if (diagStatus) {
                    if (data.connected) {
                        diagStatus.textContent = `● Online (${data.backend_name || 'Broadcasting'})`;
                        diagStatus.style.color = 'var(--accent-green)';
                    } else {
                        diagStatus.textContent = '○ Offline / Unplugged';
                        diagStatus.style.color = 'var(--accent-red)';
                    }
                }

                if (diagFps) {
                    const fps = data.fps !== undefined ? data.fps : 33.0;
                    const period = fps > 0 ? (1000 / fps).toFixed(1) : '30.3';
                    diagFps.textContent = `${fps} FPS · ${period}ms`;
                }

                if (diagFrames) {
                    diagFrames.textContent = `${(data.total_frames || 0).toLocaleString()} frames`;
                }
            } catch (err) {
                console.error('Failed to load output interface status:', err);
            }
        };

        const openModal = async () => {
            if (modal) {
                await loadInterfaceStatus();
                modal.classList.add('show');
            }
        };

        if (openBtnRibbon) openBtnRibbon.addEventListener('click', openModal);
        if (openBtnDmx) openBtnDmx.addEventListener('click', openModal);
        if (statusBadge) statusBadge.addEventListener('click', openModal);

        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
            });
        });

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('show');
            });
        }

        modeCards.forEach(card => {
            card.addEventListener('click', () => {
                const mode = card.dataset.mode;
                updateSectionVisibility(mode);
            });
        });

        ipPresets.forEach(btn => {
            btn.addEventListener('click', () => {
                const ip = btn.dataset.ip;
                if (ip === 'custom') {
                    if (targetIpInput) {
                        targetIpInput.focus();
                        targetIpInput.select();
                    }
                } else {
                    if (targetIpInput) targetIpInput.value = ip;
                }
                updateIpPresetButtons(targetIpInput ? targetIpInput.value : '');
            });
        });

        if (targetIpInput) {
            targetIpInput.addEventListener('input', () => {
                updateIpPresetButtons(targetIpInput.value.trim());
            });
        }

        if (adapterSelect) {
            adapterSelect.addEventListener('change', () => {
                if (adapterSelect.value === '127.0.0.1') {
                    if (targetIpInput) targetIpInput.value = '127.0.0.1';
                    updateIpPresetButtons('127.0.0.1');
                }
            });
        }

        if (testFrameBtn) {
            testFrameBtn.addEventListener('click', async () => {
                testFrameBtn.disabled = true;
                testFrameBtn.textContent = '📡 Sending...';
                try {
                    const res = await window.API.post('/api/interface/test_packet');
                    if (res && res.success) {
                        window.API.showToast(`📡 DMX Test frame dispatched via ${res.backend}`, 'success');
                        if (diagFrames && res.total_frames !== undefined) {
                            diagFrames.textContent = `${res.total_frames.toLocaleString()} frames`;
                        }
                    } else {
                        window.API.showToast('Test frame sent', 'info');
                    }
                } catch (e) {
                    window.API.showToast('Failed to send test frame', 'error');
                } finally {
                    testFrameBtn.disabled = false;
                    testFrameBtn.textContent = '📡 Send Test Frame';
                }
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', async () => {
                saveBtn.disabled = true;
                saveBtn.textContent = 'Applying...';
                try {
                    const payload = {
                        mode: currentMode,
                        target_ip: targetIpInput ? targetIpInput.value.trim() : '255.255.255.255',
                        port: portInput ? parseInt(portInput.value, 10) || 6454 : 6454,
                        universe: universeInput ? parseInt(universeInput.value, 10) || 0 : 0,
                        subnet: subnetInput ? parseInt(subnetInput.value, 10) || 0 : 0,
                        net: netInput ? parseInt(netInput.value, 10) || 0 : 0,
                        serial_index: serialIndexInput ? parseInt(serialIndexInput.value, 10) || 0 : 0,
                        com_port: serialPortSelect ? serialPortSelect.value : 'AUTO'
                    };

                    const res = await window.API.post('/api/interface/configure', payload);
                    if (res) {
                        window.API.showToast(`✅ Interface applied: ${res.backend_name || res.mode}`, 'success');
                        const statusLabel = document.getElementById('statusLabel');
                        if (statusLabel) {
                            statusLabel.textContent = res.backend_name || res.mode;
                        }
                        if (statusBadge) {
                            statusBadge.className = res.connected ? 'status-badge online clickable-badge' : 'status-badge offline clickable-badge';
                        }
                        if (modal) modal.classList.remove('show');
                    }
                } catch (err) {
                    window.API.showToast(`Error saving interface: ${err.message}`, 'error');
                } finally {
                    saveBtn.disabled = false;
                    saveBtn.textContent = '💾 Save & Apply Interface';
                }
            });
        }
    },

    async reloadAllConsoleUI() {
        this.state.selectedFixtures = [];
        await this.loadFixtures();
        await this.loadPlayback();
        await this.loadPalettes();
        if (window.DMXMonitor && window.DMXMonitor.init) {
            window.DMXMonitor.init();
        }
    },


    initSelectionBar() {
        const selAll = document.getElementById('selAllBtn');
        const selInvert = document.getElementById('selInvertBtn');
        const selClear = document.getElementById('selClearBtn');

        if (selAll) {
            selAll.addEventListener('click', () => {
                const visible = this.getVisibleFixtures();
                this.state.activeGroupId = null;
                this.state.selectedFixtures = visible.map(f => f.id);
                this.updateSelectionUI();
            });
        }
        if (selInvert) {
            selInvert.addEventListener('click', () => {
                const visible = this.getVisibleFixtures();
                const cur = new Set(this.state.selectedFixtures);
                this.state.activeGroupId = null;
                this.state.selectedFixtures = visible.filter(f => !cur.has(f.id)).map(f => f.id);
                this.updateSelectionUI();
            });
        }
        if (selClear) {
            selClear.addEventListener('click', () => {
                this.state.activeGroupId = null;
                this.state.selectedFixtures = [];
                this.updateSelectionUI();
            });
        }
    },

    initStageStrip() {
        const btnLocateAll = document.getElementById('stageStripLocateAll');
        const btnSelectAll = document.getElementById('stageStripSelectAll');

        if (btnLocateAll) {
            btnLocateAll.addEventListener('click', () => {
                const visible = this.getVisibleFixtures();
                visible.forEach(f => {
                    window.API.wsSend({ type: 'locate', fixture_id: f.id });
                });
                window.API.showToast(`💡 Flashing all ${visible.length} onstage fixtures (5s)`, 'info');
            });
        }

        if (btnSelectAll) {
            btnSelectAll.addEventListener('click', () => {
                const visible = this.getVisibleFixtures();
                this.state.activeGroupId = null;
                this.state.selectedFixtures = visible.map(f => f.id);
                this.updateSelectionUI();
                window.API.showToast(`Selected all ${visible.length} fixtures in programmer`, 'info');
            });
        }
    },

    renderStageStrip() {
        const track = document.getElementById('stageStripTrack');
        const badge = document.getElementById('stageStripActiveCount');
        if (!track) return;
        track.innerHTML = '';

        const visible = this.getVisibleFixtures();
        if (badge) {
            badge.textContent = `0 / ${visible.length} Active`;
        }

        if (visible.length === 0) {
            const empty = document.createElement('div');
            empty.style.fontSize = '0.72rem';
            empty.style.color = 'var(--text-muted)';
            empty.style.padding = '4px 8px';
            empty.textContent = 'No fixtures patched on this page';
            track.appendChild(empty);
            return;
        }

        visible.forEach(fix => {
            const cap = document.createElement('div');
            cap.className = 'stage-capsule';
            cap.dataset.fixtureId = fix.id;
            if (this.state.selectedFixtures.includes(fix.id)) {
                cap.classList.add('selected');
            }

            const glow = document.createElement('span');
            glow.className = 'stage-capsule-glow';
            glow.id = `stageGlow_${fix.id}`;

            const body = document.createElement('div');
            body.className = 'stage-capsule-body';

            const meta = document.createElement('div');
            meta.className = 'stage-capsule-meta';

            const idTag = document.createElement('span');
            idTag.className = 'stage-capsule-id';
            const allIndex = (this.state.patchData || []).findIndex(f => f.id === fix.id);
            idTag.textContent = `#${allIndex >= 0 ? allIndex + 1 : fix.start_address}`;

            const nameTag = document.createElement('span');
            nameTag.className = 'stage-capsule-name';
            nameTag.textContent = fix.name;
            nameTag.title = `${fix.name} (Ch ${fix.start_address})`;

            meta.appendChild(idTag);
            meta.appendChild(nameTag);
            body.appendChild(meta);

            const pctTag = document.createElement('span');
            pctTag.className = 'stage-capsule-pct';
            pctTag.id = `stagePct_${fix.id}`;
            pctTag.textContent = '0%';

            cap.appendChild(glow);
            cap.appendChild(body);
            cap.appendChild(pctTag);

            // Single click: select fixture
            cap.addEventListener('click', (e) => {
                this.state.activeGroupId = null;
                if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    const idx = this.state.selectedFixtures.indexOf(fix.id);
                    if (idx > -1) this.state.selectedFixtures.splice(idx, 1);
                    else this.state.selectedFixtures.push(fix.id);
                } else {
                    this.state.selectedFixtures = [fix.id];
                }
                this.updateSelectionUI();
            });

            // Double click: locate / flash fixture
            cap.addEventListener('dblclick', () => {
                window.API.wsSend({ type: 'locate', fixture_id: fix.id });
                window.API.showToast(`💡 Located ${fix.name} (5s)`, 'info');
            });

            track.appendChild(cap);
        });
    },

    getVisibleFixtures() {
        if (!this.state.patchData) return [];
        const page = this.state.presetsData?.pages?.[this.state.activePage];
        if (!page || this.state.activePage === '_ALL') {
            return this.state.patchData;
        }
        if (!page.fixture_ids || page.fixture_ids.length === 0) {
            return [];
        }
        const set = new Set(page.fixture_ids);
        return this.state.patchData.filter(f => set.has(f.id));
    },

    updateSelectionUI() {
        const count = this.state.selectedFixtures.length;
        const badge = document.getElementById('selectedCountBadge');
        if (badge) badge.textContent = `${count} Selected`;

        document.querySelectorAll('.fixture-card').forEach(card => {
            const fixId = card.dataset.fixtureId;
            if (this.state.selectedFixtures.includes(fixId)) {
                card.classList.add('selected-fixture');
            } else {
                card.classList.remove('selected-fixture');
            }
        });

        document.querySelectorAll('.stage-capsule').forEach(cap => {
            cap.classList.toggle('selected', this.state.selectedFixtures.includes(cap.dataset.fixtureId));
        });

        document.querySelectorAll('.group-card').forEach(c => {
            c.classList.toggle('selected-group', !!this.state.activeGroupId && c.dataset.groupId === this.state.activeGroupId);
        });

        const banner = document.getElementById('progTargetBanner');
        const bannerText = document.getElementById('progTargetText');
        if (bannerText) {
            if (count === 0) {
                bannerText.textContent = 'No Fixtures Selected — Select on left';
                if (banner) banner.style.opacity = '0.6';
            } else if (count === 1) {
                const fix = this.state.patchData.find(f => f.id === this.state.selectedFixtures[0]);
                const name = fix ? fix.name : this.state.selectedFixtures[0];
                const addr = fix ? fix.start_address : '?';
                bannerText.textContent = `Targeting: ${name} (Ch ${addr})`;
                if (banner) banner.style.opacity = '1';
            } else {
                const names = this.state.selectedFixtures.map(id => {
                    const fix = this.state.patchData.find(f => f.id === id);
                    return fix ? fix.name : id;
                }).slice(0, 3).join(', ');
                const suffix = count > 3 ? ` +${count - 3} more` : '';
                bannerText.textContent = `Targeting ${count} Fixtures: ${names}${suffix}`;
                if (banner) banner.style.opacity = '1';
            }
        }

        const parSection = document.getElementById('parControls');
        const moverSection = document.getElementById('moverControls');
        const dwSection = document.getElementById('parDualWhiteSection');

        let hasPars = false;
        let hasMovers = false;
        let hasDualWhite = false;
        let hasStrobe = false;

        this.state.selectedFixtures.forEach(id => {
            const fix = this.state.patchData.find(f => f.id === id);
            if (!fix) return;
            const pid = (fix.profile_id || '').toUpperCase();
            const channels = fix.channels || fix.profile?.channels || [];
            const chTypes = channels.map(c => (c.type || '').toLowerCase());
            if (pid.includes('PAR') || pid.includes('DIMMER') || pid.includes('FLAT') || pid.includes('COB') || chTypes.includes('dimmer')) hasPars = true;
            if (pid.includes('MOVING_HEAD') || pid.includes('BEAM') || pid.includes('SPOT') || pid.includes('MOVER') || chTypes.includes('pan')) hasMovers = true;
            if (chTypes.includes('amber') || pid.includes('COB') || pid.includes('DUAL WHITE') || pid.includes('BLINDER')) hasDualWhite = true;
            if (chTypes.includes('strobe') || chTypes.includes('shutter') || hasPars) hasStrobe = true;
        });

        const beamHint = document.getElementById('beamEmptyHint');
        if (parSection) parSection.style.display = hasPars ? 'block' : 'none';
        if (moverSection) moverSection.style.display = hasMovers ? 'block' : 'none';
        if (dwSection) dwSection.style.display = hasDualWhite || hasPars ? 'block' : 'none';
        if (beamHint) beamHint.style.display = (hasPars || hasMovers) ? 'none' : 'block';

        const parStrRow = document.getElementById('slParStrobe')?.closest('.color-slider-row');
        if (parStrRow) parStrRow.style.display = hasStrobe ? 'flex' : 'none';

        // Synchronize Right Panel sliders from live DMX levels of the first selected fixture
        if (this.state.selectedFixtures.length > 0 && this.state.lastPreData) {
            const firstFix = this.state.patchData.find(f => f.id === this.state.selectedFixtures[0]);
            if (firstFix) {
                const sAddr = firstFix.start_address;
                const chs = firstFix.channels || firstFix.profile?.channels || [];
                chs.forEach((ch, idx) => {
                    const chType = (ch.type || '').toLowerCase();
                    const val = this.state.lastPreData[sAddr - 1 + idx] || 0;
                    if (chType === 'dimmer') {
                        const s = document.getElementById('slParDimmer');
                        const v = document.getElementById('vParDimmer');
                        if (s) s.value = val;
                        if (v) v.textContent = val;
                    } else if (chType === 'amber' || chType === 'warm_white' || chType === 'ww') {
                        const s1 = document.getElementById('slParWW');
                        const v1 = document.getElementById('vParWW');
                        const s2 = document.getElementById('slWW');
                        const v2 = document.getElementById('vWW');
                        if (s1) s1.value = val;
                        if (v1) v1.textContent = val;
                        if (s2) s2.value = val;
                        if (v2) v2.textContent = val;
                    } else if (chType === 'white' || chType === 'cool_white' || chType === 'cw') {
                        const s1 = document.getElementById('slParCW');
                        const v1 = document.getElementById('vParCW');
                        const s2 = document.getElementById('slCW');
                        const v2 = document.getElementById('vCW');
                        const s3 = document.getElementById('slW');
                        const v3 = document.getElementById('vW');
                        if (s1) s1.value = val;
                        if (v1) v1.textContent = val;
                        if (s2) s2.value = val;
                        if (v2) v2.textContent = val;
                        if (s3) s3.value = val;
                        if (v3) v3.textContent = val;
                    } else if (chType === 'shutter' || chType === 'strobe') {
                        const s = document.getElementById('slParStrobe');
                        const v = document.getElementById('vParStrobe');
                        if (s) s.value = val;
                        if (v) v.textContent = val;
                    }
                });
            }
        }
        this.updateColorGroupPillsUI();
    },

    async loadPlayback() {
        const presets = await window.API.get('/api/presets');
        if (!presets || !presets.pages) return;
        this.state.presetsData = presets;

        if (!presets.pages[this.state.activePage]) {
            this.state.activePage = Object.keys(presets.pages)[0] || '_ALL';
        }

        this.renderPageTabBar(presets);
        this.renderPlaybackGrid(this.state.activePage);
    },

    renderPageTabBar(presets) {
        const bar = document.getElementById('pageTabBar');
        if (!bar || !presets || !presets.pages) return;
        bar.innerHTML = '';

        for (const [key, page] of Object.entries(presets.pages)) {
            const item = document.createElement('div');
            item.className = 'page-tab-item';
            if (key === this.state.activePage) item.classList.add('active');

            const label = document.createElement('span');
            label.textContent = page.label || key;

            const badge = document.createElement('span');
            badge.className = 'page-tab-badge';
            const cueCount = Object.keys(page.scenes || {}).length + Object.keys(page.switches || {}).length;
            badge.textContent = `${cueCount} cues`;

            item.appendChild(label);
            item.appendChild(badge);

            item.addEventListener('click', () => {
                this.state.activePage = key;
                bar.querySelectorAll('.page-tab-item').forEach(el => el.classList.remove('active'));
                item.classList.add('active');
                this.renderFilteredFixtures();
                this.renderPlaybackGrid(key);
            });

            bar.appendChild(item);
        }
    },

    renderPlaybackGrid(pageKey) {
        const presets = this.state.presetsData;
        if (!presets || !presets.pages) return;
        const page = presets.pages[pageKey];
        if (!page) return;

        const sceneGrid = document.getElementById('sceneGrid');
        const switchGrid = document.getElementById('switchGrid');
        if (sceneGrid) sceneGrid.innerHTML = '';
        if (switchGrid) switchGrid.innerHTML = '';

        // Render scenes
        const sceneEntries = Object.entries(page.scenes || {});
        const filter = this.state.sceneFilter || 'all';

        // Update counts on filter pills
        const totalCount = sceneEntries.length;
        const fxCount = sceneEntries.filter(([_, s]) => s.fx && s.fx.wave && s.fx.wave !== 'off').length;
        const steadyCount = totalCount - fxCount;

        const countAllEl = document.getElementById('countScenesAll');
        const countSteadyEl = document.getElementById('countScenesSteady');
        const countFxEl = document.getElementById('countScenesFx');
        if (countAllEl) countAllEl.textContent = totalCount;
        if (countSteadyEl) countSteadyEl.textContent = steadyCount;
        if (countFxEl) countFxEl.textContent = fxCount;

        // Sync active state on pills
        document.querySelectorAll('.scene-filter-pill').forEach(p => {
            p.classList.toggle('active', p.dataset.filter === filter);
        });

        if (sceneGrid) {
            if (sceneEntries.length === 0) {
                sceneGrid.innerHTML = `<div style="color:var(--text-muted); font-size:0.75rem; padding:16px 8px; grid-column:1/-1; border:1px dashed var(--border-primary); border-radius:8px; text-align:center">No scenes on page "${page.label || pageKey}". Raise dimmers &amp; click "🔴 + Record Scene" to save one.</div>`;
            } else {
                let displayedCount = 0;
                for (const [sceneName, scene] of sceneEntries) {
                    const isFx = scene.fx && scene.fx.wave && scene.fx.wave !== 'off';
                    if (filter === 'steady' && isFx) continue;
                    if (filter === 'fx' && !isFx) continue;
                    displayedCount++;

                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'scene-btn' + (isFx ? ' is-fx' : '');
                    btn.dataset.page = pageKey;
                    btn.dataset.name = sceneName;
                    btn.style.setProperty('--accent-color', scene.color || '#58a6ff');
                    btn.style.setProperty('--accent-rgb', this.hexToRgb(scene.color || '#58a6ff'));

                    if (this.state.activeScene === sceneName) {
                        btn.classList.add('active');
                    }

                    const colorPill = document.createElement('span');
                    colorPill.className = 'scene-pill';
                    colorPill.style.backgroundColor = scene.color || '#58a6ff';

                    const textSpan = document.createElement('span');
                    textSpan.className = 'scene-text';
                    textSpan.textContent = scene.label || sceneName;

                    const fadeBadge = document.createElement('span');
                    fadeBadge.className = 'scene-fade-badge';
                    fadeBadge.textContent = '⏱️ ' + (scene.fade_time !== undefined ? scene.fade_time : 2.0) + 's';
                    fadeBadge.title = 'Click to change speed / fade time for this scene';
                    fadeBadge.addEventListener('click', (e) => {
                        e.stopPropagation();
                        this.openQuickSpeedPopover(e, pageKey, sceneName, scene, fadeBadge);
                    });

                    let typeBadge = null;
                    if (isFx) {
                        typeBadge = document.createElement('span');
                        typeBadge.className = 'scene-fx-badge';
                        const waveNames = {
                            circle: 'Circle',
                            lissajous: 'Figure-8',
                            sweep: 'Sweep',
                            sine: 'Tilt',
                            rainbow: 'Rainbow',
                            dimmer_pulse: 'Pulse',
                            dimmer_chase: 'Chase',
                            strobe_pulse: 'Strobe FX'
                        };
                        const wName = waveNames[scene.fx.wave] || scene.fx.wave;
                        typeBadge.textContent = '✨ ' + wName;
                        typeBadge.title = `Embedded Dynamic FX: ${wName} (${scene.fx.speed_bpm || 40} BPM, size ${scene.fx.size || 50}%)`;
                    } else {
                        typeBadge = document.createElement('span');
                        typeBadge.className = 'scene-steady-badge';
                        typeBadge.textContent = '🕊️ Steady';
                        typeBadge.title = 'Steady / Static Church Look (Clean, No Motion)';
                    }

                    const editBtn = document.createElement('span');
                    editBtn.className = 'cue-edit-btn';
                    editBtn.innerHTML = '✏️';
                    editBtn.title = 'Edit scene settings / overwrite look';
                    editBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (this.openEditSceneModal) {
                            this.openEditSceneModal(pageKey, sceneName, scene, false);
                        }
                    });

                    const delBtn = document.createElement('span');
                    delBtn.className = 'cue-del-btn';
                    delBtn.innerHTML = '&times;';
                    delBtn.title = 'Delete this scene';
                    delBtn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (confirm(`Delete scene "${scene.label || sceneName}" from page "${pageKey}"?`)) {
                            await window.API.del(`/api/presets/scene/${pageKey}/${sceneName}?is_switch=false`);
                            window.API.showToast(`Scene "${scene.label || sceneName}" deleted`, 'info');
                            await this.loadPlayback();
                        }
                    });

                    const cardHeader = document.createElement('div');
                    cardHeader.className = 'scene-card-header';
                    cardHeader.appendChild(colorPill);
                    cardHeader.appendChild(textSpan);

                    const cardFooter = document.createElement('div');
                    cardFooter.className = 'scene-card-footer';

                    const badgeGroup = document.createElement('div');
                    badgeGroup.className = 'scene-badge-group';
                    if (typeBadge) badgeGroup.appendChild(typeBadge);
                    badgeGroup.appendChild(fadeBadge);

                    const actionsGroup = document.createElement('div');
                    actionsGroup.className = 'scene-actions-group';
                    actionsGroup.appendChild(editBtn);
                    actionsGroup.appendChild(delBtn);

                    cardFooter.appendChild(badgeGroup);
                    cardFooter.appendChild(actionsGroup);

                    btn.appendChild(cardHeader);
                    btn.appendChild(cardFooter);

                    btn.addEventListener('click', () => {
                        const isCurrentlyActive = btn.classList.contains('active') || (this.state.activeScene === sceneName && btn.dataset.page === pageKey);
                        const effectiveFade = this.state.liveFadeOverride ? this.state.fadeTime : (scene.fade_time !== undefined ? scene.fade_time : 2.0);
                        if (isCurrentlyActive) {
                            // Toggle OFF / Deselect scene
                            btn.classList.remove('active');
                            this.state.activeScene = null;
                            window.API.wsSend({ type: 'scene_deactivate', page: pageKey, name: sceneName, fade_time: effectiveFade });
                            window.API.showToast(`Scene "${scene.label || sceneName}" released (OFF)`, 'info');
                        } else {
                            // Activate scene
                            sceneGrid.querySelectorAll('.scene-btn').forEach(b => b.classList.remove('active'));
                            btn.classList.add('active');
                            this.state.activeScene = sceneName;
                            window.API.wsSend({ type: 'scene', page: pageKey, name: sceneName, fade_time: effectiveFade });
                            const speedInfo = this.state.liveFadeOverride ? ` [Live Override: ${effectiveFade.toFixed(1)}s]` : ` [${effectiveFade.toFixed(1)}s]`;
                            window.API.showToast(`Scene "${scene.label || sceneName}" active${speedInfo}`, 'success');
                        }
                    });
                    this.makeCardDraggable(btn, pageKey, sceneName, false, sceneGrid);
                    sceneGrid.appendChild(btn);
                }
                if (displayedCount === 0) {
                    sceneGrid.innerHTML = `<div style="color:var(--text-muted); font-size:0.75rem; padding:16px 8px; grid-column:1/-1; border:1px dashed var(--border-primary); border-radius:8px; text-align:center">No ${filter === 'fx' ? 'dynamic FX' : 'steady'} scenes on this page. Click "All" to view all presets.</div>`;
                }
            }
        }

        // Render switches
        const switchEntries = Object.entries(page.switches || {});
        if (switchGrid) {
            if (switchEntries.length === 0) {
                switchGrid.innerHTML = `<div style="color:var(--text-muted); font-size:0.75rem; padding:16px 8px; grid-column:1/-1; border:1px dashed var(--border-primary); border-radius:8px; text-align:center">No switches on page "${page.label || pageKey}". Click "⚡ + Record Switch" to save an additive overlay toggle.</div>`;
            } else {
                for (const [switchName, sw] of switchEntries) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'switch-btn';
                    btn.dataset.name = switchName;
                    btn.style.setProperty('--switch-accent', sw.color || '#f85149');
                    btn.style.setProperty('--accent-rgb', this.hexToRgb(sw.color || '#f85149'));

                    const colorPill = document.createElement('span');
                    colorPill.className = 'switch-pill';
                    colorPill.style.backgroundColor = sw.color || '#f85149';

                    const textSpan = document.createElement('span');
                    textSpan.className = 'switch-text';
                    textSpan.textContent = sw.label || switchName;

                    const editBtn = document.createElement('span');
                    editBtn.className = 'cue-edit-btn';
                    editBtn.innerHTML = '✏️';
                    editBtn.title = 'Edit switch settings / overwrite look';
                    editBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (this.openEditSceneModal) {
                            this.openEditSceneModal(pageKey, switchName, sw, true);
                        }
                    });

                    const delBtn = document.createElement('span');
                    delBtn.className = 'cue-del-btn';
                    delBtn.innerHTML = '&times;';
                    delBtn.title = 'Delete this switch';
                    delBtn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (confirm(`Delete switch "${sw.label || switchName}" from page "${pageKey}"?`)) {
                            await window.API.del(`/api/presets/scene/${pageKey}/${switchName}?is_switch=true`);
                            window.API.showToast(`Switch "${sw.label || switchName}" deleted`, 'info');
                            await this.loadPlayback();
                        }
                    });

                    const swHeader = document.createElement('div');
                    swHeader.className = 'switch-card-header';
                    swHeader.appendChild(colorPill);
                    swHeader.appendChild(textSpan);

                    const swFooter = document.createElement('div');
                    swFooter.className = 'switch-card-footer';

                    const swType = document.createElement('span');
                    swType.className = 'switch-type-badge';
                    swType.textContent = '⚡ Toggle';

                    const swActions = document.createElement('div');
                    swActions.className = 'switch-actions-group';
                    swActions.appendChild(editBtn);
                    swActions.appendChild(delBtn);

                    swFooter.appendChild(swType);
                    swFooter.appendChild(swActions);

                    btn.appendChild(swHeader);
                    btn.appendChild(swFooter);

                    if (this.state.activeSwitches.has(switchName)) {
                        btn.classList.add('active');
                    }

                    btn.addEventListener('click', () => {
                        btn.classList.toggle('active');
                        const isNowActive = btn.classList.contains('active');
                        if (isNowActive) this.state.activeSwitches.add(switchName);
                        else this.state.activeSwitches.delete(switchName);
                        window.API.wsSend({ type: 'switch', name: switchName, active: isNowActive });
                    });
                    this.makeCardDraggable(btn, pageKey, switchName, true, switchGrid);
                    switchGrid.appendChild(btn);
                }
            }
        }
    },

    async loadGroups() {
        const groups = await window.API.get('/api/groups');
        this.state.groupsData = groups || [];
        this.renderGroups();
        this.renderColorGroupPills();
        this.renderFullPagesAndGroupsTab();
    },

    renderGroups() {
        const list = document.getElementById('groupList');
        if (!list) return;
        list.innerHTML = '';

        const groups = this.state.groupsData || [];
        if (groups.length === 0) {
            const empty = document.createElement('div');
            empty.style.fontSize = '0.72rem';
            empty.style.color = 'var(--text-muted)';
            empty.style.textAlign = 'center';
            empty.style.padding = '8px 4px';
            empty.textContent = 'No groups yet. Click + New Group to organize.';
            list.appendChild(empty);
            return;
        }

        groups.forEach((group) => {
            const card = document.createElement('div');
            card.className = 'group-card';
            card.dataset.groupId = group.id;
            if (group.color) {
                card.style.borderLeftColor = group.color;
            }

            // Header Row
            const headerRow = document.createElement('div');
            headerRow.className = 'group-card-header';

            const titleWrap = document.createElement('div');
            titleWrap.className = 'group-title-wrap';

            const colorDot = document.createElement('span');
            colorDot.className = 'group-color-tag';
            if (group.color) colorDot.style.backgroundColor = group.color;

            const name = document.createElement('span');
            name.className = 'group-name';
            name.textContent = group.name;
            name.title = `${group.name} (${group.fixture_ids?.length || 0} fixtures)`;

            const countBadge = document.createElement('span');
            countBadge.className = 'group-count-badge';
            countBadge.textContent = `${group.fixture_ids?.length || 0} fixtures`;

            titleWrap.appendChild(colorDot);
            titleWrap.appendChild(name);
            titleWrap.appendChild(countBadge);

            const actions = document.createElement('div');
            actions.className = 'group-actions';

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'group-btn-action';
            editBtn.textContent = '⚙️';
            editBtn.title = `Edit ${group.name}`;
            editBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.openGroupModal) this.openGroupModal(group.id);
            });

            actions.appendChild(editBtn);

            headerRow.appendChild(titleWrap);
            headerRow.appendChild(actions);

            // Level Row (Simultaneous Group Dimmer + FL / 0)
            const levelRow = document.createElement('div');
            levelRow.className = 'group-level-row';

            const sliderWrap = document.createElement('div');
            sliderWrap.className = 'fix-slider-wrap';

            const slider = document.createElement('input');
            slider.type = 'range';
            slider.className = 'fix-level-slider';
            slider.id = `grpSlider_${group.id}`;
            slider.min = '0';
            slider.max = '255';
            slider.value = '0';
            slider.title = `Master dimmer for group: ${group.name}`;

            sliderWrap.appendChild(slider);

            const pctLabel = document.createElement('span');
            pctLabel.className = 'fix-level-pct';
            pctLabel.id = `grpPct_${group.id}`;
            pctLabel.textContent = '0%';

            const snapWrap = document.createElement('div');
            snapWrap.className = 'fix-snap-wrap';

            const btnFull = document.createElement('button');
            btnFull.type = 'button';
            btnFull.className = 'fix-btn-snap fix-btn-fl';
            btnFull.textContent = 'FL';
            btnFull.title = 'Full 100% (All in Group)';

            const btnZero = document.createElement('button');
            btnZero.type = 'button';
            btnZero.className = 'fix-btn-snap fix-btn-zero';
            btnZero.textContent = '0';
            btnZero.title = 'Blackout 0% (All in Group)';

            snapWrap.appendChild(btnFull);
            snapWrap.appendChild(btnZero);

            const updateChildFixtureSliders = (val) => {
                const pct = Math.round((val / 255) * 100);
                (group.fixture_ids || []).forEach(fid => {
                    const fixSlider = document.getElementById(`fixSlider_${fid}`);
                    const fixPct = document.getElementById(`fixPct_${fid}`);
                    if (fixSlider) fixSlider.value = val;
                    if (fixPct) fixPct.textContent = `${pct}%`;
                });
                // Also update any other group cards whose member fixtures match or overlap
                (this.state.groupsData || []).forEach(otherGrp => {
                    if (otherGrp.id === group.id) return;
                    const members = otherGrp.fixture_ids || [];
                    if (members.length > 0 && members.every(id => (group.fixture_ids || []).includes(id))) {
                        const oSlider = document.getElementById(`grpSlider_${otherGrp.id}`);
                        const oPct = document.getElementById(`grpPct_${otherGrp.id}`);
                        if (oSlider) oSlider.value = val;
                        if (oPct) oPct.textContent = `${pct}%`;
                    }
                });
            };

            const sendGroupDimmer = (val) => {
                const pct = Math.round((val / 255) * 100);
                pctLabel.textContent = `${pct}%`;
                updateChildFixtureSliders(val);
                if (this.state.master === 0 && val > 0) {
                    this.throttle('master_zero_warn', 3000, () => {
                        window.API.showToast('⚠️ Grand Master is at 0% — raise Grand Master fader to see output onstage', 'info');
                    });
                }
                this.throttle(`grp_dimmer_${group.id}`, 30, () => {
                    window.API.wsSend({
                        type: 'group_dimmer',
                        group_id: group.id,
                        fixture_ids: group.fixture_ids,
                        value: val
                    });
                });
            };

            slider.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                slider.dataset.dragging = 'true';
                const onUp = () => {
                    delete slider.dataset.dragging;
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                };
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            });
            slider.addEventListener('change', (e) => {
                e.stopPropagation();
                delete slider.dataset.dragging;
                sendGroupDimmer(parseInt(slider.value));
            });
            slider.addEventListener('click', (e) => e.stopPropagation());
            slider.addEventListener('input', (e) => {
                e.stopPropagation();
                sendGroupDimmer(parseInt(slider.value));
            });

            const handleFull = (e) => {
                e.preventDefault();
                e.stopPropagation();
                slider.value = '255';
                pctLabel.textContent = '100%';
                updateChildFixtureSliders(255);
                btnFull.classList.add('active');
                setTimeout(() => btnFull.classList.remove('active'), 200);
                window.API.wsSend({
                    type: 'group_dimmer',
                    group_id: group.id,
                    fixture_ids: group.fixture_ids,
                    value: 255
                });
            };

            const handleZero = (e) => {
                e.preventDefault();
                e.stopPropagation();
                slider.value = '0';
                pctLabel.textContent = '0%';
                updateChildFixtureSliders(0);
                btnZero.classList.add('active');
                setTimeout(() => btnZero.classList.remove('active'), 200);
                window.API.wsSend({
                    type: 'group_dimmer',
                    group_id: group.id,
                    fixture_ids: group.fixture_ids,
                    value: 0
                });
            };

            btnFull.addEventListener('click', handleFull);
            btnFull.addEventListener('pointerdown', (e) => e.stopPropagation());

            btnZero.addEventListener('click', handleZero);
            btnZero.addEventListener('pointerdown', (e) => e.stopPropagation());

            levelRow.appendChild(sliderWrap);
            levelRow.appendChild(pctLabel);
            levelRow.appendChild(snapWrap);

            card.appendChild(headerRow);
            card.appendChild(levelRow);

            // Group Dual-White CCT Controls if any member fixture has amber/white
            const grpMembers = group.fixture_ids || [];
            const grpHasWw = grpMembers.some(fid => {
                const f = this.state.patchData?.find(x => x.id === fid);
                const c = f?.channels || f?.profile?.channels || [];
                return c.some(ch => (ch.type || '').toLowerCase() === 'amber' || (ch.name || '').toLowerCase().includes('warm'));
            });
            const grpHasCw = grpMembers.some(fid => {
                const f = this.state.patchData?.find(x => x.id === fid);
                const c = f?.channels || f?.profile?.channels || [];
                return c.some(ch => (ch.type || '').toLowerCase() === 'white' || (ch.name || '').toLowerCase().includes('cool'));
            });

            if (grpHasWw || grpHasCw) {
                const grpCctBox = document.createElement('div');
                grpCctBox.className = 'fix-cct-container';

                const sendGrpWw = (val) => {
                    const pct = Math.round((val / 255) * 100);
                    const l = document.getElementById(`grpWwPct_${group.id}`);
                    if (l) l.textContent = `${pct}%`;
                    grpMembers.forEach(fid => {
                        const fs = document.getElementById(`fixWwSlider_${fid}`);
                        const fp = document.getElementById(`fixWwPct_${fid}`);
                        if (fs) fs.value = val;
                        if (fp) fp.textContent = `${pct}%`;
                    });
                    this.throttle(`grp_ww_${group.id}`, 30, () => {
                        window.API.wsSend({
                            type: 'programmer_batch',
                            fixture_ids: grpMembers,
                            attributes: { amber: val }
                        });
                    });
                };

                const sendGrpCw = (val) => {
                    const pct = Math.round((val / 255) * 100);
                    const l = document.getElementById(`grpCwPct_${group.id}`);
                    if (l) l.textContent = `${pct}%`;
                    grpMembers.forEach(fid => {
                        const fs = document.getElementById(`fixCwSlider_${fid}`);
                        const fp = document.getElementById(`fixCwPct_${fid}`);
                        if (fs) fs.value = val;
                        if (fp) fp.textContent = `${pct}%`;
                    });
                    this.throttle(`grp_cw_${group.id}`, 30, () => {
                        window.API.wsSend({
                            type: 'programmer_batch',
                            fixture_ids: grpMembers,
                            attributes: { white: val }
                        });
                    });
                };

                if (grpHasWw) {
                    const row = document.createElement('div');
                    row.className = 'cct-slider-row';
                    const lbl = document.createElement('span');
                    lbl.className = 'cct-label cct-label-ww';
                    lbl.textContent = 'WW';
                    lbl.title = 'Warm White (~3200K Yellowish) for Group';

                    const s = document.createElement('input');
                    s.type = 'range';
                    s.className = 'cct-slider cct-slider-ww';
                    s.id = `grpWwSlider_${group.id}`;
                    s.min = '0';
                    s.max = '255';
                    s.value = '0';
                    s.addEventListener('pointerdown', (e) => {
                        e.stopPropagation();
                        s.dataset.dragging = 'true';
                        const onUp = () => { delete s.dataset.dragging; window.removeEventListener('pointerup', onUp); };
                        window.addEventListener('pointerup', onUp);
                    });
                    s.addEventListener('click', (e) => e.stopPropagation());
                    s.addEventListener('input', (e) => { e.stopPropagation(); sendGrpWw(parseInt(s.value)); });

                    const p = document.createElement('span');
                    p.className = 'cct-pct cct-pct-ww';
                    p.id = `grpWwPct_${group.id}`;
                    p.textContent = '0%';

                    row.appendChild(lbl);
                    row.appendChild(s);
                    row.appendChild(p);
                    grpCctBox.appendChild(row);
                }

                if (grpHasCw) {
                    const row = document.createElement('div');
                    row.className = 'cct-slider-row';
                    const lbl = document.createElement('span');
                    lbl.className = 'cct-label cct-label-cw';
                    lbl.textContent = 'CW';
                    lbl.title = 'Cool White (~5600K Light White) for Group';

                    const s = document.createElement('input');
                    s.type = 'range';
                    s.className = 'cct-slider cct-slider-cw';
                    s.id = `grpCwSlider_${group.id}`;
                    s.min = '0';
                    s.max = '255';
                    s.value = '0';
                    s.addEventListener('pointerdown', (e) => {
                        e.stopPropagation();
                        s.dataset.dragging = 'true';
                        const onUp = () => { delete s.dataset.dragging; window.removeEventListener('pointerup', onUp); };
                        window.addEventListener('pointerup', onUp);
                    });
                    s.addEventListener('click', (e) => e.stopPropagation());
                    s.addEventListener('input', (e) => { e.stopPropagation(); sendGrpCw(parseInt(s.value)); });

                    const p = document.createElement('span');
                    p.className = 'cct-pct cct-pct-cw';
                    p.id = `grpCwPct_${group.id}`;
                    p.textContent = '0%';

                    row.appendChild(lbl);
                    row.appendChild(s);
                    row.appendChild(p);
                    grpCctBox.appendChild(row);
                }

                const presetsRow = document.createElement('div');
                presetsRow.className = 'cct-presets-row';

                const bWarm = document.createElement('button');
                bWarm.type = 'button';
                bWarm.className = 'cct-preset-btn btn-warm';
                bWarm.textContent = '3200K';
                bWarm.title = 'All Group Members: Warm White 100%, Cool 0%';
                bWarm.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const sww = document.getElementById(`grpWwSlider_${group.id}`);
                    const scw = document.getElementById(`grpCwSlider_${group.id}`);
                    if (sww) { sww.value = '255'; document.getElementById(`grpWwPct_${group.id}`).textContent = '100%'; }
                    if (scw) { scw.value = '0'; document.getElementById(`grpCwPct_${group.id}`).textContent = '0%'; }
                    grpMembers.forEach(fid => {
                        const fs = document.getElementById(`fixWwSlider_${fid}`);
                        const fp = document.getElementById(`fixWwPct_${fid}`);
                        const cs = document.getElementById(`fixCwSlider_${fid}`);
                        const cp = document.getElementById(`fixCwPct_${fid}`);
                        if (fs) fs.value = '255';
                        if (fp) fp.textContent = '100%';
                        if (cs) cs.value = '0';
                        if (cp) cp.textContent = '0%';
                    });
                    window.API.wsSend({ type: 'programmer_batch', fixture_ids: grpMembers, attributes: { amber: 255, white: 0 } });
                });

                const bNeutral = document.createElement('button');
                bNeutral.type = 'button';
                bNeutral.className = 'cct-preset-btn btn-neutral';
                bNeutral.textContent = '4500K';
                bNeutral.title = 'All Group Members: Blend Both (50/50)';
                bNeutral.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const sww = document.getElementById(`grpWwSlider_${group.id}`);
                    const scw = document.getElementById(`grpCwSlider_${group.id}`);
                    if (sww) { sww.value = '255'; document.getElementById(`grpWwPct_${group.id}`).textContent = '100%'; }
                    if (scw) { scw.value = '255'; document.getElementById(`grpCwPct_${group.id}`).textContent = '100%'; }
                    grpMembers.forEach(fid => {
                        const fs = document.getElementById(`fixWwSlider_${fid}`);
                        const fp = document.getElementById(`fixWwPct_${fid}`);
                        const cs = document.getElementById(`fixCwSlider_${fid}`);
                        const cp = document.getElementById(`fixCwPct_${fid}`);
                        if (fs) fs.value = '255';
                        if (fp) fp.textContent = '100%';
                        if (cs) cs.value = '255';
                        if (cp) cp.textContent = '100%';
                    });
                    window.API.wsSend({ type: 'programmer_batch', fixture_ids: grpMembers, attributes: { amber: 255, white: 255 } });
                });

                const bCool = document.createElement('button');
                bCool.type = 'button';
                bCool.className = 'cct-preset-btn btn-cool';
                bCool.textContent = '5600K';
                bCool.title = 'All Group Members: Cool White 100%, Warm 0%';
                bCool.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const sww = document.getElementById(`grpWwSlider_${group.id}`);
                    const scw = document.getElementById(`grpCwSlider_${group.id}`);
                    if (sww) { sww.value = '0'; document.getElementById(`grpWwPct_${group.id}`).textContent = '0%'; }
                    if (scw) { scw.value = '255'; document.getElementById(`grpCwPct_${group.id}`).textContent = '100%'; }
                    grpMembers.forEach(fid => {
                        const fs = document.getElementById(`fixWwSlider_${fid}`);
                        const fp = document.getElementById(`fixWwPct_${fid}`);
                        const cs = document.getElementById(`fixCwSlider_${fid}`);
                        const cp = document.getElementById(`fixCwPct_${fid}`);
                        if (fs) fs.value = '0';
                        if (fp) fp.textContent = '0%';
                        if (cs) cs.value = '255';
                        if (cp) cp.textContent = '100%';
                    });
                    window.API.wsSend({ type: 'programmer_batch', fixture_ids: grpMembers, attributes: { amber: 0, white: 255 } });
                });

                presetsRow.appendChild(bWarm);
                presetsRow.appendChild(bNeutral);
                presetsRow.appendChild(bCool);
                grpCctBox.appendChild(presetsRow);

                card.appendChild(grpCctBox);
            }

            // Group Color Bar (Color Wheel button + Quick Color Swatches)
            const grpHasRgb = grpMembers.some(fid => {
                const f = this.state.patchData?.find(x => x.id === fid);
                const c = f?.channels || f?.profile?.channels || [];
                return c.some(ch => ['red', 'green', 'blue'].includes((ch.type || '').toLowerCase()));
            });

            const colorActionsRow = document.createElement('div');
            colorActionsRow.className = 'grp-color-actions';

            // Button: 🎨 Color Wheel (Selects group & switches to Color tab)
            const btnOpenColor = document.createElement('button');
            btnOpenColor.type = 'button';
            btnOpenColor.className = 'grp-color-btn';
            btnOpenColor.innerHTML = '🎨 Color Wheel';
            btnOpenColor.title = `Open Color Wheel for ${group.name}`;
            btnOpenColor.addEventListener('click', (e) => {
                e.stopPropagation();
                const members = group.fixture_ids || [];
                if (members.length === 0) {
                    window.API.showToast(`Group "${group.name}" is empty!`, 'warning');
                    return;
                }
                this.state.activeGroupId = group.id;
                this.state.selectedFixtures = [...members];
                this.updateSelectionUI();
                if (this.switchProgrammerTab) this.switchProgrammerTab('color');
                this.updateColorGroupPillsUI();
                window.API.showToast(`Color Wheel active for "${group.name}"`, 'info');
            });
            colorActionsRow.appendChild(btnOpenColor);

            // Quick color swatches if group has RGB/color fixtures
            if (grpHasRgb) {
                const swatches = [
                    { name: 'Red', color: '#ff2222', rgb: { red: 255, green: 0, blue: 0, white: 0 } },
                    { name: 'Green', color: '#22ff44', rgb: { red: 0, green: 255, blue: 0, white: 0 } },
                    { name: 'Blue', color: '#2266ff', rgb: { red: 0, green: 0, blue: 255, white: 0 } },
                    { name: 'Amber', color: '#ffaa00', rgb: { red: 255, green: 160, blue: 0, white: 0 } },
                    { name: 'Cyan', color: '#00e5ff', rgb: { red: 0, green: 220, blue: 255, white: 0 } },
                    { name: 'Magenta', color: '#ff00ee', rgb: { red: 255, green: 0, blue: 220, white: 0 } },
                    { name: 'White', color: '#ffffff', rgb: { red: 255, green: 255, blue: 255, white: 255 } },
                    { name: 'Off', color: '#161b22', rgb: { red: 0, green: 0, blue: 0, white: 0, amber: 0 } }
                ];

                const swatchList = document.createElement('div');
                swatchList.className = 'grp-swatch-list';

                swatches.forEach(sw => {
                    const swBtn = document.createElement('button');
                    swBtn.type = 'button';
                    swBtn.className = 'grp-swatch-btn';
                    swBtn.style.backgroundColor = sw.color;
                    swBtn.title = `Set ${group.name} to ${sw.name}`;
                    swBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        window.API.wsSend({
                            type: 'programmer_batch',
                            fixture_ids: grpMembers,
                            attributes: sw.rgb
                        });
                        window.API.showToast(`${group.name} ➔ ${sw.name}`, 'info');
                    });
                    swatchList.appendChild(swBtn);
                });

                colorActionsRow.appendChild(swatchList);
            }

            card.appendChild(colorActionsRow);

            // 1-Tap Select Group
            card.addEventListener('click', () => {
                const members = group.fixture_ids || [];
                if (members.length > 0) {
                    this.state.activeGroupId = group.id;
                    this.state.selectedFixtures = [...members];
                    this.updateSelectionUI();
                    window.API.showToast(`Selected Group: ${group.name} (${members.length} fixtures)`, 'info');
                }
            });

            list.appendChild(card);
        });
    },

    renderFullPagesAndGroupsTab() {
        const groupsGrid = document.getElementById('fullGroupsGrid');
        const pagesGrid = document.getElementById('fullPagesGrid');
        const summaryCount = document.getElementById('mgmtSummaryCount');
        if (!groupsGrid || !pagesGrid) return;

        const groups = this.state.groupsData || [];
        const pages = Object.entries(this.state.presetsData?.pages || {});
        const patch = this.state.patchData || [];

        if (summaryCount) {
            summaryCount.textContent = `(${groups.length} Groups, ${pages.length} Pages, ${patch.length} Patched Lights)`;
        }

        // Connect Header Buttons
        const btnNewGroup = document.getElementById('btnFullNewGroup');
        const btnNewPage = document.getElementById('btnFullNewPage');
        if (btnNewGroup && !btnNewGroup.dataset.bound) {
            btnNewGroup.dataset.bound = 'true';
            btnNewGroup.addEventListener('click', () => {
                document.getElementById('openNewGroupBtn')?.click();
            });
        }
        if (btnNewPage && !btnNewPage.dataset.bound) {
            btnNewPage.dataset.bound = 'true';
            btnNewPage.addEventListener('click', () => {
                document.getElementById('openNewPageModal')?.click();
            });
        }

        // ==========================================
        // 1. RENDER FULL GROUPS GRID
        // ==========================================
        groupsGrid.innerHTML = '';
        if (groups.length === 0) {
            groupsGrid.innerHTML = `
                <div style="grid-column: 1 / -1; padding: 24px; text-align: center; color: var(--text-muted); background: var(--bg-card); border-radius: 8px; border: 1px dashed var(--border-primary)">
                    No groups created yet. Click <strong>+ New Group</strong> to create your first fixture group.
                </div>
            `;
        } else {
            groups.forEach(group => {
                const card = document.createElement('div');
                card.className = 'full-mgmt-card';
                card.style.borderLeft = `4px solid ${group.color || '#58a6ff'}`;

                const members = group.fixture_ids || [];

                // Header
                const header = document.createElement('div');
                header.className = 'full-mgmt-card-header';
                header.innerHTML = `
                    <div style="display:flex; align-items:center; gap:8px">
                        <span class="group-color-tag" style="background:${group.color || '#58a6ff'}; width:10px; height:10px; border-radius:50%"></span>
                        <span style="font-weight:700; font-size:0.95rem; color:var(--text-primary)">${group.name}</span>
                        <span class="badge" style="background:#21262d; border:1px solid #30363d; font-size:0.7rem; padding:2px 8px; border-radius:12px; font-family:monospace; color:var(--accent-blue)">${members.length} lights</span>
                    </div>
                    <div style="display:flex; gap:6px">
                        <button type="button" class="btn-sm-action edit-grp-btn" style="padding:3px 8px; font-size:0.72rem">✏️ Edit</button>
                        <button type="button" class="btn-danger del-grp-btn" style="padding:3px 8px; font-size:0.72rem">🗑️</button>
                    </div>
                `;

                header.querySelector('.edit-grp-btn').addEventListener('click', () => {
                    if (this.openEditGroupModal) this.openEditGroupModal(group.id);
                });
                header.querySelector('.del-grp-btn').addEventListener('click', async () => {
                    if (confirm(`Delete group "${group.name}"?`)) {
                        await window.API.del(`/api/groups/${group.id}`);
                        window.API.showToast(`Deleted group "${group.name}"`, 'info');
                        await this.loadGroups();
                    }
                });
                card.appendChild(header);

                // Master Dimmer Slider for this group
                const sliderRow = document.createElement('div');
                sliderRow.style.display = 'flex';
                sliderRow.style.alignItems = 'center';
                sliderRow.style.gap = '8px';
                sliderRow.innerHTML = `
                    <span style="font-size:0.75rem; font-weight:700; color:var(--text-muted); width:32px">DIM</span>
                    <input type="range" class="full-grp-slider" min="0" max="255" value="0" style="flex:1">
                    <span class="full-grp-pct" style="font-family:monospace; font-weight:700; width:38px; text-align:right; font-size:0.8rem; color:var(--accent-blue)">0%</span>
                    <button type="button" class="btn-sm-action snap-full" style="padding:2px 6px; font-size:0.68rem">100%</button>
                    <button type="button" class="btn-sm-action snap-zero" style="padding:2px 6px; font-size:0.68rem">0%</button>
                `;
                const sInput = sliderRow.querySelector('.full-grp-slider');
                const sPct = sliderRow.querySelector('.full-grp-pct');
                const sendDimmer = (val) => {
                    const pct = Math.round((val / 255) * 100);
                    sPct.textContent = `${pct}%`;
                    window.API.wsSend({
                        type: 'group_dimmer',
                        group_id: group.id,
                        fixture_ids: group.fixture_ids,
                        value: val
                    });
                };
                sInput.addEventListener('input', (e) => sendDimmer(parseInt(e.target.value)));
                sliderRow.querySelector('.snap-full').addEventListener('click', () => { sInput.value = 255; sendDimmer(255); });
                sliderRow.querySelector('.snap-zero').addEventListener('click', () => { sInput.value = 0; sendDimmer(0); });
                card.appendChild(sliderRow);

                // CCT Controls if any fixture has amber/white
                const grpHasWw = members.some(fid => {
                    const f = patch.find(x => x.id === fid);
                    const c = f?.channels || f?.profile?.channels || [];
                    return c.some(ch => (ch.type || '').toLowerCase() === 'amber' || (ch.name || '').toLowerCase().includes('warm'));
                });
                const grpHasCw = members.some(fid => {
                    const f = patch.find(x => x.id === fid);
                    const c = f?.channels || f?.profile?.channels || [];
                    return c.some(ch => (ch.type || '').toLowerCase() === 'white' || (ch.name || '').toLowerCase().includes('cool'));
                });

                if (grpHasWw || grpHasCw) {
                    const cctRow = document.createElement('div');
                    cctRow.style.display = 'flex';
                    cctRow.style.gap = '6px';
                    cctRow.style.flexWrap = 'wrap';
                    cctRow.innerHTML = `
                        <button type="button" class="btn-sm-action cct-warm" style="flex:1; font-size:0.7rem; color:#d29922; border-color:rgba(210,153,34,0.3)">🟡 Warm (3200K)</button>
                        <button type="button" class="btn-sm-action cct-neutral" style="flex:1; font-size:0.7rem; color:#f0f6fc; border-color:rgba(240,246,252,0.3)">✨ Both 100%</button>
                        <button type="button" class="btn-sm-action cct-cool" style="flex:1; font-size:0.7rem; color:#58a6ff; border-color:rgba(88,166,255,0.3)">⚪ Cool (6500K)</button>
                    `;
                    cctRow.querySelector('.cct-warm').addEventListener('click', () => {
                        window.API.wsSend({ type: 'programmer_batch', fixture_ids: members, attributes: { amber: 255, white: 0 } });
                        window.API.showToast(`${group.name} ➔ Warm White (3200K)`, 'info');
                    });
                    cctRow.querySelector('.cct-neutral').addEventListener('click', () => {
                        window.API.wsSend({ type: 'programmer_batch', fixture_ids: members, attributes: { amber: 255, white: 255 } });
                        window.API.showToast(`${group.name} ➔ Full Dual White`, 'info');
                    });
                    cctRow.querySelector('.cct-cool').addEventListener('click', () => {
                        window.API.wsSend({ type: 'programmer_batch', fixture_ids: members, attributes: { amber: 0, white: 255 } });
                        window.API.showToast(`${group.name} ➔ Cool White (6500K)`, 'info');
                    });
                    card.appendChild(cctRow);
                }

                // Color Wheel & Swatches
                const colorRow = document.createElement('div');
                colorRow.style.display = 'flex';
                colorRow.style.alignItems = 'center';
                colorRow.style.gap = '6px';
                colorRow.style.flexWrap = 'wrap';
                colorRow.innerHTML = `
                    <button type="button" class="btn-sm-action btn-grp-cw" style="font-size:0.72rem; color:var(--accent-blue); border-color:rgba(88,166,255,0.3); font-weight:700">🎨 Color Wheel</button>
                    <div style="display:flex; gap:4px; margin-left:auto">
                        <button type="button" class="grp-swatch-btn" style="background:#ff2222" title="Red" data-r="255" data-g="0" data-b="0"></button>
                        <button type="button" class="grp-swatch-btn" style="background:#22ff44" title="Green" data-r="0" data-g="255" data-b="0"></button>
                        <button type="button" class="grp-swatch-btn" style="background:#2266ff" title="Blue" data-r="0" data-g="0" data-b="255"></button>
                        <button type="button" class="grp-swatch-btn" style="background:#ffaa00" title="Amber" data-r="255" data-g="160" data-b="0"></button>
                        <button type="button" class="grp-swatch-btn" style="background:#00e5ff" title="Cyan" data-r="0" data-g="220" data-b="255"></button>
                        <button type="button" class="grp-swatch-btn" style="background:#ff00ee" title="Magenta" data-r="255" data-g="0" data-b="220"></button>
                        <button type="button" class="grp-swatch-btn" style="background:#ffffff" title="White" data-r="255" data-g="255" data-b="255"></button>
                    </div>
                `;
                colorRow.querySelector('.btn-grp-cw').addEventListener('click', () => {
                    this.state.activeGroupId = group.id;
                    this.state.selectedFixtures = [...members];
                    this.updateSelectionUI();
                    document.querySelector('.tab-btn[data-tab="playback"]')?.click();
                    if (this.switchProgrammerTab) this.switchProgrammerTab('color');
                    this.updateColorGroupPillsUI();
                    window.API.showToast(`Color Wheel locked to "${group.name}"`, 'info');
                });
                colorRow.querySelectorAll('.grp-swatch-btn').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const r = parseInt(btn.dataset.r), g = parseInt(btn.dataset.g), b = parseInt(btn.dataset.b);
                        window.API.wsSend({
                            type: 'programmer_batch',
                            fixture_ids: members,
                            attributes: { red: r, green: g, blue: b }
                        });
                        window.API.showToast(`${group.name} ➔ Color set`, 'info');
                    });
                });
                card.appendChild(colorRow);

                // Fixture Membership Checklist
                const checkSection = document.createElement('div');
                checkSection.innerHTML = `
                    <div style="font-size:0.7rem; font-weight:700; color:var(--text-muted); margin-bottom:4px; text-transform:uppercase; letter-spacing:0.5px">Group Membership:</div>
                    <div class="fixture-checklist-container">
                        ${patch.map((fix, idx) => {
                            const isChecked = members.includes(fix.id);
                            return `
                                <label class="fixture-checklist-item">
                                    <input type="checkbox" data-fix-id="${fix.id}" ${isChecked ? 'checked' : ''}>
                                    <span style="font-family:monospace; color:var(--accent-blue)">#${idx+1}</span>
                                    <span style="font-weight:600">${fix.name}</span>
                                    <span style="font-size:0.68rem; color:var(--text-muted); margin-left:auto; font-family:monospace">Ch ${fix.start_address}</span>
                                </label>
                            `;
                        }).join('')}
                    </div>
                `;
                checkSection.querySelectorAll('input[type="checkbox"]').forEach(box => {
                    box.addEventListener('change', async (e) => {
                        const fixId = e.target.dataset.fixId;
                        let newMembers = [...(group.fixture_ids || [])];
                        if (e.target.checked) {
                            if (!newMembers.includes(fixId)) newMembers.push(fixId);
                        } else {
                            newMembers = newMembers.filter(id => id !== fixId);
                        }
                        group.fixture_ids = newMembers;
                        await window.API.post('/api/groups/update', {
                            id: group.id,
                            name: group.name,
                            fixture_ids: newMembers,
                            color: group.color
                        });
                        window.API.showToast(`Updated "${group.name}" membership (${newMembers.length} fixtures)`, 'success');
                        await this.loadGroups();
                    });
                });
                card.appendChild(checkSection);

                groupsGrid.appendChild(card);
            });
        }

        // ==========================================
        // 2. RENDER FULL PAGES GRID
        // ==========================================
        pagesGrid.innerHTML = '';
        pages.forEach(([pageKey, page]) => {
            const card = document.createElement('div');
            card.className = 'full-mgmt-card';
            const pageMembers = page.fixture_ids || [];
            const isAllPage = pageKey === '_ALL';

            // Header
            const header = document.createElement('div');
            header.className = 'full-mgmt-card-header';
            header.innerHTML = `
                <div style="display:flex; align-items:center; gap:8px">
                    <span style="font-weight:700; font-size:0.95rem; color:var(--text-primary)">${page.label || pageKey}</span>
                    <span class="badge" style="background:#21262d; border:1px solid #30363d; font-size:0.7rem; padding:2px 8px; border-radius:12px; font-family:monospace; color:var(--accent-yellow)">${isAllPage ? 'All Lights' : `${pageMembers.length} fixtures`}</span>
                </div>
                <div style="display:flex; gap:6px">
                    <button type="button" class="btn-sm-action btn-go-page" style="padding:3px 10px; font-size:0.72rem; color:var(--accent-green); border-color:var(--accent-green); font-weight:700">▶ Playback</button>
                    ${!isAllPage ? `<button type="button" class="btn-sm-action btn-edit-page" style="padding:3px 8px; font-size:0.72rem">⚙️</button>` : ''}
                    ${!isAllPage ? `<button type="button" class="btn-danger btn-del-page" style="padding:3px 8px; font-size:0.72rem">🗑️</button>` : ''}
                </div>
            `;

            header.querySelector('.btn-go-page').addEventListener('click', () => {
                this.state.activePage = pageKey;
                document.querySelector('.tab-btn[data-tab="playback"]')?.click();
                this.renderPlaybackGrid(pageKey);
                this.renderPageTabBar(this.state.presetsData);
                this.renderFilteredFixtures();
                window.API.showToast(`Switched to page "${page.label || pageKey}"`, 'info');
            });

            if (!isAllPage) {
                const editBtn = header.querySelector('.btn-edit-page');
                if (editBtn) {
                    editBtn.addEventListener('click', () => {
                        if (this.openEditPageModalForPage) this.openEditPageModalForPage(pageKey);
                    });
                }
                const delBtn = header.querySelector('.btn-del-page');
                if (delBtn) {
                    delBtn.addEventListener('click', async () => {
                        if (confirm(`Delete page "${page.label || pageKey}"?`)) {
                            await window.API.del(`/api/presets/page/${pageKey}`);
                            window.API.showToast(`Page "${page.label || pageKey}" deleted`, 'info');
                            await this.loadPlayback();
                            this.renderFullPagesAndGroupsTab();
                        }
                    });
                }
            }
            card.appendChild(header);

            // Fixture Assignment Checklist for this page
            if (isAllPage) {
                const infoDiv = document.createElement('div');
                infoDiv.style.fontSize = '0.75rem';
                infoDiv.style.color = 'var(--text-muted)';
                infoDiv.style.padding = '8px';
                infoDiv.style.background = '#0d1117';
                infoDiv.style.borderRadius = '6px';
                infoDiv.style.border = '1px solid var(--border-primary)';
                infoDiv.textContent = '🌟 Master Page automatically controls all patched fixtures across the stage.';
                card.appendChild(infoDiv);
            } else {
                const checkSection = document.createElement('div');
                checkSection.innerHTML = `
                    <div style="font-size:0.7rem; font-weight:700; color:var(--text-muted); margin-bottom:4px; text-transform:uppercase; letter-spacing:0.5px">Assigned Fixtures for this Bank:</div>
                    <div class="fixture-checklist-container">
                        ${patch.map((fix, idx) => {
                            const isChecked = pageMembers.includes(fix.id);
                            return `
                                <label class="fixture-checklist-item">
                                    <input type="checkbox" data-page-fix-id="${fix.id}" ${isChecked ? 'checked' : ''}>
                                    <span style="font-family:monospace; color:var(--accent-blue)">#${idx+1}</span>
                                    <span style="font-weight:600">${fix.name}</span>
                                    <span style="font-size:0.68rem; color:var(--text-muted); margin-left:auto; font-family:monospace">Ch ${fix.start_address}</span>
                                </label>
                            `;
                        }).join('')}
                    </div>
                `;
                checkSection.querySelectorAll('input[type="checkbox"]').forEach(box => {
                    box.addEventListener('change', async (e) => {
                        const fixId = e.target.dataset.pageFixId;
                        let newMembers = [...(page.fixture_ids || [])];
                        if (e.target.checked) {
                            if (!newMembers.includes(fixId)) newMembers.push(fixId);
                        } else {
                            newMembers = newMembers.filter(id => id !== fixId);
                        }
                        page.fixture_ids = newMembers;
                        await window.API.post('/api/presets/page/update', {
                            page_id: pageKey,
                            label: page.label,
                            fixture_ids: newMembers
                        });
                        window.API.showToast(`Updated page "${page.label || pageKey}" fixtures (${newMembers.length})`, 'success');
                        this.renderFilteredFixtures();
                        this.renderFullPagesAndGroupsTab();
                    });
                });
                card.appendChild(checkSection);
            }

            // Scenes & Switches preview
            const scenesCount = Object.keys(page.scenes || {}).length;
            const switchesCount = Object.keys(page.switches || {}).length;
            const cuesMeta = document.createElement('div');
            cuesMeta.style.display = 'flex';
            cuesMeta.style.gap = '8px';
            cuesMeta.style.fontSize = '0.72rem';
            cuesMeta.style.color = 'var(--text-muted)';
            cuesMeta.style.marginTop = 'auto';
            cuesMeta.innerHTML = `
                <span>🎬 <strong>${scenesCount}</strong> Scenes</span>
                <span>⚡ <strong>${switchesCount}</strong> Switches</span>
            `;
            card.appendChild(cuesMeta);

            pagesGrid.appendChild(card);
        });
    },

    async loadFixtures() {
        await this.loadProfiles();
        const patch = await window.API.get('/api/patch');
        if (!patch) return;
        this.state.patchData = patch;

        this.renderFilteredFixtures();
        this.renderGroups();
        this.renderColorGroupPills();
        this.renderFullPagesAndGroupsTab();

        if (window.Stage3D) {
            window.Stage3D.syncFixtures(patch);
        }

        // Populate table in Fixtures tab
        const tableContainer = document.querySelector('#patchTable');
        if (tableContainer) {
            tableContainer.innerHTML = `
                <table style="width:100%;border-collapse:collapse;margin-top:8px;font-size:0.8rem">
                    <thead>
                        <tr style="border-bottom:1px solid #30363d;color:var(--text-muted);text-align:left">
                            <th style="padding:8px;width:36px"></th>
                            <th style="padding:8px">ID</th>
                            <th style="padding:8px">Name</th>
                            <th style="padding:8px">Profile</th>
                            <th style="padding:8px">DMX Address</th>
                            <th style="padding:8px">Channels</th>
                            <th style="padding:8px">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${patch.map(f => {
                            const imgUrl = this.getFixtureImage(f.profile_id, this.allProfiles?.[f.profile_id] || {});
                            return `
                            <tr style="border-bottom:1px solid #21262d">
                                <td style="padding:6px 8px">
                                    <img src="${imgUrl}" alt="${f.name}" style="width:30px;height:30px;border-radius:4px;object-fit:cover;background:#0d1117;border:1px solid #30363d;display:block">
                                </td>
                                <td style="padding:8px;font-family:monospace">${f.id}</td>
                                <td style="padding:8px;font-weight:600;color:var(--text-primary)">${f.name}</td>
                                <td style="padding:8px;color:var(--text-muted)">${f.profile_name || f.profile_id}</td>
                                <td style="padding:8px;font-family:monospace;color:var(--accent-blue)">${f.start_address}</td>
                                <td style="padding:8px;font-family:monospace">${f.channel_count}ch</td>
                                <td style="padding:8px;white-space:nowrap">
                                    <button class="btn-sm-action edit-fix-btn" style="padding:4px 10px;font-size:0.75rem;margin-right:6px;color:var(--accent-blue);border-color:var(--accent-blue)" onclick="window.UI.openEditFixtureModal('${f.id}')">✏️ Edit</button>
                                    <button class="btn-danger" style="padding:4px 10px;font-size:0.75rem" onclick="if(confirm('Delete fixture ${f.name}?')) window.API.del('/api/patch/${f.id}').then(()=>window.UI.loadFixtures())">Delete</button>
                                </td>
                            </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            `;
        }
        this.renderProfileLibrary();
    },

    renderFilteredFixtures() {
        const list = document.getElementById('fixtureList');
        if (!list) return;
        list.innerHTML = '';

        const visible = this.getVisibleFixtures();
        if (visible.length === 0) {
            const pageData = this.state.presetsData?.pages?.[this.state.activePage];
            const pageName = pageData?.label || this.state.activePage;
            const emptyCard = document.createElement('div');
            emptyCard.className = 'empty-fixtures-card';
            emptyCard.innerHTML = `
                <p style="margin-bottom:8px">No fixtures assigned to <strong>"${pageName}"</strong></p>
                <button type="button" class="btn-sm-action" id="btnAssignToCurrentPage" style="padding:6px 14px; font-weight:700; color:var(--accent-blue)">⚙️ Assign Fixtures</button>
            `;
            const assignBtn = emptyCard.querySelector('#btnAssignToCurrentPage');
            if (assignBtn && this.openEditPageModalForPage) {
                assignBtn.addEventListener('click', () => {
                    this.openEditPageModalForPage(this.state.activePage);
                });
            }
            list.appendChild(emptyCard);
            this.updateSelectionUI();
            return;
        }

        visible.forEach((fix, index) => {
            const card = document.createElement('div');
            card.className = 'fixture-card';
            card.dataset.fixtureId = fix.id;
            if (this.state.selectedFixtures.includes(fix.id)) {
                card.classList.add('selected-fixture');
            }

            // Row 1: Header (Index + Name + Actions)
            const headerRow = document.createElement('div');
            headerRow.className = 'fix-card-header';

            const titleGroup = document.createElement('div');
            titleGroup.className = 'fix-card-title-group';

            const profData = this.allProfiles?.[fix.profile_id] || {};
            const fixImgUrl = this.getFixtureImage(fix.profile_id, profData);
            const thumbImg = document.createElement('img');
            thumbImg.className = 'fix-card-thumb';
            thumbImg.src = fixImgUrl;
            thumbImg.alt = fix.name || 'Fixture';
            thumbImg.loading = 'lazy';

            const idxBadge = document.createElement('span');
            idxBadge.className = 'fix-idx-badge';
            idxBadge.textContent = `#${index + 1}`;

            const name = document.createElement('span');
            name.className = 'fix-title';
            name.textContent = fix.name || `Fixture ${index + 1}`;
            name.title = fix.name || `Fixture ${index + 1}`;

            titleGroup.appendChild(thumbImg);
            titleGroup.appendChild(idxBadge);
            titleGroup.appendChild(name);

            const actionGroup = document.createElement('div');
            actionGroup.className = 'fix-card-actions';

            const locBtn = document.createElement('button');
            locBtn.type = 'button';
            locBtn.className = 'fix-locate-btn';
            locBtn.textContent = 'Locate';
            locBtn.title = 'Flash fixture at 100% white for 5s';
            locBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                window.API.post(`/api/locate/${fix.id}`);
                window.API.showToast(`Locating ${fix.name}...`, 'info');
            });

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'fix-edit-btn';
            editBtn.textContent = '⚙️';
            editBtn.title = `Edit ${fix.name} (Address, Profile, Name)`;
            editBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.openEditFixtureModal(fix.id);
            });

            actionGroup.appendChild(locBtn);
            actionGroup.appendChild(editBtn);

            headerRow.appendChild(titleGroup);
            headerRow.appendChild(actionGroup);

            // Row 2: Sub-meta Info (Color Dot + DMX Address + Channels + Clean Profile Tag)
            const metaRow = document.createElement('div');
            metaRow.className = 'fix-card-meta-row';

            const metaLeft = document.createElement('div');
            metaLeft.className = 'fix-meta-left';

            const dot = document.createElement('span');
            dot.className = 'fix-color-dot';
            dot.id = `fixDot_${fix.id}`;

            const addrTag = document.createElement('span');
            addrTag.className = 'fix-addr-tag';
            addrTag.textContent = `DMX ${fix.start_address}`;

            const chTag = document.createElement('span');
            chTag.className = 'fix-chan-tag';
            chTag.textContent = `${fix.channel_count}ch`;

            metaLeft.appendChild(dot);
            metaLeft.appendChild(addrTag);
            metaLeft.appendChild(chTag);

            // Clean profile name display
            const rawProfile = fix.profile_name || fix.profile_id || '';
            const cleanProfile = rawProfile
                .replace(/^3-Channel\s*/i, '')
                .replace(/MOVING_HEAD_/i, 'MH ')
                .replace(/\(Dim\/WW\/Strobe\)/i, 'COB PAR')
                .replace(/\(.*?\)/g, '')
                .trim();

            const profTag = document.createElement('span');
            profTag.className = 'fix-profile-tag';
            profTag.textContent = cleanProfile || 'Generic';
            profTag.title = rawProfile;

            metaRow.appendChild(metaLeft);
            metaRow.appendChild(profTag);

            // Row 3: Level Fader Row (Interactive Slider + FL / 0 buttons)
            const levelRow = document.createElement('div');
            levelRow.className = 'fix-level-row';

            const sliderWrap = document.createElement('div');
            sliderWrap.className = 'fix-slider-wrap';

            const slider = document.createElement('input');
            slider.type = 'range';
            slider.className = 'fix-level-slider';
            slider.id = `fixSlider_${fix.id}`;
            slider.min = '0';
            slider.max = '255';
            slider.value = '0';
            slider.title = `Dimmer intensity for ${fix.name}`;

            sliderWrap.appendChild(slider);

            const pctLabel = document.createElement('span');
            pctLabel.className = 'fix-level-pct';
            pctLabel.id = `fixPct_${fix.id}`;
            pctLabel.textContent = '0%';

            const snapWrap = document.createElement('div');
            snapWrap.className = 'fix-snap-wrap';

            const btnFull = document.createElement('button');
            btnFull.type = 'button';
            btnFull.className = 'fix-btn-snap fix-btn-fl';
            btnFull.textContent = 'FL';
            btnFull.title = 'Full Brightness (100%)';

            const btnZero = document.createElement('button');
            btnZero.type = 'button';
            btnZero.className = 'fix-btn-snap fix-btn-zero';
            btnZero.textContent = '0';
            btnZero.title = 'Blackout / Cut (0%)';

            snapWrap.appendChild(btnFull);
            snapWrap.appendChild(btnZero);

            // Slider events
            const sendDimmer = (val) => {
                const pct = Math.round((val / 255) * 100);
                pctLabel.textContent = `${pct}%`;
                this.throttle(`dimmer_${fix.id}`, 30, () => {
                    window.API.wsSend({ type: 'dimmer', fixture_id: fix.id, value: val });
                });
            };

            slider.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                slider.dataset.dragging = 'true';
                const onUp = () => {
                    delete slider.dataset.dragging;
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                };
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            });
            slider.addEventListener('change', (e) => {
                e.stopPropagation();
                delete slider.dataset.dragging;
                sendDimmer(parseInt(slider.value));
            });
            slider.addEventListener('click', (e) => e.stopPropagation());
            slider.addEventListener('input', (e) => {
                e.stopPropagation();
                sendDimmer(parseInt(slider.value));
            });

            const handleFull = (e) => {
                e.preventDefault();
                e.stopPropagation();
                slider.value = '255';
                pctLabel.textContent = '100%';
                btnFull.classList.add('active');
                setTimeout(() => btnFull.classList.remove('active'), 200);
                window.API.wsSend({ type: 'dimmer', fixture_id: fix.id, value: 255 });
            };

            const handleZero = (e) => {
                e.preventDefault();
                e.stopPropagation();
                slider.value = '0';
                pctLabel.textContent = '0%';
                btnZero.classList.add('active');
                setTimeout(() => btnZero.classList.remove('active'), 200);
                window.API.wsSend({ type: 'dimmer', fixture_id: fix.id, value: 0 });
            };

            btnFull.addEventListener('click', handleFull);
            btnFull.addEventListener('pointerdown', (e) => e.stopPropagation());

            btnZero.addEventListener('click', handleZero);
            btnZero.addEventListener('pointerdown', (e) => e.stopPropagation());

            levelRow.appendChild(sliderWrap);
            levelRow.appendChild(pctLabel);
            levelRow.appendChild(snapWrap);

            card.appendChild(headerRow);
            card.appendChild(metaRow);
            card.appendChild(levelRow);

            // Dual-White CCT controls for PAR fixtures with amber/white channels
            const fixChs = fix.channels || fix.profile?.channels || [];
            const hasFixWw = fixChs.some(c => (c.type || '').toLowerCase() === 'amber' || (c.name || '').toLowerCase().includes('warm'));
            const hasFixCw = fixChs.some(c => (c.type || '').toLowerCase() === 'white' || (c.name || '').toLowerCase().includes('cool'));

            if (hasFixWw || hasFixCw) {
                const cctBox = document.createElement('div');
                cctBox.className = 'fix-cct-container';

                const sendFixWw = (val) => {
                    const pct = Math.round((val / 255) * 100);
                    const l = document.getElementById(`fixWwPct_${fix.id}`);
                    if (l) l.textContent = `${pct}%`;
                    this.throttle(`ww_${fix.id}`, 30, () => {
                        window.API.wsSend({
                            type: 'programmer_batch',
                            fixture_ids: [fix.id],
                            attributes: { amber: val }
                        });
                    });
                };

                const sendFixCw = (val) => {
                    const pct = Math.round((val / 255) * 100);
                    const l = document.getElementById(`fixCwPct_${fix.id}`);
                    if (l) l.textContent = `${pct}%`;
                    this.throttle(`cw_${fix.id}`, 30, () => {
                        window.API.wsSend({
                            type: 'programmer_batch',
                            fixture_ids: [fix.id],
                            attributes: { white: val }
                        });
                    });
                };

                if (hasFixWw) {
                    const row = document.createElement('div');
                    row.className = 'cct-slider-row';
                    const lbl = document.createElement('span');
                    lbl.className = 'cct-label cct-label-ww';
                    lbl.textContent = 'WW';
                    lbl.title = 'Warm White (~3200K Yellowish)';

                    const s = document.createElement('input');
                    s.type = 'range';
                    s.className = 'cct-slider cct-slider-ww';
                    s.id = `fixWwSlider_${fix.id}`;
                    s.min = '0';
                    s.max = '255';
                    s.value = '0';
                    s.addEventListener('pointerdown', (e) => {
                        e.stopPropagation();
                        s.dataset.dragging = 'true';
                        const onUp = () => { delete s.dataset.dragging; window.removeEventListener('pointerup', onUp); };
                        window.addEventListener('pointerup', onUp);
                    });
                    s.addEventListener('click', (e) => e.stopPropagation());
                    s.addEventListener('input', (e) => { e.stopPropagation(); sendFixWw(parseInt(s.value)); });

                    const p = document.createElement('span');
                    p.className = 'cct-pct cct-pct-ww';
                    p.id = `fixWwPct_${fix.id}`;
                    p.textContent = '0%';

                    row.appendChild(lbl);
                    row.appendChild(s);
                    row.appendChild(p);
                    cctBox.appendChild(row);
                }

                if (hasFixCw) {
                    const row = document.createElement('div');
                    row.className = 'cct-slider-row';
                    const lbl = document.createElement('span');
                    lbl.className = 'cct-label cct-label-cw';
                    lbl.textContent = 'CW';
                    lbl.title = 'Cool White (~5600K Light White)';

                    const s = document.createElement('input');
                    s.type = 'range';
                    s.className = 'cct-slider cct-slider-cw';
                    s.id = `fixCwSlider_${fix.id}`;
                    s.min = '0';
                    s.max = '255';
                    s.value = '0';
                    s.addEventListener('pointerdown', (e) => {
                        e.stopPropagation();
                        s.dataset.dragging = 'true';
                        const onUp = () => { delete s.dataset.dragging; window.removeEventListener('pointerup', onUp); };
                        window.addEventListener('pointerup', onUp);
                    });
                    s.addEventListener('click', (e) => e.stopPropagation());
                    s.addEventListener('input', (e) => { e.stopPropagation(); sendFixCw(parseInt(s.value)); });

                    const p = document.createElement('span');
                    p.className = 'cct-pct cct-pct-cw';
                    p.id = `fixCwPct_${fix.id}`;
                    p.textContent = '0%';

                    row.appendChild(lbl);
                    row.appendChild(s);
                    row.appendChild(p);
                    cctBox.appendChild(row);
                }

                const presetsRow = document.createElement('div');
                presetsRow.className = 'cct-presets-row';

                const bWarm = document.createElement('button');
                bWarm.type = 'button';
                bWarm.className = 'cct-preset-btn btn-warm';
                bWarm.textContent = '3200K';
                bWarm.title = 'Warm White 100%, Cool White 0%';
                bWarm.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const sww = document.getElementById(`fixWwSlider_${fix.id}`);
                    const scw = document.getElementById(`fixCwSlider_${fix.id}`);
                    if (sww) { sww.value = '255'; document.getElementById(`fixWwPct_${fix.id}`).textContent = '100%'; }
                    if (scw) { scw.value = '0'; document.getElementById(`fixCwPct_${fix.id}`).textContent = '0%'; }
                    window.API.wsSend({ type: 'programmer_batch', fixture_ids: [fix.id], attributes: { amber: 255, white: 0 } });
                });

                const bNeutral = document.createElement('button');
                bNeutral.type = 'button';
                bNeutral.className = 'cct-preset-btn btn-neutral';
                bNeutral.textContent = '4500K';
                bNeutral.title = 'Blend Both (50/50)';
                bNeutral.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const sww = document.getElementById(`fixWwSlider_${fix.id}`);
                    const scw = document.getElementById(`fixCwSlider_${fix.id}`);
                    if (sww) { sww.value = '255'; document.getElementById(`fixWwPct_${fix.id}`).textContent = '100%'; }
                    if (scw) { scw.value = '255'; document.getElementById(`fixCwPct_${fix.id}`).textContent = '100%'; }
                    window.API.wsSend({ type: 'programmer_batch', fixture_ids: [fix.id], attributes: { amber: 255, white: 255 } });
                });

                const bCool = document.createElement('button');
                bCool.type = 'button';
                bCool.className = 'cct-preset-btn btn-cool';
                bCool.textContent = '5600K';
                bCool.title = 'Cool White 100%, Warm White 0%';
                bCool.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const sww = document.getElementById(`fixWwSlider_${fix.id}`);
                    const scw = document.getElementById(`fixCwSlider_${fix.id}`);
                    if (sww) { sww.value = '0'; document.getElementById(`fixWwPct_${fix.id}`).textContent = '0%'; }
                    if (scw) { scw.value = '255'; document.getElementById(`fixCwPct_${fix.id}`).textContent = '100%'; }
                    window.API.wsSend({ type: 'programmer_batch', fixture_ids: [fix.id], attributes: { amber: 0, white: 255 } });
                });

                presetsRow.appendChild(bWarm);
                presetsRow.appendChild(bNeutral);
                presetsRow.appendChild(bCool);
                cctBox.appendChild(presetsRow);

                card.appendChild(cctBox);
            }

            // Single click (with shift/ctrl support)
            card.addEventListener('click', (e) => {
                this.state.activeGroupId = null;
                if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    const idx = this.state.selectedFixtures.indexOf(fix.id);
                    if (idx > -1) this.state.selectedFixtures.splice(idx, 1);
                    else this.state.selectedFixtures.push(fix.id);
                } else {
                    this.state.selectedFixtures = [fix.id];
                }
                this.updateSelectionUI();
            });

            // Double click: select all fixtures of same profile across stage
            card.addEventListener('dblclick', () => {
                this.state.activeGroupId = null;
                const targetProfile = fix.profile_id;
                const matches = this.state.patchData.filter(f => f.profile_id === targetProfile).map(f => f.id);
                this.state.selectedFixtures = matches;
                this.updateSelectionUI();
                window.API.showToast(`Selected all ${matches.length} ${fix.profile_name || fix.profile_id} fixtures`, 'info');
            });

            list.appendChild(card);
        });

        this.updateSelectionUI();
        this.renderStageStrip();
    },

    async loadPalettes() {
        const palettes = await window.API.get('/api/palettes');
        if (!palettes) return;

        const cp = document.getElementById('colorPalettes');
        if (cp && palettes.colors) {
            cp.innerHTML = '';
            for (const [id, col] of Object.entries(palettes.colors)) {
                const swatch = document.createElement('div');
                swatch.className = 'palette-swatch';
                swatch.style.backgroundColor = col.hex;
                swatch.title = col.label;
                swatch.addEventListener('click', () => {
                    const slR = document.getElementById('slR');
                    const slG = document.getElementById('slG');
                    const slB = document.getElementById('slB');
                    const slW = document.getElementById('slW');
                    if (slR) slR.value = col.red || 0;
                    if (slG) slG.value = col.green || 0;
                    if (slB) slB.value = col.blue || 0;
                    if (slW) slW.value = col.white || 0;
                    this.updateColorValues();
                    this.sendProgrammerAttributes({
                        red: col.red || 0,
                        green: col.green || 0,
                        blue: col.blue || 0,
                        white: col.white || 0
                    });
                });
                cp.appendChild(swatch);
            }
        }

        const pp = document.getElementById('positionPalettes');
        if (pp && palettes.positions) {
            pp.innerHTML = '';
            for (const [id, pos] of Object.entries(palettes.positions)) {
                const btn = document.createElement('div');
                btn.className = 'pos-btn';
                btn.textContent = pos.label;
                btn.addEventListener('click', () => {
                    this.state.pan = pos.pan;
                    this.state.tilt = pos.tilt;
                    
                    const pad = document.getElementById('xyPad');
                    const cursor = document.getElementById('xyCursor');
                    const panVal = document.getElementById('panVal');
                    const tiltVal = document.getElementById('tiltVal');
                    
                    if (panVal) panVal.textContent = this.state.pan;
                    if (tiltVal) tiltVal.textContent = this.state.tilt;
                    
                    if (pad && cursor) {
                        const px = this.state.pan / 65535;
                        const py = this.state.tilt / 65535;
                        cursor.style.left = `${px * 100}%`;
                        cursor.style.top = `${py * 100}%`;
                    }

                    this.sendProgrammerAttributes({ pan: pos.pan, tilt: pos.tilt });
                });
                pp.appendChild(btn);
            }
        }
    },

    handleMessage(msg) {
        if (!msg || !msg.type) return;
        
        if (msg.type === 'status') {
            const data = msg.data || {};
            const badge = document.getElementById('statusBadge');
            const label = document.getElementById('statusLabel');
            const fpsBadge = document.getElementById('fpsBadge');

            if (fpsBadge) {
                const fpsVal = data.dmx_fps !== undefined ? data.dmx_fps : (data.fps !== undefined ? data.fps : 33.0);
                const periodMs = fpsVal > 0 ? (1000.0 / fpsVal).toFixed(1) : '30.3';
                fpsBadge.textContent = `${fpsVal} FPS · ${periodMs}ms`;
            }
            
            if (data.connected === false && !data.dmx_connected) {
                if (badge) badge.className = 'status-badge offline clickable-badge';
                if (label) label.textContent = 'Offline';
            } else {
                if (badge) badge.className = 'status-badge online clickable-badge';
                if (label) label.textContent = data.backend || 'Art-Net 6454';
            }

            if (data.blackout !== undefined && data.blackout !== this.state.blackout) {
                this.updateBlackoutUI(Boolean(data.blackout));
            }

            if (data.master !== undefined && Math.abs(data.master - this.state.master) > 2) {
                this.state.master = data.master;
                const topSlider = document.getElementById('topGrandMaster');
                const topVal = document.getElementById('topGrandMasterVal');
                if (topSlider) topSlider.value = data.master;
                if (topVal) topVal.textContent = `${Math.round((data.master / 255) * 100)}%`;

                const thumb = document.getElementById('masterThumb');
                const valLabel = document.getElementById('masterValue');
                if (thumb) {
                    const y = (1 - (this.state.master / 255)) * 152;
                    thumb.style.top = `${y}px`;
                }
                if (valLabel) valLabel.textContent = this.state.master;
            }

            if (data.strobe_master !== undefined && Math.abs(data.strobe_master - this.state.strobeMaster) > 2) {
                this.state.strobeMaster = data.strobe_master;
                const thumb = document.getElementById('strobeThumb');
                const valLabel = document.getElementById('strobeValue');
                if (thumb) {
                    const y = (1 - (this.state.strobeMaster / 255.0)) * 152;
                    thumb.style.top = `${y}px`;
                }
                if (valLabel) {
                    const hz = (0.5 + (this.state.strobeMaster / 255.0) * 19.5).toFixed(1);
                    valLabel.textContent = this.state.strobeMaster === 0 ? 'OFF' : `${hz} Hz`;
                }
            }

            if (data.fx) {
                if (data.fx.speed_bpm !== undefined && Math.abs(data.fx.speed_bpm - this.state.speedBpm) > 1) {
                    this.state.speedBpm = data.fx.speed_bpm;
                    const thumb = document.getElementById('speedThumb');
                    const valLabel = document.getElementById('speedValue');
                    if (thumb) {
                        const y = (1 - ((this.state.speedBpm - 5) / 235)) * 152;
                        thumb.style.top = `${Math.max(0, Math.min(152, y))}px`;
                    }
                    if (valLabel) valLabel.textContent = `${Math.round(this.state.speedBpm)} BPM`;
                }
                if (data.fx.size !== undefined && Math.abs(data.fx.size - this.state.fxSize) > 1) {
                    this.state.fxSize = data.fx.size;
                    const thumb = document.getElementById('fxSizeThumb');
                    const valLabel = document.getElementById('fxSizeValue');
                    if (thumb) {
                        const y = (1 - (this.state.fxSize / 100)) * 152;
                        thumb.style.top = `${Math.max(0, Math.min(152, y))}px`;
                    }
                    if (valLabel) valLabel.textContent = `${Math.round(this.state.fxSize)}%`;
                }
            }
            
            if (data.blind !== undefined && data.blind !== this.state.blind) {
                this.state.blind = data.blind;
                const btn = document.getElementById('blindBtn');
                if (btn) btn.classList.toggle('active', this.state.blind);
            }

            if (data.blackout !== undefined && data.blackout !== this.state.blackout) {
                this.updateBlackoutUI(data.blackout);
            }

            if (data.active_scene !== undefined) {
                this.state.activeScene = data.active_scene;
                document.querySelectorAll('.scene-btn').forEach(btn => {
                    btn.classList.toggle('active', !!data.active_scene && btn.dataset.name === data.active_scene);
                });
            }

            if (Array.isArray(data.active_switches)) {
                this.state.activeSwitches = new Set(data.active_switches);
                document.querySelectorAll('.switch-btn').forEach(btn => {
                    btn.classList.toggle('active', this.state.activeSwitches.has(btn.dataset.name));
                });
            }
        } else if (msg.type === 'dmx_frame') {
            if (window.DMXMonitor) window.DMXMonitor.update(msg.data);
            if (window.Stage3D) window.Stage3D.updateDMX(msg.data);

            const preData = msg.pre_data || msg.data;
            this.state.lastPreData = preData;
            this.state.lastWireData = msg.data;

            if (this.state.patchData && (msg.data || preData)) {
                this.state.patchData.forEach(fix => {
                    const startAddr = fix.start_address;
                    const channels = fix.channels || fix.profile?.channels || [];
                    if (!startAddr || !channels.length) return;

                    // 1. Compute fader dimmer value using preData (preserves levels during Blackout / Master=0)
                    let dimmerVal = null;
                    let rVal = 0, gVal = 0, bVal = 0, hasRgb = false;
                    let aVal = 0, wVal = 0;

                    channels.forEach((ch, idx) => {
                        const val = (preData ? preData[startAddr - 1 + idx] : 0) || 0;
                        const type = (ch.type || '').toLowerCase();
                        if (type === 'dimmer') dimmerVal = val;
                        else if (type === 'red') { rVal = val; hasRgb = true; }
                        else if (type === 'green') { gVal = val; hasRgb = true; }
                        else if (type === 'blue') { bVal = val; hasRgb = true; }
                        else if (type === 'amber' || type === 'warm_white' || type === 'ww') { aVal = val; }
                        else if (type === 'white' || type === 'cool_white' || type === 'cw') { wVal = val; }
                    });

                    if (dimmerVal === null) {
                        dimmerVal = hasRgb ? Math.max(rVal, gVal, bVal) : (aVal || wVal || 0);
                    }

                    const slider = document.getElementById(`fixSlider_${fix.id}`);
                    const pct = document.getElementById(`fixPct_${fix.id}`);
                    if (slider && !slider.dataset.dragging) {
                        slider.value = dimmerVal;
                    }
                    if (pct && (!slider || !slider.dataset.dragging)) {
                        const pctVal = Math.round((dimmerVal / 255) * 100);
                        pct.textContent = `${pctVal}%`;
                    }

                    const wwSlider = document.getElementById(`fixWwSlider_${fix.id}`);
                    const wwPct = document.getElementById(`fixWwPct_${fix.id}`);
                    if (wwSlider && !wwSlider.dataset.dragging) {
                        wwSlider.value = aVal;
                        if (wwPct) wwPct.textContent = `${Math.round((aVal / 255) * 100)}%`;
                    }
                    const cwSlider = document.getElementById(`fixCwSlider_${fix.id}`);
                    const cwPct = document.getElementById(`fixCwPct_${fix.id}`);
                    if (cwSlider && !cwSlider.dataset.dragging) {
                        cwSlider.value = wVal;
                        if (cwPct) cwPct.textContent = `${Math.round((wVal / 255) * 100)}%`;
                    }

                    // 2. Compute physical beam glow dot using raw wire output (msg.data)
                    const dot = document.getElementById(`fixDot_${fix.id}`);
                    if (dot && msg.data) {
                        let wireDimmer = null;
                        let wireR = 0, wireG = 0, wireB = 0, wireHasRgb = false;
                        let wireA = 0, wireW = 0;

                        channels.forEach((ch, idx) => {
                            const val = msg.data[startAddr - 1 + idx] || 0;
                            const type = (ch.type || '').toLowerCase();
                            if (type === 'dimmer') wireDimmer = val;
                            else if (type === 'red') { wireR = val; wireHasRgb = true; }
                            else if (type === 'green') { wireG = val; wireHasRgb = true; }
                            else if (type === 'blue') { wireB = val; wireHasRgb = true; }
                            else if (type === 'amber' || type === 'warm_white' || type === 'ww') { wireA = val; }
                            else if (type === 'white' || type === 'cool_white' || type === 'cw') { wireW = val; }
                        });

                        if (wireDimmer === null) {
                            wireDimmer = wireHasRgb ? Math.max(wireR, wireG, wireB) : (wireA || wireW || 0);
                        }

                        if (wireDimmer === 0) {
                            dot.style.backgroundColor = '#0d1117';
                            dot.style.boxShadow = 'none';
                        } else if (wireHasRgb && (wireR > 0 || wireG > 0 || wireB > 0)) {
                            dot.style.backgroundColor = `rgb(${wireR}, ${wireG}, ${wireB})`;
                            dot.style.boxShadow = `0 0 6px rgb(${wireR}, ${wireG}, ${wireB})`;
                        } else if (wireA > 0 && wireW > 0 && wireDimmer > 0) {
                            // Blended Dual White (Warm White + Cool White)
                            const totalW = wireA + wireW;
                            const rBlend = Math.round((wireA * 255 + wireW * 230) / totalW);
                            const gBlend = Math.round((wireA * 195 + wireW * 240) / totalW);
                            const bBlend = Math.round((wireA * 115 + wireW * 255) / totalW);
                            dot.style.backgroundColor = `rgb(${rBlend}, ${gBlend}, ${bBlend})`;
                            dot.style.boxShadow = `0 0 6px rgba(${rBlend}, ${gBlend}, ${bBlend}, 0.75)`;
                        } else if (wireA > 0 && wireDimmer > 0) {
                            dot.style.backgroundColor = 'rgb(255, 195, 115)';
                            dot.style.boxShadow = '0 0 6px rgba(255, 195, 115, 0.7)';
                        } else if (wireW > 0 && wireDimmer > 0) {
                            dot.style.backgroundColor = 'rgb(240, 245, 255)';
                            dot.style.boxShadow = '0 0 6px rgba(240, 245, 255, 0.7)';
                        } else if (wireDimmer > 0) {
                            dot.style.backgroundColor = `rgb(${wireDimmer}, ${wireDimmer}, ${wireDimmer})`;
                            dot.style.boxShadow = '0 0 4px rgba(255, 255, 255, 0.4)';
                        } else {
                            dot.style.backgroundColor = '#0d1117';
                            dot.style.boxShadow = 'none';
                        }
                    }

                    // 3. Update Stage Rig Strip capsule (dimmer & beam glow)
                    const stagePct = document.getElementById(`stagePct_${fix.id}`);
                    const pctVal = Math.round((dimmerVal / 255) * 100);
                    if (stagePct) {
                        stagePct.textContent = `${pctVal}%`;
                    }
                    const stageGlow = document.getElementById(`stageGlow_${fix.id}`);
                    if (stageGlow && dot) {
                        stageGlow.style.backgroundColor = dot.style.backgroundColor;
                        stageGlow.style.boxShadow = dot.style.boxShadow;
                    }

                    // 4. Update Fixture Studio Inspector Matrix (Dimmer bar, Color swatch, Pan/Tilt)
                    const studioDimFill = document.getElementById(`studioDimFill_${fix.id}`);
                    const studioDimVal = document.getElementById(`studioDimVal_${fix.id}`);
                    const studioSwatch = document.getElementById(`studioSwatch_${fix.id}`);
                    if (studioDimFill) studioDimFill.style.width = `${pctVal}%`;
                    if (studioDimVal) studioDimVal.textContent = `${pctVal}%`;
                    if (studioSwatch && dot) {
                        studioSwatch.style.backgroundColor = dot.style.backgroundColor || '#0d1117';
                        studioSwatch.style.boxShadow = dot.style.boxShadow || 'none';
                    }
                    const studioPan = document.getElementById(`studioPanVal_${fix.id}`);
                    const studioTilt = document.getElementById(`studioTiltVal_${fix.id}`);
                    if (studioPan || studioTilt) {
                        let pVal = 128, tVal = 128;
                        channels.forEach((ch, idx) => {
                            const ct = (ch.type || '').toLowerCase();
                            const v = (preData ? preData[startAddr - 1 + idx] : 128) || 0;
                            if (ct === 'pan') pVal = v;
                            else if (ct === 'tilt') tVal = v;
                        });
                        if (studioPan) studioPan.textContent = `${Math.round((pVal / 255) * 100)}%`;
                        if (studioTilt) studioTilt.textContent = `${Math.round((tVal / 255) * 100)}%`;
                    }
                });

                const visible = this.getVisibleFixtures();
                let activeCount = 0;
                visible.forEach(f => {
                    const d = document.getElementById(`fixDot_${f.id}`);
                    if (d && d.style.backgroundColor && d.style.backgroundColor !== 'rgb(13, 17, 23)' && d.style.backgroundColor !== '#0d1117') {
                        activeCount++;
                    }
                });
                const stripBadge = document.getElementById('stageStripActiveCount');
                if (stripBadge) {
                    stripBadge.textContent = `${activeCount} / ${visible.length} Active`;
                }
            }

            if (this.state.groupsData && preData) {
                this.state.groupsData.forEach(grp => {
                    const grpSlider = document.getElementById(`grpSlider_${grp.id}`);
                    const grpPct = document.getElementById(`grpPct_${grp.id}`);
                    if (!grpSlider || grpSlider.dataset.dragging) return;
                    const members = grp.fixture_ids || [];
                    if (members.length === 0) return;
                    let sum = 0, count = 0;
                    members.forEach(fid => {
                        const fix = this.state.patchData?.find(f => f.id === fid);
                        if (!fix) return;
                        const startAddr = fix.start_address;
                        const channels = fix.channels || fix.profile?.channels || [];
                        let dVal = null;
                        channels.forEach((ch, idx) => {
                            if ((ch.type || '').toLowerCase() === 'dimmer') {
                                dVal = preData[startAddr - 1 + idx] || 0;
                            }
                        });
                        if (dVal !== null) {
                            sum += dVal;
                            count++;
                        }
                    });
                    if (count > 0) {
                        const avg = Math.round(sum / count);
                        grpSlider.value = avg;
                        if (grpPct) grpPct.textContent = `${Math.round((avg / 255) * 100)}%`;
                    }

                    const grpWwSlider = document.getElementById(`grpWwSlider_${grp.id}`);
                    const grpWwPct = document.getElementById(`grpWwPct_${grp.id}`);
                    const grpCwSlider = document.getElementById(`grpCwSlider_${grp.id}`);
                    const grpCwPct = document.getElementById(`grpCwPct_${grp.id}`);
                    let sumWw = 0, sumCw = 0, countWw = 0, countCw = 0;
                    members.forEach(fid => {
                        const fix = this.state.patchData?.find(f => f.id === fid);
                        if (!fix) return;
                        const startAddr = fix.start_address;
                        const channels = fix.channels || fix.profile?.channels || [];
                        channels.forEach((ch, idx) => {
                            const ct = (ch.type || '').toLowerCase();
                            const val = preData[startAddr - 1 + idx] || 0;
                            if (ct === 'amber' || ct === 'warm_white' || ct === 'ww') {
                                sumWw += val; countWw++;
                            } else if (ct === 'white' || ct === 'cool_white' || ct === 'cw') {
                                sumCw += val; countCw++;
                            }
                        });
                    });
                    if (countWw > 0 && grpWwSlider && !grpWwSlider.dataset.dragging) {
                        const avgWw = Math.round(sumWw / countWw);
                        grpWwSlider.value = avgWw;
                        if (grpWwPct) grpWwPct.textContent = `${Math.round((avgWw / 255) * 100)}%`;
                    }
                    if (countCw > 0 && grpCwSlider && !grpCwSlider.dataset.dragging) {
                        const avgCw = Math.round(sumCw / countCw);
                        grpCwSlider.value = avgCw;
                        if (grpCwPct) grpCwPct.textContent = `${Math.round((avgCw / 255) * 100)}%`;
                    }
                });
            }
        }
    }
};

document.addEventListener('DOMContentLoaded', () => {
    if (window.DMXMonitor) window.DMXMonitor.init();
    if (window.FixtureBuilder) window.FixtureBuilder.init();
    if (window.UI) window.UI.init();
});
