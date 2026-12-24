import express from 'express';
import {portalQuery,portalMatch} from './access-policy.mjs';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Database setup
const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

// POST /api/portal/validate-accesscode - Validate access code and return basic device info
router.post('/validate-accesscode', async (req, res) => {
  try {
    const { accesscode } = req.body;

    const authorization=portalQuery(accesscode);
    if (!authorization) {
      return res.status(400).json({ error: 'Access code is required' });
    }

    // Get GenieACS URL and virtual parameters from database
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

        // Query GenieACS for devices with the specific tag (basic info only)
        const queryUrl = `${baseUrl}?query=${encodeURIComponent(JSON.stringify(authorization))}&projection=${encodeURIComponent([
          '_id',
          '_deviceId._ProductClass',
          '_deviceId._SerialNumber',
          '_tags',
          '_lastInform'
        ].join(','))}`;

        try {
          const response = await fetch(queryUrl, {
            method: 'GET',
            redirect:'error',signal:AbortSignal.timeout(8000),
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

          const devices = await response.json();

          if (!Array.isArray(devices)) {
            return res.status(500).json({
              error: 'Invalid API response',
              detail: 'Expected array from GenieACS API'
            });
          }

          // Check if any device found with the tag
          if (!portalMatch(devices,authorization)) {
            return res.status(404).json({
              error: 'Invalid access code',
              message: 'No device found with this access code'
            });
          }

          // Return the first matching device (assuming one device per access code)
          const device = portalMatch(devices,authorization);

          // Return basic device info for validation
          const basicDevice = {
            id: device._id,
            deviceId: device._id,
            productClass: device._deviceId?._ProductClass || 'Unknown',
            serialNumber: device._deviceId?._SerialNumber || 'Unknown',
            tags: Array.isArray(device._tags) ? device._tags : [],
            lastInform: device._lastInform || null
          };

          res.json({
            success: true,
            device: basicDevice
          });

        } catch (fetchError) {
          console.error('Error fetching from GenieACS:', fetchError);
          res.status(500).json({
            error: 'Failed to fetch from GenieACS',
            detail: fetchError.message
          });
        }
      });

  } catch (error) {
    console.error('Error in validate-accesscode endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      detail: error.message
    });
  }
});

// POST /api/portal/get-device-data - Get device data for portal (called after access code validation)
router.post('/get-device-data', async (req, res) => {
  try {
    const { deviceId,accesscode } = req.body;
    const authorization=typeof deviceId==='string'?portalQuery(accesscode,deviceId):null;


    if (!authorization) {
      return res.status(400).json({ error: 'Device ID and access code are required' });
    }

    // Get settings from database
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

        // Query GenieACS for specific device by ID
        // ensure id is properly JSON-stringified to preserve characters like %
        const queryUrl = `${baseUrl}?query=${encodeURIComponent(JSON.stringify(authorization))}&projection=${encodeURIComponent([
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
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.Enable',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.Enable',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.Enable',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.Enable',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.Enable',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.Enable',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.Enable',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.PreSharedKey.1.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.Enable',
          'InternetGatewayDevice.LANDevice.1.Hosts.Host',
          '_lastInform'
        ].join(','))}`;

        try {
          const response = await fetch(queryUrl, {
            method: 'GET',
            redirect:'error',signal:AbortSignal.timeout(8000),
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

          const devices = await response.json();

          if (!portalMatch(devices,authorization)) {
            return res.status(404).json({
              error: 'Device not found',
              message: 'Device not found in GenieACS'
            });
          }

          // Helper function to extract nested values from GenieACS response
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

          // Return the device data
          const device = portalMatch(devices,authorization);

          // Process device data similar to getdevice.js
          const processedDevice = {
            id: device._id,
            deviceId: device._id,
            productClass: device._deviceId?._ProductClass || 'Unknown',
            serialNumber: device._deviceId?._SerialNumber || 'Unknown',
            tags: Array.isArray(device._tags) ? device._tags : [],
            pppoeUsername: getNestedValue(device, vpPppoeUsername),
            wanBridge: getNestedValue(device, vpWanBridge),
            rxPower: getNestedValue(device, vpRxPower) || getNestedValue(device, 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.LastConnectionError') || null, // Fallback
            temperature: getNestedValue(device, vpTemperature) || getNestedValue(device, 'InternetGatewayDevice.DeviceInfo.TemperatureStatus.TemperatureSensor.1.Value') || null, // Fallback
            activeDevices: getNestedValue(device, vpActiveDevices) || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.Hosts.HostNumberOfEntries') || null, // Fallback
            wifiClients: processWiFiClients(device),
            ssid1: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID'),
            password1: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.KeyPassphrase'),
            enable1: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.Enable'),
            ssid2: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.SSID'),
            password2: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.PreSharedKey.1.KeyPassphrase'),
            enable2: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.Enable'),
            ssid3: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.SSID'),
            password3: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.PreSharedKey.1.KeyPassphrase'),
            enable3: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.Enable'),
            ssid4: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.SSID'),
            password4: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.PreSharedKey.1.KeyPassphrase'),
            enable4: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.Enable'),
            ssid5: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.SSID'),
            password5: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.PreSharedKey.1.KeyPassphrase'),
            enable5: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.Enable'),
            ssid6: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.SSID'),
            password6: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.PreSharedKey.1.KeyPassphrase'),
            enable6: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.Enable'),
            ssid7: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.SSID'),
            password7: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.PreSharedKey.1.KeyPassphrase'),
            enable7: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.Enable'),
            ssid8: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.SSID'),
            password8: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.KeyPassphrase') || getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.PreSharedKey.1.KeyPassphrase'),
            enable8: getNestedValue(device, 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.Enable'),
            lastInform: device._lastInform || null
          };


          res.json({
            success: true,
            device: processedDevice
          });

        } catch (fetchError) {
          console.error('Error fetching from GenieACS:', fetchError);
          res.status(500).json({
            error: 'Failed to fetch from GenieACS',
            detail: fetchError.message
          });
        }
      });

  } catch (error) {
    console.error('Error in get-device-data endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      detail: error.message
    });
  }
});

