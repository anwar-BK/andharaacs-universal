// Bot handler for device detail feature
import { getDetailDevice } from '../getdetaildevice.js';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, '../database.sqlite');

class BotGetDetailDevice {
    constructor(bot) {
        this.bot = bot;
    }

    // Get ODP information and coordinates for a device
    async getDeviceODPInfo(deviceId, serialNumber, pppoeUsername) {
        return new Promise((resolve, reject) => {
            const db = new sqlite3.Database(dbPath);
            
            // Get mapping nodes and edges
            db.all('SELECT * FROM mapping_nodes', [], (err, nodes) => {
                if (err) {
                    db.close();
                    reject(err);
                    return;
                }

                db.all('SELECT * FROM mapping_edges', [], (err, edges) => {
                    db.close();
                    if (err) {
                        reject(err);
                        return;
                    }

                    // Find ODP and ONT info for this device
                    let mappingResult = null;

                    edges.forEach(edge => {
                        const sourceNode = nodes.find(n => n.node_id === edge.source);
                        const targetNode = nodes.find(n => n.node_id === edge.target);

                        // If source is ODP and target is ONT, check if it matches our device
                        if (sourceNode?.type === 'odp' && targetNode?.type === 'ont') {
                            const ontIdentifier = targetNode.pppoe || targetNode.serialnumber;

                            // Try to match by PPPoE username or serial number
                            if ((pppoeUsername && ontIdentifier === pppoeUsername) ||
                                (serialNumber && ontIdentifier === serialNumber)) {
                                mappingResult = {
                                    odp: {
                                        name: sourceNode.name,
                                        latitude: sourceNode.latitude,
                                        longitude: sourceNode.longitude,
                                        capacity: sourceNode.capacity,
                                        splitter: sourceNode.splitter,
                                        notes: sourceNode.notes
                                    },
                                    ont: {
                                        latitude: targetNode.latitude,
                                        longitude: targetNode.longitude,
                                        identifier: ontIdentifier
                                    }
                                };
                            }
                        }
                    });

                    resolve(mappingResult);
                });
            });
        });
    }

    // Handle device detail request
    async handleDeviceDetail(query) {
        const chatId = query.message.chat.id;
        const callbackData = query.data;

        // Parse device ID from callback data (format: detail_deviceId)
        const parts = callbackData.split('_');
        if (parts.length < 2) {
            await this.bot.answerCallbackQuery(query.id, '❌ Invalid callback data');
            return;
        }

        // Extract device ID (everything after 'detail_')
        const deviceId = parts.slice(1).join('_');

        if (!deviceId || deviceId === 'N/A') {
            await this.bot.sendMessage(chatId, `❌ *Invalid Device ID*\n\nDevice ID not found in callback data.`, { parse_mode: 'Markdown' });
            await this.bot.answerCallbackQuery(query.id);
            return;
        }

        try {
            await this.bot.sendMessage(chatId, '⏳ Fetching device details...');


            // Get device details using device ID
            const deviceDetails = await getDetailDevice(deviceId);
            
            // Get mapping information (ODP + ONT coordinates) if available
            let mappingInfo = null;
            try {
                const serialNumber = deviceDetails?.deviceInfo?.serialNumber;
                const pppoeUsername = deviceDetails?.virtualParameters?.pppoeUsername?.value;
                mappingInfo = await this.getDeviceODPInfo(deviceId, serialNumber, pppoeUsername);
            } catch (odpError) {
                console.warn('Failed to get mapping info:', odpError.message);
            }

            if (!deviceDetails) {
                await this.bot.sendMessage(chatId, `❌ *Device not found*\n\nCould not find device with ID: ${deviceId}`, { parse_mode: 'Markdown' });
                await this.bot.answerCallbackQuery(query.id);
                return;
            }

            // Format and send device details
            const message = this.formatDeviceDetails(deviceDetails, deviceId, mappingInfo);
            const options = {
                parse_mode: 'Markdown',
                reply_markup: this.createDeviceDetailKeyboard(deviceId)
            };

            await this.bot.sendMessage(chatId, message, options);
            await this.bot.answerCallbackQuery(query.id);

        } catch (error) {
            console.error('Error handling device detail:', error);
            await this.bot.sendMessage(chatId, '❌ *Error fetching device details*\n\nPlease try again later.', { parse_mode: 'Markdown' });
            await this.bot.answerCallbackQuery(query.id);
        }
    }

