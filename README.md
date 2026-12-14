 Radiance Lighting System

Version 1.0.0 - a web-based DMX lighting console for churches, theatres and small venues.
Control your lights from any browser on your network, and output over USB, Art-Net (Ethernet), or both.

## Features

- Browser-based console (FastAPI + WebSocket) - works on a laptop, tablet or phone on the same network
- DMX512 output through a USB-DMX dongle, Art-Net over Ethernet, or both at the same time
- Fixture patching with a built-in database of 2,900+ fixture modes from the [Open Fixture Library](https://github.com/OpenLightingProject/open-fixture-library)
- Scenes, pages and switches, groups, colour palettes, grand master and blackout
- Built-in effects engine plus your own custom effects
- 3D stage view, live DMX monitor and a fixture profile builder
- Save and load whole shows ("setups")
- ESP32 firmware for a low-cost Art-Net to DMX node (`firmware/radiance_node/`)

## Quick start (Windows)

1. Install [Python 3.10 or newer](https://www.python.org/downloads/) and tick **Add python.exe to PATH**.
2. Double-click **`run_radiance.bat`**. The first run installs the required packages.
3. Open **http://localhost:5000** in your browser.

Manual start on any system:

```
pip install -r requirements.txt
python app.py
```

## Windows packages

The Windows launcher can start the local server and open the console in your browser. The console
shows a short stage-lighting splash screen while its page loads. User show data is stored under
`%LOCALAPPDATA%\Radiance Lighting System\storage`.

To build the portable folder/ZIP and installer:

1. Install Python 3.10 or newer and Inno Setup 6.
2. From PowerShell in the project folder, run `.\packaging\build_windows.ps1`.
3. Find the portable folder and ZIP, plus `RadianceLightingSystemSetup.exe`, in `dist\`.

The launcher binds only to `127.0.0.1`. The packaged app still requires a compatible USB-DMX driver
or a venue-local Art-Net network for real hardware output.

## Run in GitHub Codespaces

1. In the repository, select **Code > Codespaces > Create codespace on main**.
2. Codespaces installs the requirements and forwards port 5000. In its terminal, run:
   ```
   python app.py
   ```
3. Open the forwarded port when prompted.

Codespaces uses the `virtual` DMX backend, so it is suitable for trying the interface but cannot
control USB-DMX hardware or Art-Net devices on your venue's local network. Keep the forwarded port
private because the app has no login.

## Output setup

The console starts in `both` mode: Art-Net is broadcast on your network and a USB-DMX dongle is
used if one is plugged in. To choose another mode, set the `DMX_BACKEND` environment variable to
`both`, `serial`, `artnet` or `virtual` (an offline simulation that sends nothing), or change it in the
app's interface settings. Any other value falls back to `artnet`.

Other options (all environment variables): `ARTNET_TARGET_IP`, `ARTNET_PORT`, `ARTNET_NET`,
`ARTNET_SUBNET`, `ARTNET_UNIVERSE`, `SERIAL_DEVICE_INDEX`, `ENGINE_FPS`. See `config.py`.

### Hardware notes

- Cheap "Open DMX" style USB dongles (FTDI chip, no microcontroller) rely on the PC for the DMX
  break timing. Some fixtures may flicker with them. For rock-solid output use Art-Net with the
  ESP32 node in `firmware/`, or a USB-DMX interface that has its own microcontroller.
- Only connect one DMX source to a DMX line at a time.
- Put a 120 ohm terminator on the last fixture of every DMX chain.

## Fixture database

`storage/fixtures.db` is built **only** from the Open Fixture Library (OFL). The OFL commit used is
recorded inside the database and in `data/ofl/SOURCE.txt`.

```
python tools/build_fixture_database.py --download      # fetch the latest OFL and rebuild
python tools/build_fixture_database.py --keep-custom   # rebuild but keep fixtures you saved yourself
```

Close the console before rebuilding. `data/ofl/` holds the raw download and is not committed to git.

## Your data

Your show data lives in `storage/` (`patch.json`, `presets.json`, `groups.json`, `custom_fx.json`,
`setups/`, `interface_config.json`) and is created as you work. It is git-ignored. Back it up by
copying the `storage/` folder or by using **Save Setup** in the app.

## Project layout

```
app.py              web server and API
config.py           settings and version
backend/            engine, DMX output, patch, groups, fixture database access
templates/          the web page
static/             JavaScript, CSS, images
storage/            fixture database, profiles, palettes and your show data
tools/              fixture database builder
firmware/           ESP32 Art-Net to DMX node
```

## Security

The server listens on all network interfaces (port 5000) and has no login. Use it on a trusted,
private network only, and never expose it to the internet.

## Known limitations

- Windows is the tested platform.
- No authentication.
- The 3D stage view orders and places back-stage fixtures using a few fixed DMX start addresses
  (81, 85, 97, 113, 129, 145) from the original installation. Fixtures at other addresses are
  spaced evenly by address, so they still appear, but not in a custom order.
- A fixture counts as "front" in the 3D view if its name contains "front", or if it has no
  pan/tilt and starts below address 80.

## Firmware

Open `firmware/radiance_node/radiance_node.ino` in the Arduino IDE with the ESP32 board package.
Copy `secrets.h.example` to `secrets.h` and enter your Wi-Fi details. `secrets.h` is git-ignored.

## Licence and credits

This project is proprietary; see `LICENSE`. Fixture definitions come from the Open Fixture Library
(MIT), and the 3D view uses three.js (MIT). Full notices are in `NOTICE.md`.