// POST /api/portal/detect-vendor - Detect vendor for a device
router.post('/detect-vendor', async (req, res) => {
  try {
    const { deviceId,accesscode } = req.body;
    const authorization=typeof deviceId==='string'?portalQuery(accesscode,deviceId):null;

    if (!authorization) {
      return res.status(400).json({ error: 'Device ID and access code are required' });
    }

    // Get GenieACS URL from database
    db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({
          error: 'Database error',
          detail: err.message
        });
      }

      if (!row) {
        return res.status(500).json({
          error: 'GenieACS URL not configured',
          detail: 'Please configure GenieACS URL in settings first'
        });
      }

      const baseUrl = row.value;

      // Query GenieACS for basic device info needed for vendor detection
      const queryUrl = `${baseUrl}?query=${encodeURIComponent(JSON.stringify(authorization))}&projection=${encodeURIComponent([
        '_id','_tags','_deviceId._Manufacturer',
        '_deviceId._ProductClass'
      ].join(','))}`;

      try {
        const response = await fetch(queryUrl, {
          method: 'GET',
            redirect:'error',signal:AbortSignal.timeout(8000),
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

        const devices = await response.json();

        if (!portalMatch(devices,authorization)) {
          return res.status(404).json({
            error: 'Device not found',
            message: 'Device not found in GenieACS'
          });
        }

        const device = portalMatch(devices,authorization);
        const manufacturer = device._deviceId?._Manufacturer || '';
        const productClass = device._deviceId?._ProductClass || '';

        // Import vendor detection function
        const { detectVendor } = await import('./vendor-config.js');

        // Detect vendor
        const vendorInfo = await detectVendor(manufacturer, productClass, device);

        res.json({
          success: true,
          deviceId,
          manufacturer,
          productClass,
          vendor: vendorInfo ? {
            id: vendorInfo.id,
            name: vendorInfo.name,
            parameterPrefix: vendorInfo.parameter_prefix
          } : null
        });

      } catch (fetchError) {
        console.error('GenieACS fetch error:', fetchError);
        res.status(500).json({
          error: 'Failed to fetch device data from GenieACS',
          detail: fetchError.message
        });
      }
    });

  } catch (error) {
    console.error('Error in detect-vendor endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      detail: error.message
    });
  }
});

// Helper function to process WiFi clients from device data
function processWiFiClients(device) {
  const wifiClients = [];
  const hosts = device.InternetGatewayDevice?.LANDevice?.['1']?.Hosts?.Host || {};

  for (const [hostIndex, host] of Object.entries(hosts)) {
    const active = host.Active?._value;

    if (active) {
      wifiClients.push({
        index: hostIndex,
        hostname: host.HostName?._value || '',
        ip: host.IPAddress?._value || '',
        mac: host.MACAddress?._value || ''
      });
    }
  }

  return wifiClients;
}

export default router;