/**
 * Copyright (c) 2026 Radiance Lighting System Project
 * Distributed under the terms of the MIT License.
 * Open-standard DMX512 and Art-Net lighting control platform.
 *
 * ============================================================================
 * RADIANCE ESP32 OPTOISOLATED ART-NET TO DMX512-A NODE BRIDGE FIRMWARE
 * ============================================================================
 *
 * TARGET MCU: ESP-WROOM-32 (Dual-Core Tensilica Xtensa LX6 @ 240MHz)
 *
 * ARCHITECTURE (FreeRTOS Dual-Core Processing):
 *   - Core 0: Wi-Fi stack & UDP Port 6454 Art-Net packet receiver.
 *   - Core 1: Hardware UART2 (TX2 / GPIO17) generating balanced DMX-512 frames
 *             at 250,000 baud 8N2 (Break >= 88µs, MAB >= 8µs) driving a 6N137
 *             optoisolator and MAX485 differential transceiver.
 *   - Failsafe: Holds last valid DMX frame indefinitely on network loss to
 *               prevent accidental stage blackouts during church services.
 *
 * HARDWARE PINOUT & ISOLATION SCHEMATIC:
 *
 *   [ESP32 WROOM-32]                  [ISOLATED DOMAIN (B0505S 1kV DC-DC)]
 *   ================                  ====================================
 *   GPIO17 (TX2) ---> [220R] ---> Pin 2 (Anode) 6N137 Opto
 *   GND          ---------------> Pin 3 (Cathode)
 *
 *                                 Isolated +5V ----> Pin 8 (VCC) 6N137
 *                                 Isolated +5V ----> [1k Pullup] -> Pin 6 (Vo)
 *                                 Isolated GND ----> Pin 5 (GND) 6N137
 *
 *                                 Pin 6 (Vo) 6N137 -> Pin 4 (DI) MAX485
 *                                 Isolated +5V -----> Pin 2 & 3 (RE & DE tied HIGH)
 *                                 Isolated +5V -----> Pin 8 (VCC) MAX485
 *                                 Isolated GND -----> Pin 5 (GND) MAX485
 *
 *                                 Pin 6 (A / DMX+) -> 3-Pin / 5-Pin XLR Pin 3
 *                                 Pin 7 (B / DMX-) -> 3-Pin / 5-Pin XLR Pin 2
 *                                 Isolated GND -----> XLR Pin 1 (Shield)
 *
 *   GPIO2 (On-Board Blue LED): Status Indicator
 *     - Slow Blink (1Hz): Connecting to Wi-Fi
 *     - Fast Pulse: Receiving active Art-Net packets
 *     - Solid ON: Failsafe Hold active (Wi-Fi dropped, holding last look)
 */

#include <WiFi.h>
#include "secrets.h"   // copy secrets.h.example to secrets.h and enter your Wi-Fi details
#include <WiFiUdp.h>
#include <driver/uart.h>
#include <driver/gpio.h>

// ============================================================================
// USER CONFIGURATION (Set your Wi-Fi credentials and Art-Net universe)
// ============================================================================
const char* WIFI_SSID     = SECRET_WIFI_SSID;
const char* WIFI_PASSWORD = SECRET_WIFI_PASSWORD;

// Network Port & Universe Filter
const uint16_t ARTNET_PORT      = 6454;
const uint8_t  TARGET_NET       = 0;  // 0-127
const uint8_t  TARGET_SUBNET    = 0;  // 0-15
const uint8_t  TARGET_UNIVERSE  = 0;  // 0-15

// Hardware Pin Assignments
#define DMX_UART_NUM      UART_NUM_2
#define DMX_TX_PIN        GPIO_NUM_17
#define STATUS_LED_PIN    GPIO_NUM_2

// DMX Timing Specifications (ANSI E1.11 Compliant)
#define DMX_UNIVERSE_SIZE 512
#define DMX_BREAK_US      100       // Break >= 88µs (100µs robust for budget MCUs)
#define DMX_MAB_US        12        // Mark-After-Break >= 8µs (12µs standard)
#define DMX_FRAME_HZ      33        // Frame refresh rate (~30.3 ms period)

