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
 * Process WAN Connections (simplified - only paths and available slots)
 */
function processWANConnections(wanDevices) {
  const availableSlots = {
    wanIPConnections: [],
    wanPPPConnections: []
  };

  const wanIPConnections = [];
  const wanPPPConnections = [];
  const usedConnectionDevices = []; // Track which WANConnectionDevice are used

  for (const [wanDeviceIndex, wanDevice] of Object.entries(wanDevices)) {
    if (wanDevice.WANConnectionDevice) {
      for (const [connDeviceIndex, connDevice] of Object.entries(wanDevice.WANConnectionDevice)) {
        const ipConnectionIndices = [];
        const pppConnectionIndices = [];
        let hasAnyConnection = false;

        // Collect all connection indices
        if (connDevice.WANIPConnection) {
          Object.keys(connDevice.WANIPConnection).forEach(ipConnIndex => {
            ipConnectionIndices.push(parseInt(ipConnIndex));
            wanIPConnections.push(`InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}.WANIPConnection.${ipConnIndex}`);
            hasAnyConnection = true;
          });
        }

        if (connDevice.WANPPPConnection) {
          Object.keys(connDevice.WANPPPConnection).forEach(pppConnIndex => {
            pppConnectionIndices.push(parseInt(pppConnIndex));
            wanPPPConnections.push(`InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}.WANPPPConnection.${pppConnIndex}`);
            hasAnyConnection = true;
          });
        }

        // Track used WANConnectionDevice
        if (hasAnyConnection) {
          usedConnectionDevices.push(parseInt(connDeviceIndex));
        }

        // Calculate available slots within existing WANConnectionDevice
        // Only add if there's no PPP connection yet in this WANConnectionDevice
        if (ipConnectionIndices.length > 0 && pppConnectionIndices.length === 0) {
          // WANConnectionDevice has IP connection but no PPP, can add PPP.1
          const nextPPPSlot = `InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}.WANPPPConnection.1`;
          availableSlots.wanPPPConnections.push(nextPPPSlot);
        } else if (pppConnectionIndices.length > 0) {
          // Already has PPP connections, add next slot
          const maxPPPIndex = Math.max(...pppConnectionIndices);
          const nextPPPSlot = `InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}.WANPPPConnection.${maxPPPIndex + 1}`;
          availableSlots.wanPPPConnections.push(nextPPPSlot);
        }

        // Same for IP connections
        if (ipConnectionIndices.length > 0) {
          const maxIPIndex = Math.max(...ipConnectionIndices);
          const nextIPSlot = `InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${connDeviceIndex}.WANIPConnection.${maxIPIndex + 1}`;
          availableSlots.wanIPConnections.push(nextIPSlot);
        }
      }

      // Find next available WANConnectionDevice for new PPP connections
      // This is important when all existing WANConnectionDevice are full
      if (usedConnectionDevices.length > 0) {
        const maxConnDeviceIndex = Math.max(...usedConnectionDevices);
        const nextConnDeviceIndex = maxConnDeviceIndex + 1;
        
        // Add available slot for new PPP connection in next WANConnectionDevice
        const nextPPPSlot = `InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.${nextConnDeviceIndex}.WANPPPConnection.1`;
        availableSlots.wanPPPConnections.push(nextPPPSlot);
      } else {
        // No connections exist yet, start from WANConnectionDevice.1
        const nextPPPSlot = `InternetGatewayDevice.WANDevice.${wanDeviceIndex}.WANConnectionDevice.1.WANPPPConnection.1`;
        availableSlots.wanPPPConnections.push(nextPPPSlot);
      }
    }
  }

  // Sort available slots:
  // Priority 1: Existing WANConnectionDevice with higher PPPConnection instance (.2, .3, etc)
  // Priority 2: New WANConnectionDevice with fresh PPPConnection.1
  availableSlots.wanPPPConnections.sort((a, b) => {
    // Extract WANConnectionDevice and WANPPPConnection numbers
    const aConnDevMatch = a.match(/WANConnectionDevice\.(\d+)/);
    const bConnDevMatch = b.match(/WANConnectionDevice\.(\d+)/);
    const aPPPMatch = a.match(/WANPPPConnection\.(\d+)$/);
    const bPPPMatch = b.match(/WANPPPConnection\.(\d+)$/);
    
    const aConnDev = aConnDevMatch ? parseInt(aConnDevMatch[1]) : 999;
    const bConnDev = bConnDevMatch ? parseInt(bConnDevMatch[1]) : 999;
    const aPPP = aPPPMatch ? parseInt(aPPPMatch[1]) : 999;
    const bPPP = bPPPMatch ? parseInt(bPPPMatch[1]) : 999;
    
    // Prioritize existing WANConnectionDevice (lower number) with any PPP instance
    // Then new WANConnectionDevice (higher number) with .1 instance
    // If same WANConnectionDevice, sort by PPPConnection instance
    if (aConnDev !== bConnDev) {
      return aConnDev - bConnDev;
    }
    return aPPP - bPPP;
  });

  return { wanIPConnections, wanPPPConnections, availableSlots };
}

/**
 * Check WAN connections untuk device
 */
async function checkWANDevice(deviceId) {
  if (!deviceId) {
    throw new Error('Device ID is required');
  }

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  // PERBAIKAN: Gunakan projection yang sama seperti getdetaildevice untuk mendapatkan device info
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

    // Detect vendor and get parameter prefix
    const vendorObj = await vendorConfig.detectVendor(manufacturer, productClass, item);
    const vendor = vendorObj ? vendorObj.name.toLowerCase() : 'unknown';
    const parameterPrefix = vendorObj ? vendorObj.parameter_prefix || null : null;
    const wanDevices = item.InternetGatewayDevice?.WANDevice || {};
    const cleanedWanDevices = cleanGenieACSData(wanDevices);
    const { wanIPConnections, wanPPPConnections, availableSlots } = processWANConnections(cleanedWanDevices);

    return {
      deviceId,
      productClass: productClass,
      parameterPrefix: parameterPrefix,
      vendor: vendor,
      wanIPConnections: wanIPConnections,
      wanPPPConnections: wanPPPConnections,
      availableSlots: availableSlots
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

router.get('/:deviceId', async (req, res) => {
  try {
    const result = await checkWANDevice(req.params.deviceId);
    res.json(result);
  } catch (error) {
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

export default router;
export { checkWANDevice };