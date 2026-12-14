/**
 * Copyright (c) 2026 Radiance Lighting System Project
 * Distributed under the terms of the MIT License.
 * Open-standard DMX512 and Art-Net lighting control platform.
 */
window.DMXMonitor = {
    cells: [],
    prevData: [],
    selectedChannel: 1,

    init() {
        const grid = document.getElementById('dmxGrid');
        if (!grid) return;
        grid.innerHTML = '';
        this.cells = [];
        this.prevData = new Array(512).fill(0);
        
        for (let i = 0; i < 512; i++) {
            const chNum = i + 1;
            const cell = document.createElement('div');
            cell.className = 'dmx-cell';
            cell.dataset.channel = chNum;
            cell.style.cursor = 'pointer';
            cell.title = `DMX Ch ${chNum} — Click or use Arrow Keys to navigate, Space to flash, Enter for 100%`;
            cell.tabIndex = -1;
            
            const num = document.createElement('span');
            num.className = 'ch-num';
            num.textContent = chNum;
            
            const val = document.createElement('span');
            val.className = 'ch-val';
            val.textContent = '0';
            
            const bar = document.createElement('div');
            bar.className = 'dmx-bar';
            bar.style.height = '0%';
            
            cell.appendChild(num);
            cell.appendChild(val);
            cell.appendChild(bar);

            cell.addEventListener('click', () => {
                this.selectChannel(chNum, false);
            });

            grid.appendChild(cell);
            this.cells.push({ cellEl: cell, valEl: val, barEl: bar });
        }

        this.initChannelTester();
        this.initKeyboardNav();
        this.selectChannel(1, false);
    },

    selectChannel(chNum, doScroll = true) {
        chNum = Math.max(1, Math.min(512, parseInt(chNum) || 1));
        this.selectedChannel = chNum;
        
        const chInput = document.getElementById('directDmxCh');
        const slider = document.getElementById('directDmxSlider');
        const valSpan = document.getElementById('directDmxVal');
        
        if (chInput && document.activeElement !== chInput) {
            chInput.value = chNum;
        }
        
        const curVal = this.prevData[chNum - 1] || 0;
        if (slider && document.activeElement !== slider) slider.value = curVal;
        if (valSpan) valSpan.textContent = curVal;

        for (let idx = 0; idx < this.cells.length; idx++) {
            const c = this.cells[idx];
            if (idx + 1 === chNum) {
                c.cellEl.classList.add('focused');
                c.cellEl.style.outline = '2px solid var(--accent-blue)';
                c.cellEl.style.zIndex = '5';
                if (doScroll) {
                    c.cellEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                }
            } else {
                c.cellEl.classList.remove('focused');
                c.cellEl.style.outline = 'none';
                c.cellEl.style.zIndex = '1';
            }
        }
    },

    sendChannelVal(ch, val) {
        ch = Math.max(1, Math.min(512, parseInt(ch) || this.selectedChannel));
        val = Math.max(0, Math.min(255, parseInt(val) || 0));
        
        this.prevData[ch - 1] = val;
        if (this.cells[ch - 1]) {
            this.cells[ch - 1].valEl.textContent = val;
            this.cells[ch - 1].barEl.style.height = `${(val / 255) * 100}%`;
        }

        const slider = document.getElementById('directDmxSlider');
        const valSpan = document.getElementById('directDmxVal');
        if (valSpan) valSpan.textContent = val;
        if (slider && document.activeElement !== slider) slider.value = val;

        if (window.API && window.API.wsSend) {
            window.API.wsSend({
                type: 'direct_dmx',
                channel: ch,
                value: val
            });
        }
    },

    toggleChannel(ch) {
        ch = Math.max(1, Math.min(512, parseInt(ch) || this.selectedChannel));
        const curVal = this.prevData[ch - 1] || 0;
        const newVal = curVal > 0 ? 0 : 255;
        this.sendChannelVal(ch, newVal);
        return newVal;
    },

    bumpChannel(ch, delta) {
        ch = Math.max(1, Math.min(512, parseInt(ch) || this.selectedChannel));
        const curVal = this.prevData[ch - 1] || 0;
        const newVal = Math.max(0, Math.min(255, curVal + delta));
        this.sendChannelVal(ch, newVal);
        return newVal;
    },


    initChannelTester() {
        const chInput = document.getElementById('directDmxCh');
        const slider = document.getElementById('directDmxSlider');
        const valSpan = document.getElementById('directDmxVal');
        const btnFull = document.getElementById('btnDirectDmxFull');
        const btnZero = document.getElementById('btnDirectDmxZero');
        const btnClear = document.getElementById('btnClearDirectDmx');

        if (chInput) {
            chInput.addEventListener('input', (e) => {
                const ch = parseInt(e.target.value);
                if (!isNaN(ch) && ch >= 1 && ch <= 512) {
                    this.selectChannel(ch, true);
                }
            });
            chInput.addEventListener('change', (e) => {
                const ch = Math.max(1, Math.min(512, parseInt(e.target.value) || 1));
                e.target.value = ch;
                this.selectChannel(ch, true);
            });
        }

        if (slider) {
            slider.addEventListener('input', (e) => {
                const ch = this.selectedChannel;
                this.sendChannelVal(ch, e.target.value);
            });
        }

        if (btnFull) {
            btnFull.addEventListener('click', () => {
                this.sendChannelVal(this.selectedChannel, 255);
            });
        }

        if (btnZero) {
            btnZero.addEventListener('click', () => {
                this.sendChannelVal(this.selectedChannel, 0);
            });
        }

        const btnAllFull = document.getElementById('btnAllDmxFull');
        if (btnAllFull) {
            btnAllFull.addEventListener('click', () => {
                if (window.API && window.API.wsSend) {
                    window.API.wsSend({ type: 'all_dmx', value: 255 });
                }
                if (window.API && window.API.showToast) {
                    window.API.showToast('⚡ ALL 512 channels set to 100% — every light on rig should turn ON', 'success');
                }
            });
        }

        if (btnClear) {
            btnClear.addEventListener('click', () => {
                if (window.API && window.API.wsSend) {
                    window.API.wsSend({ type: 'clear_direct_dmx' });
                }
                if (slider) slider.value = 0;
                if (valSpan) valSpan.textContent = 0;
                if (window.API && window.API.showToast) {
                    window.API.showToast('Cleared all direct channel test overrides — returned to cues', 'info');
                }
            });
        }
    },

    initKeyboardNav() {
        window.addEventListener('keydown', (e) => {
            // Only active when DMX Universe tab is currently visible
            const paneDmx = document.getElementById('paneDmx');
            if (!paneDmx || !paneDmx.classList.contains('active')) return;

            // Don't hijack keystrokes if typing inside text fields or search boxes
            const activeEl = document.activeElement;
            const activeTag = activeEl ? activeEl.tagName.toLowerCase() : '';
            const activeId = activeEl ? activeEl.id : '';

            // Handle direct channel number input special case
            if (activeId === 'directDmxCh') {
                if (e.key === 'Enter' || e.key === 'Escape') {
                    activeEl.blur();
                    e.preventDefault();
                    return;
                }
                return;
            }

            if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
                if (activeId !== 'directDmxSlider') {
                    return;
                }
            }

            let handled = false;
            let curCh = this.selectedChannel || 1;

            switch (e.key) {
                case 'ArrowRight':
                    curCh = Math.min(512, curCh + 1);
                    this.selectChannel(curCh, true);
                    handled = true;
                    break;
                case 'ArrowLeft':
                    curCh = Math.max(1, curCh - 1);
                    this.selectChannel(curCh, true);
                    handled = true;
                    break;
                case 'ArrowDown':
                    // Grid has 32 columns per row: move down 1 row (+32)
                    curCh = Math.min(512, curCh + 32);
                    this.selectChannel(curCh, true);
                    handled = true;
                    break;
                case 'ArrowUp':
                    // Grid has 32 columns per row: move up 1 row (-32)
                    curCh = Math.max(1, curCh - 32);
                    this.selectChannel(curCh, true);
                    handled = true;
                    break;
                case ' ': // Spacebar: toggle 0% <-> 100% (instant test flash)
                    this.toggleChannel(curCh);
                    handled = true;
                    break;
                case 'Enter': // Enter: toggle or set to 100% (255)
                    const curVal = this.prevData[curCh - 1] || 0;
                    this.sendChannelVal(curCh, curVal === 255 ? 0 : 255);
                    handled = true;
                    break;
                case '+':
                case '=':
                case 'PageUp':
                case ']':
                    this.bumpChannel(curCh, 25);
                    handled = true;
                    break;
                case '-':
                case '_':
                case 'PageDown':
                case '[':
                    this.bumpChannel(curCh, -25);
                    handled = true;
                    break;
                case '0':
                    this.sendChannelVal(curCh, 0);
                    handled = true;
                    break;
                case 'Home':
                    this.selectChannel(1, true);
                    handled = true;
                    break;
                case 'End':
                    this.selectChannel(512, true);
                    handled = true;
                    break;
            }

            if (handled) {
                e.preventDefault();
            }
        });
    },

    update(data) {
        if (!this.cells.length || !data) return;
        for (let i = 0; i < 512; i++) {
            const val = data[i] || 0;
            if (val !== this.prevData[i]) {
                this.prevData[i] = val;
                this.cells[i].valEl.textContent = val;
                this.cells[i].barEl.style.height = `${(val / 255) * 100}%`;
                
                // Keep direct fader in sync if this is the active channel
                if (i + 1 === this.selectedChannel) {
                    const slider = document.getElementById('directDmxSlider');
                    const valSpan = document.getElementById('directDmxVal');
                    if (valSpan) valSpan.textContent = val;
                    if (slider && document.activeElement !== slider) {
                        slider.value = val;
                    }
                }
            }
        }
    }
};