    // Format device details for Telegram
    formatDeviceDetails(device, deviceId, odpInfo = null) {
        const status = this.isDeviceOnline(device.connectionInfo?._lastInform) ? '🟢 Online' : '🔴 Offline';
        const rxPower = device.virtualParameters?.rxpower?.value;
        const rxDisplay = rxPower ? `${Math.trunc(parseFloat(rxPower))} dBm` : 'N/A';
        const pppoe = device.virtualParameters?.pppoeUsername?.value || 'N/A';
        const temp = device.virtualParameters?.temperature?.value || 'N/A';
        const activeDevices = device.virtualParameters?.activedevices?.value || '0';

        // Format last inform time
        let lastInformDisplay = 'N/A';
        if (device.connectionInfo?._lastInform) {
            const lastInformDate = new Date(device.connectionInfo._lastInform);
            const now = new Date();
            const diffMs = now.getTime() - lastInformDate.getTime();
            const diffMinutes = Math.floor(diffMs / 60000);
            const diffHours = Math.floor(diffMinutes / 60);
            const diffDays = Math.floor(diffHours / 24);

            if (diffMinutes < 1) {
                lastInformDisplay = 'Just now';
            } else if (diffMinutes < 60) {
                lastInformDisplay = `${diffMinutes}m ago`;
            } else if (diffHours < 24) {
                lastInformDisplay = `${diffHours}h ago`;
            } else {
                lastInformDisplay = `${diffDays}d ago`;
            }
        }

        let message = `📱 *Device Detail*\n`;
        message += `─────────────────────\n\n`;
        message += `*Serial:* \`${device.deviceInfo?.serialNumber || 'N/A'}\`\n`;
        message += `*Product Class:* \`${device.deviceInfo?.productclass || 'N/A'}\`\n`;
        message += `*Vendor:* \`${device.vendor || 'N/A'}\`\n`;
        message += `*Status:* ${status}\n`;
        
        // Add ODP/ONT mapping links only if available
        if (odpInfo && odpInfo.odp && odpInfo.odp.name) {
            message += `*ODP:* \`${odpInfo.odp.name}\`\n`;
        }

        // (Map links for ODP and ONT will be shown below WAN Connections if coordinates available)
        
        message += `*RX Power:* ${rxDisplay}\n`;
        message += `*Temperature:* ${temp}\n`;
        message += `*PPPoE:* \`${pppoe}\`\n`;
        message += `*Connected Devices:* ${activeDevices}\n`;
        message += `*Last Inform:* ${lastInformDisplay}\n\n`;

        // WiFi Summary
        message += `*📶 SSIDs:*\n`;
        const wifiArray = this.wifiInfoToArray(device.wifiInfo);
        if (wifiArray.length > 0) {
            wifiArray.slice(0, 4).forEach(wifi => {
                // Check if WiFi is enabled (handle different value types: 1, true, TRUE)
                const enabledValue = wifi.enabled?.value;
                const wifiStatus = (enabledValue === 1 || enabledValue === true || enabledValue === 'TRUE' || enabledValue === 'true') ? '✅' : '❌';
                const ssid = wifi.ssid?.value || 'N/A';
                message += `${wifiStatus} \`${ssid}\`\n`;
            });
        } else {
            message += `No WiFi configured\n`;
        }

        message += `\n*🌐 WAN Connections:*\n`;
        message += `PPP: ${device.wanConnections?.totalPPPConnections || 0} | `;
        message += `IP: ${device.wanConnections?.totalIPConnections || 0}\n`;
        
        

        // Tags
        if (device.tags && device.tags.length > 0) {
            message += `\n*🏷️ Tags:* ${device.tags.join(', ')}\n`;
        }

        // Add clickable map links for ODP and ONT after Tags (so links appear below Tags when tags exist)
        if (odpInfo && odpInfo.odp && odpInfo.odp.latitude && odpInfo.odp.longitude) {
            const lat = odpInfo.odp.latitude.toFixed ? odpInfo.odp.latitude.toFixed(6) : odpInfo.odp.latitude;
            const lng = odpInfo.odp.longitude.toFixed ? odpInfo.odp.longitude.toFixed(6) : odpInfo.odp.longitude;
            message += `\n📍 [View Map ODP](https://maps.google.com/maps?q=${lat},${lng})\n`;
        }

        if (odpInfo && odpInfo.ont && odpInfo.ont.latitude && odpInfo.ont.longitude) {
            const olat = odpInfo.ont.latitude.toFixed ? odpInfo.ont.latitude.toFixed(6) : odpInfo.ont.latitude;
            const olng = odpInfo.ont.longitude.toFixed ? odpInfo.ont.longitude.toFixed(6) : odpInfo.ont.longitude;
            message += `📍 [View Map ONT](https://maps.google.com/maps?q=${olat},${olng})\n`;
        }

        return message;
    }

    // Check if device is online based on lastInform
    isDeviceOnline(lastInform) {
        if (!lastInform) return false;
        const lastInformDate = new Date(lastInform);
        const now = new Date();
        const diffMinutes = (now.getTime() - lastInformDate.getTime()) / 60000;
        return diffMinutes < 10;
    }

    // Convert wifiInfo object to array
    wifiInfoToArray(wifiInfo) {
        if (!wifiInfo || typeof wifiInfo !== 'object') return [];

        return Object.entries(wifiInfo).map(([key, wifi]) => ({
            index: key.replace('wlan', ''),
            ...wifi
        }));
    }

    // Create device detail keyboard
    createDeviceDetailKeyboard(deviceId) {
        const shortId = deviceId.substring(0, 40);

        return {
            inline_keyboard: [
                [
                    { text: '🔄 SUMMON', callback_data: `summon_${shortId}` }
                ],
                [
                    { text: '📶 SSID', callback_data: `ssid_menu_${shortId}` },
                    { text: '🌐 WAN', callback_data: `wan_menu_${shortId}` }
                ],
                [
                    { text: '🏷️ TAGS', callback_data: `tags_menu_${shortId}` }
                ],
                [
                    { text: '🔄 REBOOT', callback_data: `reboot_confirm_${shortId}` }
                ],
                [
                    { text: '⬅️ Back to ONT Menu', callback_data: 'back_to_ont_menu' }
                ]
            ]
        };
    }
}

export default BotGetDetailDevice;