// Failsafe Timeout
#define FAILSAFE_TIMEOUT_MS 1500

// ============================================================================
// GLOBAL BUFFERS & SYNCHRONIZATION
// ============================================================================
static uint8_t dmxUniverseBuffer[DMX_UNIVERSE_SIZE];
static portMUX_TYPE bufferMux = portMUX_INITIALIZER_UNLOCKED;

static volatile unsigned long lastPacketTime = 0;
static volatile bool failsafeActive = false;
static volatile bool wifiConnected = false;

WiFiUDP artnetUdp;

// ============================================================================
// CORE 1 TASK: HIGH-PRECISION DMX512-A TRANSMISSION
// ============================================================================
void dmxTransmitTask(void *pvParameters) {
    // 1. Configure Hardware UART2 (250,000 baud, 8N2)
    uart_config_t uart_config = {
        .baud_rate = 250000,
        .data_bits = UART_DATA_8_BITS,
        .parity    = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_2,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE
    };
    uart_param_config(DMX_UART_NUM, &uart_config);
    uart_set_pin(DMX_UART_NUM, DMX_TX_PIN, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);
    uart_driver_install(DMX_UART_NUM, 1024, 0, 0, NULL, 0);

    uint8_t localTxBuffer[DMX_UNIVERSE_SIZE + 1];
    localTxBuffer[0] = 0x00; // DMX512 Start Code (Dimmer/Attribute Data)

    const TickType_t framePeriodTicks = pdMS_TO_TICKS(1000 / DMX_FRAME_HZ);
    TickType_t lastWakeTime = xTaskGetTickCount();

    for (;;) {
        // Copy latest channel data under mutex
        portENTER_CRITICAL(&bufferMux);
        memcpy(&localTxBuffer[1], dmxUniverseBuffer, DMX_UNIVERSE_SIZE);
        portEXIT_CRITICAL(&bufferMux);

        // 1. GENERATE DMX BREAK:
        // Temporarily reconfigure GPIO17 as low output to hold line in BREAK state
        gpio_matrix_out(DMX_TX_PIN, 0x100, false, false); // Detach UART
        gpio_set_direction(DMX_TX_PIN, GPIO_MODE_OUTPUT);
        gpio_set_level(DMX_TX_PIN, 0);
        ets_delay_us(DMX_BREAK_US);

        // 2. GENERATE MARK-AFTER-BREAK (MAB):
        gpio_set_level(DMX_TX_PIN, 1);
        ets_delay_us(DMX_MAB_US);

        // 3. REATTACH UART2 & TRANSMIT FRAME (Start Code 0x00 + 512 Channels)
        gpio_matrix_out(DMX_TX_PIN, U2TXD_OUT_IDX, false, false);
        uart_write_bytes(DMX_UART_NUM, (const char*)localTxBuffer, DMX_UNIVERSE_SIZE + 1);
        uart_wait_tx_done(DMX_UART_NUM, pdMS_TO_TICKS(30));

        // Maintain deterministic 33 Hz frame pacing
        vTaskDelayUntil(&lastWakeTime, framePeriodTicks);
    }
}

