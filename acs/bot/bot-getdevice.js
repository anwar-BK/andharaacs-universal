// Bot handler for fetching device data from GenieACS
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Database connection
const dbPath = path.join(__dirname, '../database.sqlite');
const db = new sqlite3.Database(dbPath);

class BotGetDevice {
    constructor() {
        // No bot instance needed, this is just for data fetching
    }

    // Parse refresh intervals from settings value
    parseRefreshIntervals(value) {
        if (!value) return { deviceOnlineThreshold: 600000 };

        try {
            const parsed = JSON.parse(value);
            return {
                deviceOnlineThreshold: parsed.deviceOnlineThreshold ?? 600000,
            };
        } catch {
            return { deviceOnlineThreshold: 600000 };
        }
    }

    // Get settings from database
    getSettings() {
        return new Promise((resolve, reject) => {
            db.all(
                'SELECT key, value FROM settings WHERE key IN (?, ?, ?, ?, ?, ?, ?)',
                ['genieAcsUrl', 'vpPppoeUsername', 'vpWanBridge', 'vpRxPower', 'vpTemperature', 'vpActiveDevices', 'autoRefreshIntervals'],
                (err, rows) => {
                    if (err) {
                        reject(err);
                    } else {
                        const config = {};
                        rows.forEach(row => {
                            config[row.key] = row.value;
                        });
                        resolve(config);
                    }
                }
            );
        });
    }

    // Helper function to get nested value
    getNestedValue(obj, path) {
        const parts = path.split('.');
        let current = obj;

        for (const part of parts) {
            if (current && typeof current === 'object') {
                current = current[part];
            } else {
                return null;
            }
        }

        return current?._value || null;
    }

