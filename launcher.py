from __future__ import annotations

import logging
import queue
import threading
import time
import tkinter as tk
import webbrowser
from tkinter import messagebox
from typing import Optional

import uvicorn

import config

HOST = "127.0.0.1"
PORT = 5000
CONSOLE_URL = f"http://{HOST}:{PORT}"
STARTUP_TIMEOUT = 60


class RadianceLauncher:
    def __init__(self) -> None:
        log_dir = config.STORAGE_DIR / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        logging.basicConfig(
            filename=log_dir / "launcher.log",
            level=logging.INFO,
            format="%(asctime)s | %(levelname)s | %(message)s",
        )
        self.logger = logging.getLogger("launcher")
        self.root = tk.Tk()
        self.root.title("Radiance Lighting System")
        self.root.geometry("420x230")
        self.root.resizable(False, False)
        self.root.configure(bg="#0d1117")
        self.root.protocol("WM_DELETE_WINDOW", self.stop)

        self.status = tk.StringVar(value="Starting your lighting console...")
        tk.Label(
            self.root,
            text="RADIANCE",
            bg="#0d1117",
            fg="#d9c8ff",
            font=("Segoe UI", 20, "bold"),
        ).pack(pady=(28, 4))
        tk.Label(
            self.root,
            text="Lighting System",
            bg="#0d1117",
            fg="#f0f6fc",
            font=("Segoe UI", 12),
        ).pack()
        tk.Label(
            self.root,
            textvariable=self.status,
            bg="#0d1117",
            fg="#9da7bd",
            font=("Segoe UI", 10),
            wraplength=360,
        ).pack(pady=(16, 12))

        actions = tk.Frame(self.root, bg="#0d1117")
        actions.pack()
        self.open_button = tk.Button(
            actions,
            text="Open Console",
            command=self.open_console,
            state=tk.DISABLED,
            bg="#6f52b5",
            fg="#ffffff",
            activebackground="#886bd0",
            activeforeground="#ffffff",
            relief=tk.FLAT,
            padx=14,
            pady=6,
        )
        self.open_button.pack(side=tk.LEFT, padx=5)
        tk.Button(
            actions,
            text="Stop",
            command=self.stop,
            bg="#252a35",
            fg="#e6e9f2",
            activebackground="#343a48",
            activeforeground="#ffffff",
            relief=tk.FLAT,
            padx=14,
            pady=6,
        ).pack(side=tk.LEFT, padx=5)

        self.server: Optional[uvicorn.Server] = None
        self.server_thread: Optional[threading.Thread] = None
        self.startup_error: queue.Queue[Exception] = queue.Queue()
        self.started_at = time.monotonic()
        self.closing = False
        self.browser_opened = False

        self.server_thread = threading.Thread(target=self._serve, daemon=True)
        self.server_thread.start()
        self.root.after(150, self._poll_server)

    def _serve(self) -> None:
        try:
            from app import app

            server_config = uvicorn.Config(
                app,
                host=HOST,
                port=PORT,
                log_level="warning",
                log_config=None,
            )
            self.server = uvicorn.Server(server_config)
            if self.closing:
                self.server.should_exit = True
            self.server.run()
        except Exception as exc:
            self.logger.exception("The local server could not start.")
            self.startup_error.put(exc)

    def _poll_server(self) -> None:
        if self.closing:
            return

        try:
            error = self.startup_error.get_nowait()
        except queue.Empty:
            error = None

        if error is not None:
            self.status.set("The server could not start. See the launcher log.")
            messagebox.showerror(
                "Radiance Lighting System",
                f"The local server could not start:\n{error}\n\n"
                f"Log file: {config.STORAGE_DIR / 'logs' / 'launcher.log'}",
                parent=self.root,
            )
            self.root.destroy()
            return

        if self.server is not None and self.server.started:
            self.status.set(f"Console ready at {CONSOLE_URL}. Leave this window open.")
            self.open_button.configure(state=tk.NORMAL)
            if not self.browser_opened:
                self.browser_opened = True
                webbrowser.open_new_tab(CONSOLE_URL)
            self.root.after(500, self._poll_server)
            return

        if self.server_thread is not None and not self.server_thread.is_alive():
            self.status.set("The server stopped before it became ready.")
            messagebox.showerror(
                "Radiance Lighting System",
                "The local server stopped before it became ready. "
                f"See {config.STORAGE_DIR / 'logs' / 'launcher.log'} for details.",
                parent=self.root,
            )
            self.root.destroy()
            return

        if time.monotonic() - self.started_at > STARTUP_TIMEOUT:
            self.status.set("Startup timed out. See the launcher log.")
            self.logger.error("Server startup timed out after %s seconds.", STARTUP_TIMEOUT)
            messagebox.showerror(
                "Radiance Lighting System",
                f"The local server did not start within {STARTUP_TIMEOUT} seconds.\n"
                f"See {config.STORAGE_DIR / 'logs' / 'launcher.log'} for details.",
                parent=self.root,
            )
            self.stop()
            return

        self.root.after(150, self._poll_server)

    def open_console(self) -> None:
        if self.server is not None and self.server.started:
            webbrowser.open_new_tab(CONSOLE_URL)

    def stop(self) -> None:
        self.closing = True
        self.status.set("Stopping the lighting console...")
        self.open_button.configure(state=tk.DISABLED)
        if self.server is not None:
            self.server.should_exit = True
        self._wait_for_shutdown()

    def _wait_for_shutdown(self) -> None:
        if self.server_thread is not None and self.server_thread.is_alive():
            if self.server is not None:
                self.server.should_exit = True
            self.root.after(100, self._wait_for_shutdown)
            return
        self.root.destroy()

    def run(self) -> None:
        self.root.mainloop()


def main() -> None:
    RadianceLauncher().run()


if __name__ == "__main__":
    main()
