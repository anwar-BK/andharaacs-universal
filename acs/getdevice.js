import express from 'express';
import {cachedWan} from './zak-v54-wan.mjs';
import {cachedMetrics} from './zak-v542-monitor.mjs';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Database setup
const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

// GET /api/getdevice - Fetch devices from GenieACS
router.get('/', async (req, res) => {
  try {
    // Get GenieACS URL dan Virtual Parameters dari database
    db.all('SELECT key, value FROM settings WHERE key IN (?, ?, ?, ?, ?, ?)', 
      ['genieAcsUrl', 'vpPppoeUsername', 'vpWanBridge', 'vpRxPower', 'vpTemperature', 'vpActiveDevices'], 
      async (err, settings) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ 
          error: 'Database error',
          detail: err.message
        });
      }

      // Convert settings array to object
      const config = {};
      settings.forEach(row => {
        config[row.key] = row.value;
      });

      // Check if GenieACS URL is configured
      if (!config.genieAcsUrl) {
        return res.status(500).json({ 
          error: 'GenieACS URL not configured',
          detail: 'Please configure GenieACS URL in settings first'
        });
      }

      const baseUrl = config.genieAcsUrl;

      // Get virtual parameter names from database or use defaults
      const vpPppoeUsername = config.vpPppoeUsername || 'VirtualParameters.pppoeUsername';
      const vpWanBridge = config.vpWanBridge || 'VirtualParameters.WANBRIDGE';
      const vpRxPower = config.vpRxPower || 'VirtualParameters.RXPower';
      const vpTemperature = config.vpTemperature || 'VirtualParameters.gettemp';
      const vpActiveDevices = config.vpActiveDevices || 'VirtualParameters.activedevices';

      // Projection fields
      const projection = [
        '_id',
        '_deviceId._ProductClass',
        '_deviceId._SerialNumber',
        '_tags',
        vpPppoeUsername,
        "VirtualParameters.ZakWanSummary",
        "InternetGatewayDevice.WANDevice",
        vpWanBridge,
        vpRxPower,
        vpTemperature,
        vpActiveDevices,
        "InternetGatewayDevice.LANDevice.1.WLANConfiguration",
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.SSID',
          '_lastInform'
      ];

      const apiUrl = `${baseUrl}?projection=${encodeURIComponent(projection.join(','))}`;
      
      try {
        const response = await fetch(apiUrl, {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: {
            'Accept': 'application/json',
            'Accept-Encoding': 'gzip'
          }
        });

        if (!response.ok) {
          return res.status(response.status).json({
            error: 'Failed to fetch from GenieACS',
            detail: `Status: ${response.status} ${response.statusText}`
          });
        }

        const data = await response.json();

        if (!Array.isArray(data)) {
          return res.status(500).json({
            error: 'Invalid API response',
            detail: 'Expected array from GenieACS API'
          });
        }

        const getNestedValue = (obj, path) => {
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
        };

        // Process and format data
        const output = data.map(item => {
          const cached = cachedWan(item, getNestedValue(item, vpPppoeUsername), getNestedValue(item, vpWanBridge));
          const pppsecret = cached.ppp;
          const wan = cached.wan;
          const wanDisplay = wan.map(x => x.type + (x.ip ? ': ' + x.ip : '')).join(' | ');
          const wanLabel = [wanDisplay, pppsecret ? 'PPPoE user: ' + pppsecret : ''].filter(Boolean).join(' | ') || 'N/A';
          const wanbridge = cached.bridge;
          const metrics=cachedMetrics(item,{rxPath:vpRxPower,rx:getNestedValue(item,vpRxPower),temperature:getNestedValue(item,vpTemperature),clients:getNestedValue(item,vpActiveDevices)});
          const rxpower=metrics.rx, gettemp=metrics.temperature, activedevices=metrics.clients;

          const deviceId = item._id || null;
          const serialNumber = item._deviceId?._SerialNumber || null;
          const typeont = item._deviceId?._ProductClass || null;
          
          // Get tags from the device (tags are stored as an array in GenieACS)
          const tags = Array.isArray(item._tags) ? item._tags : [];

          const wlan = item.InternetGatewayDevice?.LANDevice?.['1']?.WLANConfiguration || {};
          const ssid1 = wlan['1']?.SSID?._value || null;
          const ssid2 = wlan['2']?.SSID?._value || null;
          const ssid3 = wlan['3']?.SSID?._value || null;
          const ssid4 = wlan['4']?.SSID?._value || null;
          const ssid5 = wlan['5']?.SSID?._value || null;
          const ssid6 = wlan['6']?.SSID?._value || null;
          const ssid7 = wlan['7']?.SSID?._value || null;
          const ssid8 = wlan['8']?.SSID?._value || null;

          // Return timestamp sebagai ISO string (UTC global)
          // Frontend akan handle timezone conversion dan online/offline logic
          const _lastInformUTC = item._lastInform || null;

          return {
            _id: deviceId,
            SerialNumber: serialNumber,
            productclass: typeont,
            tags: tags,
            pppoe: pppsecret,
            wanConnections: wan,
            wanDataSource: cached.source,
            wanDisplay: wanLabel,
            wanbridge: wanbridge,
            rxpower: rxpower,
            temperature: gettemp,
            txpower: metrics.tx, opticalEstimated: metrics.estimated, opticalRaw: metrics.raw,
            activedevices: activedevices,
            ssid1: ssid1,
            ssid2: ssid2,
            ssid3: ssid3,
            ssid4: ssid4,
            ssid5: ssid5,
            ssid6: ssid6,
            ssid7: ssid7,
            ssid8: ssid8,
            _lastInform: _lastInformUTC
          };
        });

        res.json(output.reverse());

      } catch (fetchError) {
        console.error('Error fetching devices:', fetchError);
        res.status(500).json({
          error: 'Failed to fetch from GenieACS',
          detail: fetchError.message
        });
      }
    });

  } catch (error) {
    console.error('Error in getdevice endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      detail: error.message
    });
  }
});

export default router;