    // Get ODP mapping from database
    getOdpMapping() {
        return new Promise((resolve, reject) => {
            // Get mapping nodes and edges
            db.all('SELECT * FROM mapping_nodes', [], (err, nodes) => {
                if (err) {
                    reject(err);
                    return;
                }

                db.all('SELECT * FROM mapping_edges', [], (err, edges) => {
                    if (err) {
                        reject(err);
                        return;
                    }

                    // Create mapping from device identifier to ODP + ONT info
                    // Value structure: { odp: {name, latitude, longitude, ...}, ont: {latitude, longitude} }
                    const ontToOdpMap = new Map();

                    edges.forEach(edge => {
                        const sourceNode = nodes.find(n => n.node_id === edge.source);
                        const targetNode = nodes.find(n => n.node_id === edge.target);

                        // If source is ODP and target is ONT, map the device identifier to ODP+ONT info
                        if (sourceNode?.type === 'odp' && targetNode?.type === 'ont') {
                            const ontIdentifier = targetNode.pppoe || targetNode.serialnumber;
                            if (ontIdentifier) {
                                ontToOdpMap.set(ontIdentifier, {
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
                                        longitude: targetNode.longitude
                                    }
                                });
                            }
                        }
                    });

                    resolve(ontToOdpMap);
                });
            });
        });
    }

    // Fetch all devices from GenieACS
    async fetchDevices() {
        try {
            const config = await this.getSettings();

            if (!config.genieAcsUrl) {
                throw new Error('GenieACS URL not configured');
            }

            // Get ODP mapping from database
            const ontToOdpMap = await this.getOdpMapping();

            const baseUrl = config.genieAcsUrl;
            const vpPppoeUsername = config.vpPppoeUsername || 'VirtualParameters.pppoeUsername';
            const vpWanBridge = config.vpWanBridge || 'VirtualParameters.WANBRIDGE';
            const vpRxPower = config.vpRxPower || 'VirtualParameters.RXPower';
            const vpTemperature = config.vpTemperature || 'VirtualParameters.gettemp';
            const vpActiveDevices = config.vpActiveDevices || 'VirtualParameters.activedevices';

            // Parse refresh intervals to get device online threshold
            const intervals = this.parseRefreshIntervals(config.autoRefreshIntervals);
            const deviceOnlineThreshold = intervals.deviceOnlineThreshold;

            const projection = [
                '_id',
                '_deviceId._ProductClass',
                '_deviceId._SerialNumber',
                '_tags',
                vpPppoeUsername,
                vpWanBridge,
                vpRxPower,
                vpTemperature,
                vpActiveDevices,
                'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
                '_lastInform'
            ];

            const apiUrl = `${baseUrl}?projection=${encodeURIComponent(projection.join(','))}`;

            const response = await fetch(apiUrl, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                    'Accept-Encoding': 'gzip'
                }
            });

            if (!response.ok) {
                throw new Error(`GenieACS API error: ${response.status} ${response.statusText}`);
            }

            const data = await response.json();

            if (!Array.isArray(data)) {
                throw new Error('Invalid API response');
            }

            // Process and format data
            const devices = data.map(item => {
                const pppsecret = this.getNestedValue(item, vpPppoeUsername);
                const wanbridge = this.getNestedValue(item, vpWanBridge);
                const rxpower = this.getNestedValue(item, vpRxPower);
                const gettemp = this.getNestedValue(item, vpTemperature);
                const activedevices = this.getNestedValue(item, vpActiveDevices);

                const deviceId = item._id || null;
                const serialNumber = item._deviceId?._SerialNumber || null;
                const typeont = item._deviceId?._ProductClass || null;
                const tags = Array.isArray(item._tags) ? item._tags : [];
                const _lastInformUTC = item._lastInform || null;

                // Get ODP from mapping database (try PPPoE first, then SerialNumber)
                const deviceOdpInfo = ontToOdpMap.get(pppsecret || '') || ontToOdpMap.get(serialNumber || '') || null;
                const deviceOdp = deviceOdpInfo ? (deviceOdpInfo.odp ? deviceOdpInfo.odp.name : null) : null;

                // Get SSID
                const wlan = item.InternetGatewayDevice?.LANDevice?.['1']?.WLANConfiguration || {};
                const ssid = wlan['1']?.SSID?._value || null;

                // Calculate online/offline status using threshold from database
                const now = Date.now();
                const lastInformTime = _lastInformUTC ? new Date(_lastInformUTC).getTime() : 0;
                const isOnline = (now - lastInformTime) < deviceOnlineThreshold;

                // Format last inform time
                let lastInformText = 'Never';
                if (_lastInformUTC) {
                    const diffMs = now - lastInformTime;
                    const diffMins = Math.floor(diffMs / 60000);

                    if (diffMins < 1) {
                        lastInformText = 'Just Now';
                    } else if (diffMins < 60) {
                        lastInformText = `${diffMins}m ago`;
                    } else if (diffMins < 1440) {
                        lastInformText = `${Math.floor(diffMins / 60)}h ago`;
                    } else {
                        lastInformText = `${Math.floor(diffMins / 1440)}d ago`;
                    }
                }

                return {
                    _id: deviceId,
                    SerialNumber: serialNumber,
                    productclass: typeont,
                    tags: tags,
                    odp: deviceOdp,
                    odpCoordinates: deviceOdpInfo && deviceOdpInfo.odp && deviceOdpInfo.odp.latitude ? {
                        latitude: deviceOdpInfo.odp.latitude,
                        longitude: deviceOdpInfo.odp.longitude
                    } : null,
                    ontCoordinates: deviceOdpInfo && deviceOdpInfo.ont && deviceOdpInfo.ont.latitude ? {
                        latitude: deviceOdpInfo.ont.latitude,
                        longitude: deviceOdpInfo.ont.longitude
                    } : null,
                    pppoe: pppsecret,
                    wanbridge: wanbridge,
                    rxpower: rxpower,
                    temperature: gettemp,
                    activedevices: activedevices,
                    ssid: ssid,
                    _lastInform: _lastInformUTC,
                    lastInformText: lastInformText,
                    isOnline: isOnline
                };
            });

            return devices.reverse();
        } catch (error) {
            console.error('Error fetching devices:', error);
            throw error;
        }
    }
}

export default BotGetDevice;
