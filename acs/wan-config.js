/**
 * WAN Configuration Handler
 * 
 * Handles WAN connection parameter configuration operations
 * Separated from SSID configuration for clarity and independent maintenance
 */

import express from 'express';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Database setup
const dbPath = path.join(__dirname, 'database.sqlite');

/**
 * Helper: Detect if value is a Huawei-style binding object
 */
function isHuaweiBindingObject(obj) {
  if (!obj || typeof obj !== 'object') return false;
  return Object.keys(obj).some(k => /^(Lan\d+Enable|SSID\d+Enable)$/i.test(k));
}

/**
 * Helper: Expand Huawei bindings with INTEGER type (0/1)
 * For devices that use xsd:int binding parameters
 */
function expandHuaweiBindings_Integer(basePath, bindingsObj) {
  const expanded = [];
  Object.keys(bindingsObj).forEach(key => {
    const val = bindingsObj[key];
    // Convert to 0 or 1 integer
    const intValue = val ? 1 : 0;
    expanded.push([`${basePath}.${key}`, intValue, 'xsd:int']);
  });
  return expanded;
}

/**
 * Helper: Expand Huawei bindings with BOOLEAN type ("true"/"false")
 * For devices that use xsd:boolean binding parameters
 */
function expandHuaweiBindings_Boolean(basePath, bindingsObj) {
  const expanded = [];
  Object.keys(bindingsObj).forEach(key => {
    const val = bindingsObj[key];
    // Convert to "true" or "false" string
    const boolValue = val ? "true" : "false";
    expanded.push([`${basePath}.${key}`, boolValue, 'xsd:boolean']);
  });
  return expanded;
}

/**
 * POST /api/wan-config/set-parameter
 * Set a single WAN parameter value for a device in GenieACS
 * 
 * Body:
 * {
 *   deviceId: string,
 *   parameterPath: string,
 *   parameterValue: any,
 *   parameterType: string (optional, default: 'xsd:string'),
 *   bindingType: 'integer' | 'boolean' (optional, for Huawei binding objects)
 * }
 */
router.post('/set-parameter', async (req, res) => {
  const { 
    deviceId, 
    parameterPath, 
    parameterValue, 
    parameterType = 'xsd:string',
    bindingType = 'integer' 
  } = req.body;

  if (!deviceId || !parameterPath || parameterValue === undefined) {
    return res.status(400).json({ 
      error: 'Missing required fields',
      message: 'deviceId, parameterPath, and parameterValue are required'
    });
  }

  // Get GenieACS URL from database
  const db = new sqlite3.Database(dbPath);
  
  db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
    if (err) {
      db.close();
      console.error('[WAN Config] Database error:', err);
      return res.status(500).json({ 
        error: 'Database error',
        message: err.message
      });
    }

    if (!row || !row.value) {
      db.close();
      return res.status(500).json({ 
        error: 'GenieACS URL not configured',
        message: 'Please configure GenieACS URL in settings first'
      });
    }

    const baseUrl = row.value; // Already includes /devices
    db.close();

    try {

      // Prepare parameterValues
      let parameterValues = [];

      let parsedValue = parameterValue;
      if (typeof parameterValue === 'string') {
        const trimmed = parameterValue.trim();
        // Try to parse JSON string
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            parsedValue = JSON.parse(parameterValue);
          } catch (e) {
            parsedValue = parameterValue;
          }
        }
      }

      // Check if it's a Huawei binding object
      if (isHuaweiBindingObject(parsedValue)) {
        // Use appropriate helper function based on bindingType
        if (bindingType === 'boolean') {
          parameterValues = expandHuaweiBindings_Boolean(parameterPath, parsedValue);
        } else {
          // Default to integer
          parameterValues = expandHuaweiBindings_Integer(parameterPath, parsedValue);
        }
      } else {
        // Default single parameter
        parameterValues = [[parameterPath, parameterValue, parameterType]];
      }

      // Build task payload for GenieACS
      const taskPayload = {
        name: 'setParameterValues',
        parameterValues
      };

      // Create task in GenieACS
      const taskUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=3000&connection_request`;

      const response = await fetch(taskUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(taskPayload)
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`[WAN Config] GenieACS error (${response.status}):`, errorText);
        throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
      }

      const result = await response.json().catch(() => null);

      // Return success response
      res.json({
        success: true,
        message: 'WAN parameter set successfully',
        deviceId,
        parameterPath,
        parameterValue,
        taskResponse: result
      });

    } catch (error) {
      console.error('[WAN Config] Error setting parameter:', error.message);
      
      res.status(500).json({
        error: 'Failed to set WAN parameter',
        message: error.message,
        details: {
          deviceId,
          parameterPath,
          parameterValue
        }
      });
    }
  });
});

/**
 * POST /api/wan-config/set-multiple-parameters
 * Set multiple WAN parameters at once for a device
 * 
 * Body:
 * {
 *   deviceId: string,
 *   bindingType: 'integer' | 'boolean' (optional, for Huawei binding objects),
 *   parameters: Array<{
 *     path: string,
 *     value: any,
 *     type: string (optional)
 *   }>
 * }
 */
router.post('/set-multiple-parameters', async (req, res) => {
  const { deviceId, parameters, bindingType = 'integer' } = req.body;

  if (!deviceId || !parameters || !Array.isArray(parameters) || parameters.length === 0) {
    return res.status(400).json({ 
      error: 'Missing required fields',
      message: 'deviceId and parameters array are required'
    });
  }

  // Get GenieACS URL from database
  const db = new sqlite3.Database(dbPath);
  
  db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
    if (err) {
      db.close();
      console.error('[WAN Config] Database error:', err);
      return res.status(500).json({ 
        error: 'Database error',
        message: err.message
      });
    }

    if (!row || !row.value) {
      db.close();
      return res.status(500).json({ 
        error: 'GenieACS URL not configured',
        message: 'Please configure GenieACS URL in settings first'
      });
    }

    const baseUrl = row.value; // Already includes /devices
    db.close();

    try {

      // Build parameterValues array for GenieACS
      const parameterValues = [];

      parameters.forEach(param => {
        let val = param.value;
        if (typeof val === 'string') {
          const t = val.trim();
          if (t.startsWith('{') || t.startsWith('[')) {
            try { val = JSON.parse(val); } catch (e) { /* keep string */ }
          }
        }

        // Check if it's a Huawei binding object
        if (isHuaweiBindingObject(val)) {
          // Use appropriate helper function based on bindingType
          const expanded = bindingType === 'boolean' 
            ? expandHuaweiBindings_Boolean(param.path, val)
            : expandHuaweiBindings_Integer(param.path, val);
          
          parameterValues.push(...expanded);
        } else {
          parameterValues.push([param.path, param.value, param.type || 'xsd:string']);
        }
      });

      const taskPayload = {
        name: 'setParameterValues',
        parameterValues
      };

      // Create task in GenieACS
      const taskUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=3000&connection_request`;

      const response = await fetch(taskUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(taskPayload)
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`[WAN Config] GenieACS error (${response.status}):`, errorText);
        throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
      }

      const result = await response.json().catch(() => null);

      res.json({
        success: true,
        message: 'WAN parameters set successfully',
        deviceId,
        parametersCount: parameters.length,
        taskResponse: result
      });

    } catch (error) {
      console.error('[WAN Config] Error setting multiple parameters:', error.message);
      
      res.status(500).json({
        error: 'Failed to set WAN parameters',
        message: error.message,
        details: {
          deviceId,
          parametersCount: parameters.length
        }
      });
    }
  });
});

export default router;
