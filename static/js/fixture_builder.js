/**
 * Copyright (c) 2026 Radiance Lighting System Project
 * Distributed under the terms of the MIT License.
 * Open-standard DMX512 and Art-Net lighting control platform.
 */
window.FixtureBuilder = {
    channelTypes: [
        'dimmer', 'shutter', 'pan', 'tilt', 'pan_fine', 'tilt_fine',
        'red', 'green', 'blue', 'white', 'amber', 'uv',
        'color_wheel', 'gobo', 'prism', 'prism_rot',
        'zoom', 'focus', 'macro', 'speed', 'reset', 'lamp'
    ],
    
    getDefaultValue(type) {
        const defaults = {
            dimmer: 0, shutter: 255, pan: 128, tilt: 128, pan_fine: 0, tilt_fine: 0, focus: 128, zoom: 128
        };
        return defaults[type] !== undefined ? defaults[type] : 0;
    },

    init() {
        const openBtn = document.getElementById('openProfileModal');
        const modal = document.getElementById('profileModal');
        const closeBtns = document.querySelectorAll('.modal-close[data-close="profileModal"]');
        const chCount = document.getElementById('profChCount');
        const saveBtn = document.getElementById('profSaveBtn');

        if (openBtn) {
            openBtn.addEventListener('click', () => {
                const idInput = document.getElementById('profId');
                const nameInput = document.getElementById('profName');
                const countInput = document.getElementById('profChCount');
                const modalTitle = modal?.querySelector('h2');
                if (idInput) {
                    idInput.value = '';
                    idInput.readOnly = false;
                    idInput.style.opacity = '1';
                }
                if (nameInput) nameInput.value = '';
                if (countInput) countInput.value = '1';
                if (modalTitle) modalTitle.textContent = 'Create Fixture Profile';
                this.renderRows();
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

        if (chCount) {
            chCount.addEventListener('input', () => this.renderRows());
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', () => this.save());
        }
    },

    async editProfile(profileId) {
        if (!window.UI || !window.UI.allProfiles) {
            if (window.UI?.loadProfiles) await window.UI.loadProfiles();
        }
        const prof = window.UI?.allProfiles?.[profileId];
        if (!prof) {
            window.API.showToast(`Profile '${profileId}' not found`, 'error');
            return;
        }

        const modal = document.getElementById('profileModal');
        const idInput = document.getElementById('profId');
        const nameInput = document.getElementById('profName');
        const countInput = document.getElementById('profChCount');
        const modalTitle = modal?.querySelector('h2');

        if (idInput) {
            idInput.value = profileId;
            idInput.readOnly = true;
            idInput.style.opacity = '0.7';
        }
        if (nameInput) nameInput.value = prof.name || '';
        if (countInput) countInput.value = prof.channel_count || 1;
        if (modalTitle) modalTitle.textContent = `✏️ Edit Profile: ${prof.name}`;

        this.renderRows();

        const rowsContainer = document.getElementById('profChannelRows');
        if (rowsContainer && Array.isArray(prof.channels)) {
            const rows = rowsContainer.children;
            prof.channels.forEach((ch, idx) => {
                if (rows[idx]) {
                    const select = rows[idx].querySelector('select');
                    const inputs = rows[idx].querySelectorAll('input');
                    if (select && ch.type) select.value = ch.type;
                    if (inputs[0] && ch.name) inputs[0].value = ch.name;
                    if (inputs[1] && ch.default_value !== undefined) inputs[1].value = ch.default_value;
                }
            });
        }

        if (modal) modal.classList.add('show');
    },


    renderRows() {
        const countInput = document.getElementById('profChCount');
        const rowsContainer = document.getElementById('profChannelRows');
        if (!countInput || !rowsContainer) return;

        const count = parseInt(countInput.value, 10);
        if (isNaN(count) || count < 1 || count > 512) return;

        rowsContainer.innerHTML = '';
        for (let i = 0; i < count; i++) {
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.gap = '10px';
            row.style.marginBottom = '10px';

            const label = document.createElement('span');
            label.textContent = `Ch ${i + 1}`;
            label.style.width = '50px';

            const select = document.createElement('select');
            select.className = 'form-select';
            this.channelTypes.forEach(t => {
                const opt = document.createElement('option');
                opt.value = t;
                opt.textContent = t;
                select.appendChild(opt);
            });

            const defInput = document.createElement('input');
            defInput.type = 'number';
            defInput.className = 'form-input';
            defInput.value = this.getDefaultValue(this.channelTypes[0]);
            
            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.className = 'form-input';
            nameInput.value = this.channelTypes[0].charAt(0).toUpperCase() + this.channelTypes[0].slice(1);

            select.addEventListener('change', (e) => {
                const t = e.target.value;
                defInput.value = this.getDefaultValue(t);
                nameInput.value = t.charAt(0).toUpperCase() + t.slice(1);
            });

            row.appendChild(label);
            row.appendChild(select);
            row.appendChild(nameInput);
            row.appendChild(defInput);
            rowsContainer.appendChild(row);
        }
    },

    async save() {
        const idInput = document.getElementById('profId');
        const nameInput = document.getElementById('profName');
        const countInput = document.getElementById('profChCount');
        const rowsContainer = document.getElementById('profChannelRows');
        const modal = document.getElementById('profileModal');

        if (!idInput || !nameInput || !countInput || !rowsContainer) return;

        const id = idInput.value;
        const name = nameInput.value;
        const channel_count = parseInt(countInput.value, 10);

        if (!id || !name || isNaN(channel_count)) {
            window.API.showToast('Please fill all profile fields', 'error');
            return;
        }

        const channels = [];
        const rows = rowsContainer.children;
        for (let i = 0; i < rows.length; i++) {
            const select = rows[i].querySelector('select');
            const inputs = rows[i].querySelectorAll('input');
            channels.push({
                offset: i,
                type: select.value,
                name: inputs[0].value,
                default_value: parseInt(inputs[1].value, 10) || 0
            });
        }

        const existingProf = window.UI?.allProfiles?.[id];
        const body = {
            id,
            name,
            manufacturer: existingProf?.manufacturer || 'Custom',
            category: existingProf?.category || 'Custom & User',
            channel_count,
            channels
        };


        const res = await window.API.post('/api/profiles', body);
        await window.API.post('/api/fixtures/custom', {
            manufacturer: body.manufacturer,
            model: body.name,
            mode_name: `${body.channel_count}CH Standard`,
            category: body.category,
            channels: body.channels
        });

        if (res && !res.error) {
            window.API.showToast('Profile saved to database', 'success');
            if (modal) modal.classList.remove('show');
            if (window.UI) window.UI.loadPatchModalProfiles(null, true);
        } else if (res && res.error) {
            window.API.showToast(`Error: ${res.error}`, 'error');
        }
    }
};
