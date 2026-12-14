/**
 * Copyright (c) 2026 Radiance Lighting System Project
 * Distributed under the terms of the MIT License.
 * Open-standard DMX512 and Art-Net lighting control platform.
 */
window.API = {
    ws: null,
    wsReady: false,
    onMessage: null,
    _reconnectDelay: 1000,
    _maxReconnectDelay: 5000,
    _reconnectTimer: null,

    async get(path) {
        try {
            const res = await fetch(path);
            let data = null;
            try { data = await res.json(); } catch(e) {}
            if (!res.ok) {
                const errMsg = (data && data.error) ? data.error : (data && data.detail) ? data.detail : `HTTP error ${res.status}`;
                throw new Error(errMsg);
            }
            return data;
        } catch (err) {
            this.showToast(err.message, 'error');
            return null;
        }
    },

    async post(path, body) {
        try {
            const res = await fetch(path, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: body ? JSON.stringify(body) : undefined
            });
            let data = null;
            try { data = await res.json(); } catch(e) {}
            if (!res.ok) {
                const errMsg = (data && data.error) ? data.error : (data && data.detail) ? data.detail : `HTTP error ${res.status}`;
                throw new Error(errMsg);
            }
            return data;
        } catch (err) {
            this.showToast(err.message, 'error');
            return null;
        }
    },

    async del(path) {
        try {
            const res = await fetch(path, { method: 'DELETE' });
            let data = null;
            try { data = await res.json(); } catch(e) {}
            if (!res.ok) {
                const errMsg = (data && data.error) ? data.error : (data && data.detail) ? data.detail : `HTTP error ${res.status}`;
                throw new Error(errMsg);
            }
            return data;
        } catch (err) {
            this.showToast(err.message, 'error');
            return null;
        }
    },

    wsSend(msg) {
        if (this.wsReady && this.ws) {
            this.ws.send(JSON.stringify(msg));
        }
    },

    connect() {
        if (this.ws) {
            this.ws.close();
        }
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        this.ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

        this.ws.onopen = () => {
            this.wsReady = true;
            this._reconnectDelay = 1000;
            this.showToast('Console engine connected', 'success');
            if (this.onMessage) {
                this.onMessage({ type: 'status', data: { connected: true } });
            }
        };

        this.ws.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                if (this.onMessage) this.onMessage(msg);
            } catch (err) {
                console.error('WebSocket message parse error', err);
            }
        };

        this.ws.onclose = () => {
            this.wsReady = false;
            if (this.onMessage) {
                this.onMessage({ type: 'status', data: { connected: false } });
            }
            clearTimeout(this._reconnectTimer);
            this._reconnectTimer = setTimeout(() => this.connect(), this._reconnectDelay);
            this._reconnectDelay = Math.min(this._reconnectDelay * 2, this._maxReconnectDelay);
        };

        this.ws.onerror = () => {
            this.ws.close();
        };
    },

    showToast(msg, type) {
        const container = document.getElementById('toastContainer');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = msg;
        container.appendChild(toast);
        setTimeout(() => {
            if (toast.parentNode) {
                toast.parentNode.removeChild(toast);
            }
        }, 4000);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    window.API.connect();
});
