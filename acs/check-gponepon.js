import express from 'express';
import axios from 'axios';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import * as vendorConfig from './vendor-config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, 'database.sqlite');

dotenv.config();

/**
 * Get settings from database
 */
async function getSettings() {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath);
    db.all('SELECT key, value FROM settings', [], (err, rows) => {
      db.close();
      if (err) {
        reject(err);
      } else {
        const settings = {};
        rows.forEach(row => {
          settings[row.key] = row.value;
        });
        resolve(settings);
      }
    });
  });
}

/**
 * Clean GenieACS metadata
 */
function cleanGenieACSData(data) {
  if (!data || typeof data !== 'object') {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(item => cleanGenieACSData(item));
  }

  const cleaned = {};
  for (const [key, value] of Object.entries(data)) {
    // Skip metadata
    if (['_object', '_writable', '_timestamp', '_type', '_instance'].includes(key)) {
      continue;
    }

    cleaned[key] = cleanGenieACSData(value);
  }

  return cleaned;
}

/**
 * Detect GPON or EPON mode for X_CT-COM devices
 * Returns: 'GPON', 'EPON', or 'UNKNOWN'
 */
function detectGponEpon(wanDevices) {
  for (const [wanDeviceIndex, wanDevice] of Object.entries(wanDevices)) {
    if (wanDevice.WANConnectionDevice) {
      for (const [connDeviceIndex, connDevice] of Object.entries(wanDevice.WANConnectionDevice)) {
        
        // Check for EPON-specific parameters
        if (connDevice['X_CT-COM_WANEponLinkConfig']) {
          console.log(`🔍 EPON detected at WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}`);
          return 'EPON';
        }
        
        // Check for GPON-specific parameters
        if (connDevice['X_CT-COM_WANGponLinkConfig']) {
          console.log(`🔍 GPON detected at WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}`);
          return 'GPON';
        }
        
        // Alternative check: Look in WANIPConnection or WANPPPConnection
        if (connDevice.WANIPConnection) {
          for (const [ipConnIndex, ipConn] of Object.entries(connDevice.WANIPConnection)) {
            if (ipConn['X_CT-COM_WANEponLinkConfig']) {
              console.log(`🔍 EPON detected in WANIPConnection.${ipConnIndex}`);
              return 'EPON';
            }
            if (ipConn['X_CT-COM_WANGponLinkConfig']) {
              console.log(`🔍 GPON detected in WANIPConnection.${ipConnIndex}`);
              return 'GPON';
            }
          }
        }
        
        if (connDevice.WANPPPConnection) {
          for (const [pppConnIndex, pppConn] of Object.entries(connDevice.WANPPPConnection)) {
            if (pppConn['X_CT-COM_WANEponLinkConfig']) {
              console.log(`🔍 EPON detected in WANPPPConnection.${pppConnIndex}`);
              return 'EPON';
            }
            if (pppConn['X_CT-COM_WANGponLinkConfig']) {
              console.log(`🔍 GPON detected in WANPPPConnection.${pppConnIndex}`);
              return 'GPON';
            }
          }
        }
      }
    }
  }
  
  console.log(`⚠️  Could not detect GPON/EPON mode`);
  return 'UNKNOWN';
}

/**
 * Extract VLAN configurations from GPON/EPON configs
 * Returns simple array of { path, vlanId, mode }
 */
function extractVlanConfigs(wanDevices, mode) {
  const configs = [];

  for (const [wanDeviceIndex, wanDevice] of Object.entries(wanDevices)) {
    if (wanDevice.WANConnectionDevice) {
      for (const [connDeviceIndex, connDevice] of Object.entries(wanDevice.WANConnectionDevice)) {
        
        // EPON configs
        if (connDevice['X_CT-COM_WANEponLinkConfig']) {
          const vlanId = connDevice['X_CT-COM_WANEponLinkConfig'].VLANIDMark?._value ?? 0;
          const path = `InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}`;
          
          configs.push({
            connectionDevice: parseInt(connDeviceIndex),
            path: path,
            vlanId: vlanId,
            mode: 'EPON'
          });
          
          console.log(`📌 EPON: WANConnectionDevice.${connDeviceIndex} - VLAN ${vlanId}`);
        }
        
        // GPON configs
        if (connDevice['X_CT-COM_WANGponLinkConfig']) {
          const vlanId = connDevice['X_CT-COM_WANGponLinkConfig'].VLANIDMark?._value ?? 0;
          const path = `InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}`;
          
          configs.push({
            connectionDevice: parseInt(connDeviceIndex),
            path: path,
            vlanId: vlanId,
            mode: 'GPON'
          });
          
          console.log(`📌 GPON: WANConnectionDevice.${connDeviceIndex} - VLAN ${vlanId}`);
        }
      }
    }
  }

  // Sort by connectionDevice number
  configs.sort((a, b) => a.connectionDevice - b.connectionDevice);

  return configs;
}

/**
 * Check GPON/EPON configuration for X_CT-COM device
 */
async function checkGponEpon(deviceId) {
  if (!deviceId) {
    throw new Error('Device ID is required');
  }

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  // Projection untuk mendapatkan device info dan WAN config
  const projection = [
    '_id',
    '_deviceId._ProductClass',
    '_deviceId._SerialNumber',
    '_deviceId._Manufacturer',
    '_deviceId._OUI',
    'InternetGatewayDevice.WANDevice'
  ];
  const query = JSON.stringify({ _id: deviceId });
  const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

  try {
    console.log(`🔍 Checking GPON/EPON for device: ${deviceId}`);
    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const item = data[0];

    // Extract device info for vendor detection
    const deviceIdInfo = item._deviceId || {};
    const productClass = deviceIdInfo._ProductClass || null;
    const manufacturer = deviceIdInfo._Manufacturer || null;

    // Detect vendor
    const vendorObj = await vendorConfig.detectVendor(manufacturer, productClass, item);
    const vendor = vendorObj ? vendorObj.name.toLowerCase() : 'unknown';
    const parameterPrefix = vendorObj ? vendorObj.parameter_prefix || null : null;

    // Support X_CT-COM and X_ALU-COM devices
    if (parameterPrefix !== 'X_CT-COM' && parameterPrefix !== 'X_ALU-COM') {
      throw new Error(`This endpoint only supports X_CT-COM and X_ALU-COM devices. Device uses '${parameterPrefix}' parameters.`);
    }

    const wanDevices = item.InternetGatewayDevice?.WANDevice || {};
    const cleanedWanDevices = cleanGenieACSData(wanDevices);

    // Detect GPON or EPON mode
    const mode = detectGponEpon(cleanedWanDevices);

    console.log(`✅ Detection complete: Mode=${mode}`);

    return {
      deviceId,
      productClass: productClass,
      vendor: vendor,
      parameterPrefix: parameterPrefix,
      mode: mode // 'GPON', 'EPON', or 'UNKNOWN'
    };

  } catch (error) {
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${error.response.statusText}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

const router = express.Router();

/**
 * GET /api/check-gponepon/:deviceId
 * Auto-detect GPON/EPON mode for X_CT-COM and X_ALU-COM devices
 */
router.get('/:deviceId', async (req, res) => {
  try {
    const result = await checkGponEpon(req.params.deviceId);
    res.json(result);
  } catch (error) {
    console.error('❌ Error checking GPON/EPON:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

export default router;
export { checkGponEpon };