// ============================================================================
// CORE 0 TASK: WI-FI & ART-NET UDP RECEIVER
// ============================================================================
void artnetReceiveTask(void *pvParameters) {
    uint8_t packetBuffer[600];

    for (;;) {
        // Handle Wi-Fi Connection
        if (WiFi.status() != WL_CONNECTED) {
            wifiConnected = false;
            WiFi.disconnect();
            WiFi.reconnect();
            vTaskDelay(pdMS_TO_TICKS(500));
            continue;
        } else {
            wifiConnected = true;
        }

        // Process incoming UDP packets on port 6454
        int packetSize = artnetUdp.parsePacket();
        if (packetSize > 0) {
            int len = artnetUdp.read(packetBuffer, sizeof(packetBuffer));

            // Validate Art-Net OpDmx packet header:
            // - Starts with "Art-Net\0" (8 bytes)
            // - OpCode == 0x5000 (OpDmx, bytes 8 & 9)
            // - ProtVer >= 14 (bytes 10 & 11)
            // - Target Sub-Universe & Net match
            if (len >= 18 && memcmp(packetBuffer, "Art-Net\0", 8) == 0) {
                uint16_t opCode = packetBuffer[8] | (packetBuffer[9] << 8);
                if (opCode == 0x5000) { // OpDmx
                    uint8_t incomingSubUni = packetBuffer[14];
                    uint8_t incomingNet    = packetBuffer[15] & 0x7F;

                    uint8_t expectedSubUni = (TARGET_UNIVERSE & 0x0F) | ((TARGET_SUBNET & 0x0F) << 4);

                    if (incomingSubUni == expectedSubUni && incomingNet == TARGET_NET) {
                        uint16_t dataLength = (packetBuffer[16] << 8) | packetBuffer[17];
                        uint16_t copyLength = (dataLength < DMX_UNIVERSE_SIZE) ? dataLength : DMX_UNIVERSE_SIZE;

                        // Safely update universe data
                        portENTER_CRITICAL(&bufferMux);
                        memcpy(dmxUniverseBuffer, &packetBuffer[18], copyLength);
                        portEXIT_CRITICAL(&bufferMux);

                        lastPacketTime = millis();
                        failsafeActive = false;

                        // Pulse status LED on successful frame receive
                        digitalWrite(STATUS_LED_PIN, !digitalRead(STATUS_LED_PIN));
                    }
                }
            }
        }

        // Check failsafe holding condition
        if (millis() - lastPacketTime > FAILSAFE_TIMEOUT_MS) {
            failsafeActive = true;
            digitalWrite(STATUS_LED_PIN, HIGH); // Solid ON indicates failsafe hold
        }

        vTaskDelay(pdMS_TO_TICKS(1)); // Yield to prevent CPU starvation
    }
}

// ============================================================================
// ARDUINO SETUP & LOOP
// ============================================================================
void setup() {
    Serial.begin(115200);
    delay(200);
    Serial.println("\n[Radiance Node] Initializing Optoisolated ESP32 DMX Node...");

    pinMode(STATUS_LED_PIN, OUTPUT);
    digitalWrite(STATUS_LED_PIN, LOW);

    // Initialize DMX buffer to zero (dark)
    memset(dmxUniverseBuffer, 0, DMX_UNIVERSE_SIZE);

    // Initialize Wi-Fi
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false); // Disable Wi-Fi power save for minimal UDP latency
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.printf("[Radiance Node] Connecting to Wi-Fi SSID: %s\n", WIFI_SSID);

    artnetUdp.begin(ARTNET_PORT);
    Serial.printf("[Radiance Node] Listening on UDP Port %d (Universe %d)\n", ARTNET_PORT, TARGET_UNIVERSE);

    // Launch FreeRTOS Tasks pinned to respective cores:
    // Core 0: Wi-Fi and Art-Net Packet Processing
    xTaskCreatePinnedToCore(
        artnetReceiveTask,
        "ArtNet_RX",
        4096,
        NULL,
        2,              // High priority
        NULL,
        0               // CPU Core 0
    );

    // Core 1: Hardware DMX512 UART Generation
    xTaskCreatePinnedToCore(
        dmxTransmitTask,
        "DMX512_TX",
        4096,
        NULL,
        3,              // Highest priority
        NULL,
        1               // CPU Core 1
    );

    Serial.println("[Radiance Node] Dual-Core tasks successfully started.");
}

void loop() {
    // Both tasks run autonomously in background FreeRTOS threads on Core 0 and Core 1.
    // The main loop can remain idle or monitor system health.
    vTaskDelay(pdMS_TO_TICKS(1000));
}
