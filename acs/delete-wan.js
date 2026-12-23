/**
 * Delete WAN Connection Endpoint
 * 
 * Deletes a WAN connection (IP or PPP) from the device by deleting the object instance
 * using GenieACS deleteObject task.
 * 
 * Special logic for X_CT-COM and Huawei (X_HW) devices:
 * - Protects TR-069 management connections from deletion
 * - Smart deletion: deletes entire container if safe, or just the connection if shared
 * 
 * Reference: https://docs.genieacs.com/en/latest/api-reference.html
 */

import express from 'express';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Database setup
const dbPath = path.join(__dirname, 'database.sqlite');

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
 * Universal TR-069 detection function
 * Handles various Service List formats:
 * - "TR069"
 * - "TR-069"
 * - "INTERNET_TR069"
 * - "TR069,INTERNET"
 * - "TR069 / TR069,INTERNET"
 * - "INTERNET"
 */
function isTR069ServiceList(serviceList) {
  if (!serviceList || typeof serviceList !== 'string') return false;

  const normalized = serviceList.toUpperCase().trim();

  // Direct TR-069 indicators
  if (normalized.includes('TR069') || normalized.includes('TR-069')) {
    return true;
  }

  // INTERNET_TR069 format
  if (normalized.includes('INTERNET_TR069')) {
    return true;
  }

  // Special cases for combined services
  if (normalized === 'INTERNET' || normalized === 'TR069,INTERNET') {
    // These might be TR-069 depending on context, but we'll be conservative
    // Only flag as TR-069 if explicitly containing TR069
    return false;
  }

  return false;
}
function isTR069Connection_CTCOM(connectionData) {
  if (!connectionData) return false;

  const serviceList = connectionData['X_CT-COM_ServiceList']?._value || '';
  const connectionType = connectionData.ConnectionType?._value || '';

  // Use universal TR-069 detection
  if (isTR069ServiceList(serviceList)) {
    return true;
  }

  // Additional check: some devices use specific connection type for TR-069
  if (connectionType === 'IP_Routed' && serviceList === 'INTERNET') {
    // This might be TR-069, but we need more info
    // For safety, we'll check if it's the only connection in the container
    return false;
  }

  return false;
}

/**
 * Check if a WAN connection is TR-069 management connection (Huawei X_HW)
 * TR-069 connections typically have:
 * - X_HW_SERVICELIST containing "TR069" or "INTERNET"
 * - ConnectionType = "IP_Routed" for management
 */
function isTR069Connection_Huawei(connectionData) {
  if (!connectionData) return false;

  const serviceList = connectionData['X_HW_SERVICELIST']?._value || '';
  const altServiceList = connectionData['X_HW_ServiceList']?._value || '';
  const connectionType = connectionData.ConnectionType?._value || '';

  // Use universal TR-069 detection for both service list fields
  if (isTR069ServiceList(serviceList) || isTR069ServiceList(altServiceList)) {
    return true;
  }

  return false;
}

/**
 * Check if a WAN connection is TR-069 management connection (FiberHome X_FH)
 * TR-069 connections typically have:
 * - X_FH_ServiceList containing "TR069" or "INTERNET"
 * - ConnectionType = "IP_Routed" for management
 */
function isTR069Connection_FiberHome(connectionData) {
  if (!connectionData) return false;

  const serviceList = connectionData['X_FH_ServiceList']?._value || '';
  const connectionType = connectionData.ConnectionType?._value || '';

  // Use universal TR-069 detection
  if (isTR069ServiceList(serviceList)) {
    return true;
  }

  return false;
}

/**
 * Scan WANConnectionDevice container to check what's inside (FiberHome X_FH)
 * Similar to Huawei but adapted for FiberHome parameters
 *
 * Returns:
 * {
 *   containerNumber: 5,
 *   connections: [
 *     { type: 'WANPPPConnection', number: 1, isTR069: false, path: '...' },
 *     { type: 'WANPPPConnection', number: 2, isTR069: true, path: '...' }
 *   ],
 *   hasTR069: true,
 *   totalConnections: 2
 * }
 */
async function scanWANConnectionDeviceContainer_FiberHome(deviceId, containerNumber, baseUrl) {
  try {
    const projection = [
      '_id',
      `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`
    ];

    const query = JSON.stringify({ _id: deviceId });
    const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const container = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice?.[containerNumber];

    if (!container) {
      throw new Error(`WANConnectionDevice.${containerNumber} not found`);
    }

    const connections = [];
    let hasTR069 = false;

    // Scan WANPPPConnection (FiberHome uses PPP for both bridge and routed)
    if (container.WANPPPConnection) {
      for (const connNumber in container.WANPPPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANPPPConnection[connNumber];
          const isTR069 = isTR069Connection_FiberHome(connData);

          connections.push({
            type: 'WANPPPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANPPPConnection.${connNumber}`,
            serviceList: connData['X_FH_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    // Scan WANIPConnection
    if (container.WANIPConnection) {
      for (const connNumber in container.WANIPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANIPConnection[connNumber];
          const isTR069 = isTR069Connection_FiberHome(connData);

          connections.push({
            type: 'WANIPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANIPConnection.${connNumber}`,
            serviceList: connData['X_FH_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    return {
      containerNumber: containerNumber,
      connections: connections,
      hasTR069: hasTR069,
      totalConnections: connections.length
    };

  } catch (error) {
    console.error('[Scan Container FiberHome] Error:', error.message);
    throw error;
  }
}

/**
 * Delete WAN for FiberHome (X_FH) devices with smart logic
 * Protects TR-069 and decides between full container or partial deletion
 * Similar to Huawei but adapted for FiberHome parameters
 */
async function deleteWAN_FiberHome(deviceId, objectPath, name, baseUrl) {
  console.log(`\n🔍 [FiberHome Delete] Analyzing connection: ${objectPath}`);

  // Parse path to extract container number and connection type
  // Example: InternetGatewayDevice.WANDevice.1.WANConnectionDevice.5.WANPPPConnection.1
  const pathMatch = objectPath.match(/WANConnectionDevice\.(\d+)\.(WANPPPConnection|WANIPConnection)\.(\d+)/);

  if (!pathMatch) {
    throw new Error('Invalid WAN connection path format for FiberHome');
  }

  const containerNumber = parseInt(pathMatch[1]);
  const connectionType = pathMatch[2];
  const connectionNumber = parseInt(pathMatch[3]);

  console.log(`📦 Container: WANConnectionDevice.${containerNumber}`);
  console.log(`🔌 Connection: ${connectionType}.${connectionNumber}`);

  // Step 1: Scan the container to see what's inside
  console.log('\nStep 1: Scanning container contents...');
  const containerInfo = await scanWANConnectionDeviceContainer_FiberHome(deviceId, containerNumber, baseUrl);

  console.log(`Found ${containerInfo.totalConnections} connection(s) in this container:`);
  containerInfo.connections.forEach(conn => {
    const isTR069Label = conn.isTR069 ? '🔒 TR-069' : '👤 User';
    console.log(`  - ${conn.type}.${conn.number}: ${isTR069Label} (Service: ${conn.serviceList})`);
  });

  // Step 2: Check if the connection to delete is TR-069
  const targetConnection = containerInfo.connections.find(
    conn => conn.type === connectionType && conn.number === connectionNumber
  );

  if (!targetConnection) {
    throw new Error(`Connection ${connectionType}.${connectionNumber} not found in container`);
  }

  if (targetConnection.isTR069) {
    console.log('\n❌ BLOCKED: Cannot delete TR-069 management connection!');
    throw new Error('Cannot delete TR-069 management connection. This connection is required for device management.');
  }

  // Step 3: Decide deletion strategy
  let deleteTarget;
  let deletionType;

  if (containerInfo.totalConnections === 1 && !containerInfo.hasTR069) {
    // Safe to delete entire container (only has this user connection)
    deleteTarget = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`;
    deletionType = 'FULL_CONTAINER';
    console.log(`\n✅ Safe to delete: Container has only 1 user connection`);
    console.log(`🗑️  Will delete entire container: WANConnectionDevice.${containerNumber}`);
  } else if (containerInfo.hasTR069) {
    // Container has TR-069, only delete the specific connection
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n⚠️  Container has TR-069 connection`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
    console.log(`🔒 TR-069 connection will remain protected`);
  } else {
    // Container has multiple user connections, delete only this one
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n📌 Container has ${containerInfo.totalConnections} connections`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
  }

  // Step 4: Execute deletion
  console.log(`\nStep 2: Executing deletion...`);
  console.log(`Target: ${deleteTarget}`);

  const deleteUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

  const response = await fetch(deleteUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      name: 'deleteObject',
      objectName: deleteTarget
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`❌ GenieACS error (${response.status}):`, errorText);
    throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
  }

  const result = await response.json().catch(() => null);
  console.log('✅ Deletion task sent successfully');

  // Wait for task processing
  console.log('⏳ Waiting for task processing (1s)...');
  await new Promise(resolve => setTimeout(resolve, 1000));

  console.log('✅ FiberHome WAN connection deleted successfully!\n');

  return {
    success: true,
    message: deletionType === 'FULL_CONTAINER'
      ? `WAN connection and container deleted successfully (WANConnectionDevice.${containerNumber})`
      : `WAN connection deleted successfully (${connectionType}.${connectionNumber}). Container and other connections preserved.`,
    deviceId,
    deletedPath: deleteTarget,
    deletedName: name,
    deletionType: deletionType,
    containerInfo: {
      containerNumber: containerNumber,
      hadTR069: containerInfo.hasTR069,
      totalConnectionsBefore: containerInfo.totalConnections
    },
    taskResponse: result
  };
}

/**
 * Check if a WAN connection is TR-069 management connection (X_CMCC)
 * TR-069 connections typically have:
 * - X_CMCC_ServiceList containing "TR069" or "INTERNET_TR069"
 */
function isTR069Connection_X_CMCC(connectionData) {
  if (!connectionData) return false;

  const serviceList = connectionData['X_CMCC_ServiceList']?._value || '';
  const connectionType = connectionData.ConnectionType?._value || '';

  // Use universal TR-069 detection
  if (isTR069ServiceList(serviceList)) {
    return true;
  }

  return false;
}

/**
 * Scan WANConnectionDevice container to check what's inside (X_CMCC)
 *
 * Returns:
 * {
 *   containerNumber: 5,
 *   connections: [
 *     { type: 'WANPPPConnection', number: 1, isTR069: false, path: '...' },
 *     { type: 'WANIPConnection', number: 1, isTR069: true, path: '...' }
 *   ],
 *   hasTR069: true,
 *   totalConnections: 2
 * }
 */
async function scanWANConnectionDeviceContainer_X_CMCC(deviceId, containerNumber, baseUrl) {
  try {
    const projection = [
      '_id',
      `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`
    ];

    const query = JSON.stringify({ _id: deviceId });
    const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const container = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice?.[containerNumber];

    if (!container) {
      throw new Error(`WANConnectionDevice.${containerNumber} not found`);
    }

    const connections = [];
    let hasTR069 = false;

    // Scan WANPPPConnection
    if (container.WANPPPConnection) {
      for (const connNumber in container.WANPPPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANPPPConnection[connNumber];
          const isTR069 = isTR069Connection_X_CMCC(connData);

          connections.push({
            type: 'WANPPPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANPPPConnection.${connNumber}`,
            serviceList: connData['X_CMCC_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    // Scan WANIPConnection
    if (container.WANIPConnection) {
      for (const connNumber in container.WANIPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANIPConnection[connNumber];
          const isTR069 = isTR069Connection_X_CMCC(connData);

          connections.push({
            type: 'WANIPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANIPConnection.${connNumber}`,
            serviceList: connData['X_CMCC_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    return {
      containerNumber: containerNumber,
      connections: connections,
      hasTR069: hasTR069,
      totalConnections: connections.length
    };

  } catch (error) {
    console.error('[Scan Container X_CMCC] Error:', error.message);
    throw error;
  }
}

/**
 * Delete WAN for X_CMCC devices with smart logic
 * Protects TR-069 and decides between full container or partial deletion
 */
async function deleteWAN_X_CMCC(deviceId, objectPath, name, baseUrl) {
  console.log(`\n🔍 [X_CMCC Delete] Analyzing connection: ${objectPath}`);

  // Parse path to extract container number and connection type
  // Example: InternetGatewayDevice.WANDevice.1.WANConnectionDevice.5.WANPPPConnection.1
  const pathMatch = objectPath.match(/WANConnectionDevice\.(\d+)\.(WANPPPConnection|WANIPConnection)\.(\d+)/);

  if (!pathMatch) {
    throw new Error('Invalid WAN connection path format for X_CMCC');
  }

  const containerNumber = parseInt(pathMatch[1]);
  const connectionType = pathMatch[2];
  const connectionNumber = parseInt(pathMatch[3]);

  console.log(`📦 Container: WANConnectionDevice.${containerNumber}`);
  console.log(`🔌 Connection: ${connectionType}.${connectionNumber}`);

  // Step 1: Scan the container to see what's inside
  console.log('\nStep 1: Scanning container contents...');
  const containerInfo = await scanWANConnectionDeviceContainer_X_CMCC(deviceId, containerNumber, baseUrl);

  console.log(`Found ${containerInfo.totalConnections} connection(s) in this container:`);
  containerInfo.connections.forEach(conn => {
    const isTR069Label = conn.isTR069 ? '🔒 TR-069' : '👤 User';
    console.log(`  - ${conn.type}.${conn.number}: ${isTR069Label} (Service: ${conn.serviceList})`);
  });

  // Step 2: Check if the connection to delete is TR-069
  const targetConnection = containerInfo.connections.find(
    conn => conn.type === connectionType && conn.number === connectionNumber
  );

  if (!targetConnection) {
    throw new Error(`Connection ${connectionType}.${connectionNumber} not found in container`);
  }

  if (targetConnection.isTR069) {
    console.log('\n❌ BLOCKED: Cannot delete TR-069 management connection!');
    throw new Error('Cannot delete TR-069 management connection. This connection is required for device management.');
  }

  // Step 3: Decide deletion strategy
  let deleteTarget;
  let deletionType;

  if (containerInfo.totalConnections === 1 && !containerInfo.hasTR069) {
    // Safe to delete entire container (only has this user connection)
    deleteTarget = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`;
    deletionType = 'FULL_CONTAINER';
    console.log(`\n✅ Safe to delete: Container has only 1 user connection`);
    console.log(`🗑️  Will delete entire container: WANConnectionDevice.${containerNumber}`);
  } else if (containerInfo.hasTR069) {
    // Container has TR-069, only delete the specific connection
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n⚠️  Container has TR-069 connection`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
    console.log(`🔒 TR-069 connection will remain protected`);
  } else {
    // Container has multiple user connections, delete only this one
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n📌 Container has ${containerInfo.totalConnections} connections`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
  }

  // Step 4: Execute deletion
  console.log(`\nStep 2: Executing deletion...`);
  console.log(`Target: ${deleteTarget}`);

  const deleteUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

  const response = await fetch(deleteUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      name: 'deleteObject',
      objectName: deleteTarget
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`❌ GenieACS error (${response.status}):`, errorText);
    throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
  }

  const result = await response.json().catch(() => null);
  console.log('✅ Deletion task sent successfully');

  // Wait for task processing
  console.log('⏳ Waiting for task processing (1s)...');
  await new Promise(resolve => setTimeout(resolve, 1000));

  console.log('✅ X_CMCC WAN connection deleted successfully!\n');

  return {
    success: true,
    message: deletionType === 'FULL_CONTAINER'
      ? `WAN connection and container deleted successfully (WANConnectionDevice.${containerNumber})`
      : `WAN connection deleted successfully (${connectionType}.${connectionNumber}). Container and other connections preserved.`,
    deviceId,
    deletedPath: deleteTarget,
    deletedName: name,
    deletionType: deletionType,
    containerInfo: {
      containerNumber: containerNumber,
      hadTR069: containerInfo.hasTR069,
      totalConnectionsBefore: containerInfo.totalConnections
    },
    taskResponse: result
  };
}

/**
 * Scan WANConnectionDevice container to check what's inside (X_CT-COM)
 * 
 * Returns:
 * {
 *   containerNumber: 5,
 *   connections: [
 *     { type: 'WANPPPConnection', number: 1, isTR069: false, path: '...' },
 *     { type: 'WANIPConnection', number: 1, isTR069: true, path: '...' }
 *   ],
 *   hasTR069: true,
 *   totalConnections: 2
 * }
 */
async function scanWANConnectionDeviceContainer_CTCOM(deviceId, containerNumber, baseUrl) {
  try {
    const projection = [
      '_id',
      `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`
    ];

    const query = JSON.stringify({ _id: deviceId });
    const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const container = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice?.[containerNumber];

    if (!container) {
      throw new Error(`WANConnectionDevice.${containerNumber} not found`);
    }

    const connections = [];
    let hasTR069 = false;

    // Scan WANPPPConnection
    if (container.WANPPPConnection) {
      for (const connNumber in container.WANPPPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANPPPConnection[connNumber];
          const isTR069 = isTR069Connection_CTCOM(connData);

          connections.push({
            type: 'WANPPPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANPPPConnection.${connNumber}`,
            serviceList: connData['X_CT-COM_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    // Scan WANIPConnection
    if (container.WANIPConnection) {
      for (const connNumber in container.WANIPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANIPConnection[connNumber];
          const isTR069 = isTR069Connection_CTCOM(connData);

          connections.push({
            type: 'WANIPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANIPConnection.${connNumber}`,
            serviceList: connData['X_CT-COM_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    return {
      containerNumber: containerNumber,
      connections: connections,
      hasTR069: hasTR069,
      totalConnections: connections.length
    };

  } catch (error) {
    console.error('[Scan Container CTCOM] Error:', error.message);
    throw error;
  }
}

/**
 * Scan WANConnectionDevice container to check what's inside (Huawei X_HW)
 * Similar to X_CT-COM but adapted for Huawei parameters
 * 
 * Returns:
 * {
 *   containerNumber: 5,
 *   connections: [
 *     { type: 'WANIPConnection', number: 1, isTR069: false, path: '...' },
 *     { type: 'WANIPConnection', number: 2, isTR069: true, path: '...' }
 *   ],
 *   hasTR069: true,
 *   totalConnections: 2
 * }
 */
async function scanWANConnectionDeviceContainer_Huawei(deviceId, containerNumber, baseUrl) {
  try {
    const projection = [
      '_id',
      `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`
    ];

    const query = JSON.stringify({ _id: deviceId });
    const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const container = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice?.[containerNumber];

    if (!container) {
      throw new Error(`WANConnectionDevice.${containerNumber} not found`);
    }

    const connections = [];
    let hasTR069 = false;

    // Scan WANPPPConnection (if exists)
    if (container.WANPPPConnection) {
      for (const connNumber in container.WANPPPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANPPPConnection[connNumber];
          const isTR069 = isTR069Connection_Huawei(connData);

          connections.push({
            type: 'WANPPPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANPPPConnection.${connNumber}`,
            serviceList: connData['X_HW_SERVICELIST']?._value || connData['X_HW_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    // Scan WANIPConnection
    if (container.WANIPConnection) {
      for (const connNumber in container.WANIPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANIPConnection[connNumber];
          const isTR069 = isTR069Connection_Huawei(connData);

          connections.push({
            type: 'WANIPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANIPConnection.${connNumber}`,
            serviceList: connData['X_HW_SERVICELIST']?._value || connData['X_HW_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    return {
      containerNumber: containerNumber,
      connections: connections,
      hasTR069: hasTR069,
      totalConnections: connections.length
    };

  } catch (error) {
    console.error('[Scan Container Huawei] Error:', error.message);
    throw error;
  }
}

/**
 * Delete WAN for X_CT-COM devices with smart logic
 * Protects TR-069 and decides between full container or partial deletion
 */
async function deleteWAN_X_CT_COM(deviceId, objectPath, name, baseUrl) {
  console.log(`\n🔍 [X_CT-COM Delete] Analyzing connection: ${objectPath}`);

  // Parse path to extract container number and connection type
  // Example: InternetGatewayDevice.WANDevice.1.WANConnectionDevice.5.WANPPPConnection.1
  const pathMatch = objectPath.match(/WANConnectionDevice\.(\d+)\.(WANPPPConnection|WANIPConnection)\.(\d+)/);

  if (!pathMatch) {
    throw new Error('Invalid WAN connection path format for X_CT-COM');
  }

  const containerNumber = parseInt(pathMatch[1]);
  const connectionType = pathMatch[2];
  const connectionNumber = parseInt(pathMatch[3]);

  console.log(`📦 Container: WANConnectionDevice.${containerNumber}`);
  console.log(`🔌 Connection: ${connectionType}.${connectionNumber}`);

  // Step 1: Scan the container to see what's inside
  console.log('\nStep 1: Scanning container contents...');
  const containerInfo = await scanWANConnectionDeviceContainer_CTCOM(deviceId, containerNumber, baseUrl);

  console.log(`Found ${containerInfo.totalConnections} connection(s) in this container:`);
  containerInfo.connections.forEach(conn => {
    const isTR069Label = conn.isTR069 ? '🔒 TR-069' : '👤 User';
    console.log(`  - ${conn.type}.${conn.number}: ${isTR069Label} (Service: ${conn.serviceList})`);
  });

  // Step 2: Check if the connection to delete is TR-069
  const targetConnection = containerInfo.connections.find(
    conn => conn.type === connectionType && conn.number === connectionNumber
  );

  if (!targetConnection) {
    throw new Error(`Connection ${connectionType}.${connectionNumber} not found in container`);
  }

  if (targetConnection.isTR069) {
    console.log('\n❌ BLOCKED: Cannot delete TR-069 management connection!');
    throw new Error('Cannot delete TR-069 management connection. This connection is required for device management.');
  }

  // Step 3: Decide deletion strategy
  let deleteTarget;
  let deletionType;

  if (containerInfo.totalConnections === 1 && !containerInfo.hasTR069) {
    // Safe to delete entire container (only has this user connection)
    deleteTarget = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`;
    deletionType = 'FULL_CONTAINER';
    console.log(`\n✅ Safe to delete: Container has only 1 user connection`);
    console.log(`🗑️  Will delete entire container: WANConnectionDevice.${containerNumber}`);
  } else if (containerInfo.hasTR069) {
    // Container has TR-069, only delete the specific connection
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n⚠️  Container has TR-069 connection`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
    console.log(`🔒 TR-069 connection will remain protected`);
  } else {
    // Container has multiple user connections, delete only this one
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n📌 Container has ${containerInfo.totalConnections} connections`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
  }

  // Step 4: Execute deletion
  console.log(`\nStep 2: Executing deletion...`);
  console.log(`Target: ${deleteTarget}`);

  const deleteUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

  const response = await fetch(deleteUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      name: 'deleteObject',
      objectName: deleteTarget
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`❌ GenieACS error (${response.status}):`, errorText);
    throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
  }

  const result = await response.json().catch(() => null);
  console.log('✅ Deletion task sent successfully');

  // Wait for task processing
  console.log('⏳ Waiting for task processing (1s)...');
  await new Promise(resolve => setTimeout(resolve, 1000));

  console.log('✅ X_CT-COM WAN connection deleted successfully!\n');

  return {
    success: true,
    message: deletionType === 'FULL_CONTAINER'
      ? `WAN connection and container deleted successfully (WANConnectionDevice.${containerNumber})`
      : `WAN connection deleted successfully (${connectionType}.${connectionNumber}). Container and TR-069 connection preserved.`,
    deviceId,
    deletedPath: deleteTarget,
    deletedName: name,
    deletionType: deletionType,
    containerInfo: {
      containerNumber: containerNumber,
      hadTR069: containerInfo.hasTR069,
      totalConnectionsBefore: containerInfo.totalConnections
    },
    taskResponse: result
  };
}

/**
 * Delete WAN for Huawei (X_HW) devices with smart logic
 * Protects TR-069 and decides between full container or partial deletion
 * Similar to X_CT-COM but adapted for Huawei parameters
 */
async function deleteWAN_Huawei(deviceId, objectPath, name, baseUrl) {
  console.log(`\n🔍 [Huawei Delete] Analyzing connection: ${objectPath}`);

  // Parse path to extract container number and connection type
  // Example: InternetGatewayDevice.WANDevice.1.WANConnectionDevice.5.WANIPConnection.1
  const pathMatch = objectPath.match(/WANConnectionDevice\.(\d+)\.(WANPPPConnection|WANIPConnection)\.(\d+)/);

  if (!pathMatch) {
    throw new Error('Invalid WAN connection path format for Huawei');
  }

  const containerNumber = parseInt(pathMatch[1]);
  const connectionType = pathMatch[2];
  const connectionNumber = parseInt(pathMatch[3]);

  console.log(`📦 Container: WANConnectionDevice.${containerNumber}`);
  console.log(`🔌 Connection: ${connectionType}.${connectionNumber}`);

  // Step 1: Scan the container to see what's inside
  console.log('\nStep 1: Scanning container contents...');
  const containerInfo = await scanWANConnectionDeviceContainer_Huawei(deviceId, containerNumber, baseUrl);

  console.log(`Found ${containerInfo.totalConnections} connection(s) in this container:`);
  containerInfo.connections.forEach(conn => {
    const isTR069Label = conn.isTR069 ? '🔒 TR-069' : '👤 User';
    console.log(`  - ${conn.type}.${conn.number}: ${isTR069Label} (Service: ${conn.serviceList})`);
  });

  // Step 2: Check if the connection to delete is TR-069
  const targetConnection = containerInfo.connections.find(
    conn => conn.type === connectionType && conn.number === connectionNumber
  );

  if (!targetConnection) {
    throw new Error(`Connection ${connectionType}.${connectionNumber} not found in container`);
  }

  if (targetConnection.isTR069) {
    console.log('\n❌ BLOCKED: Cannot delete TR-069 management connection!');
    throw new Error('Cannot delete TR-069 management connection. This connection is required for device management.');
  }

  // Step 3: Decide deletion strategy
  let deleteTarget;
  let deletionType;

  if (containerInfo.totalConnections === 1 && !containerInfo.hasTR069) {
    // Safe to delete entire container (only has this user connection)
    deleteTarget = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`;
    deletionType = 'FULL_CONTAINER';
    console.log(`\n✅ Safe to delete: Container has only 1 user connection`);
    console.log(`🗑️  Will delete entire container: WANConnectionDevice.${containerNumber}`);
  } else if (containerInfo.hasTR069) {
    // Container has TR-069, only delete the specific connection
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n⚠️  Container has TR-069 connection`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
    console.log(`🔒 TR-069 connection will remain protected`);
  } else {
    // Container has multiple user connections, delete only this one
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n📌 Container has ${containerInfo.totalConnections} connections`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
  }

  // Step 4: Execute deletion
  console.log(`\nStep 2: Executing deletion...`);
  console.log(`Target: ${deleteTarget}`);

  const deleteUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

  const response = await fetch(deleteUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      name: 'deleteObject',
      objectName: deleteTarget
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`❌ GenieACS error (${response.status}):`, errorText);
    throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
  }

  const result = await response.json().catch(() => null);
  console.log('✅ Deletion task sent successfully');

  // Wait for task processing
  console.log('⏳ Waiting for task processing (1s)...');
  await new Promise(resolve => setTimeout(resolve, 1000));

  console.log('✅ Huawei WAN connection deleted successfully!\n');

  return {
    success: true,
    message: deletionType === 'FULL_CONTAINER'
      ? `WAN connection and container deleted successfully (WANConnectionDevice.${containerNumber})`
      : `WAN connection deleted successfully (${connectionType}.${connectionNumber}). Container and other connections preserved.`,
    deviceId,
    deletedPath: deleteTarget,
    deletedName: name,
    deletionType: deletionType,
    containerInfo: {
      containerNumber: containerNumber,
      hadTR069: containerInfo.hasTR069,
      totalConnectionsBefore: containerInfo.totalConnections
    },
    taskResponse: result
  };
}

/**
 * Check if a WAN connection is TR-069 management connection (X_ALU-COM)
 * TR-069 connections typically have:
 * - X_D0542D_ServiceList containing "TR069" or "INTERNET_TR069"
 */
function isTR069Connection_ALU_COM(connectionData) {
  if (!connectionData) return false;

  const serviceList = connectionData['X_D0542D_ServiceList']?._value || '';
  const connectionType = connectionData.ConnectionType?._value || '';

  // Use universal TR-069 detection
  if (isTR069ServiceList(serviceList)) {
    return true;
  }

  return false;
}

/**
 * Scan WANConnectionDevice container to check what's inside (X_ALU-COM)
 *
 * Returns:
 * {
 *   containerNumber: 5,
 *   connections: [
 *     { type: 'WANPPPConnection', number: 1, isTR069: false, path: '...' },
 *     { type: 'WANIPConnection', number: 1, isTR069: true, path: '...' }
 *   ],
 *   hasTR069: true,
 *   totalConnections: 2
 * }
 */
async function scanWANConnectionDeviceContainer_ALU_COM(deviceId, containerNumber, baseUrl) {
  try {
    const projection = [
      '_id',
      `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`
    ];

    const query = JSON.stringify({ _id: deviceId });
    const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const container = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice?.[containerNumber];

    if (!container) {
      throw new Error(`WANConnectionDevice.${containerNumber} not found`);
    }

    const connections = [];
    let hasTR069 = false;

    // Scan WANPPPConnection
    if (container.WANPPPConnection) {
      for (const connNumber in container.WANPPPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANPPPConnection[connNumber];
          const isTR069 = isTR069Connection_ALU_COM(connData);

          connections.push({
            type: 'WANPPPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANPPPConnection.${connNumber}`,
            serviceList: connData['X_D0542D_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    // Scan WANIPConnection
    if (container.WANIPConnection) {
      for (const connNumber in container.WANIPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANIPConnection[connNumber];
          const isTR069 = isTR069Connection_ALU_COM(connData);

          connections.push({
            type: 'WANIPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANIPConnection.${connNumber}`,
            serviceList: connData['X_D0542D_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    return {
      containerNumber: containerNumber,
      connections: connections,
      hasTR069: hasTR069,
      totalConnections: connections.length
    };

  } catch (error) {
    console.error('[Scan Container ALU-COM] Error:', error.message);
    throw error;
  }
}

/**
 * Delete WAN for X_ALU-COM devices with smart logic
 * Protects TR-069 and decides between full container or partial deletion
 */
async function deleteWAN_X_ALU_COM(deviceId, objectPath, name, baseUrl) {
  console.log(`\n🔍 [X_ALU-COM Delete] Analyzing connection: ${objectPath}`);

  // Parse path to extract container number and connection type
  // Example: InternetGatewayDevice.WANDevice.1.WANConnectionDevice.5.WANPPPConnection.1
  const pathMatch = objectPath.match(/WANConnectionDevice\.(\d+)\.(WANPPPConnection|WANIPConnection)\.(\d+)/);

  if (!pathMatch) {
    throw new Error('Invalid WAN connection path format for X_ALU-COM');
  }

  const containerNumber = parseInt(pathMatch[1]);
  const connectionType = pathMatch[2];
  const connectionNumber = parseInt(pathMatch[3]);

  console.log(`📦 Container: WANConnectionDevice.${containerNumber}`);
  console.log(`🔌 Connection: ${connectionType}.${connectionNumber}`);

  // Step 1: Scan the container to see what's inside
  console.log('\nStep 1: Scanning container contents...');
  const containerInfo = await scanWANConnectionDeviceContainer_ALU_COM(deviceId, containerNumber, baseUrl);

  console.log(`Found ${containerInfo.totalConnections} connection(s) in this container:`);
  containerInfo.connections.forEach(conn => {
    const isTR069Label = conn.isTR069 ? '🔒 TR-069' : '👤 User';
    console.log(`  - ${conn.type}.${conn.number}: ${isTR069Label} (Service: ${conn.serviceList})`);
  });

  // Step 2: Check if the connection to delete is TR-069
  const targetConnection = containerInfo.connections.find(
    conn => conn.type === connectionType && conn.number === connectionNumber
  );

  if (!targetConnection) {
    throw new Error(`Connection ${connectionType}.${connectionNumber} not found in container`);
  }

  if (targetConnection.isTR069) {
    console.log('\n❌ BLOCKED: Cannot delete TR-069 management connection!');
    throw new Error('Cannot delete TR-069 management connection. This connection is required for device management.');
  }

  // Step 3: Decide deletion strategy
  let deleteTarget;
  let deletionType;

  if (containerInfo.totalConnections === 1 && !containerInfo.hasTR069) {
    // Safe to delete entire container (only has this user connection)
    deleteTarget = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`;
    deletionType = 'FULL_CONTAINER';
    console.log(`\n✅ Safe to delete: Container has only 1 user connection`);
    console.log(`🗑️  Will delete entire container: WANConnectionDevice.${containerNumber}`);
  } else if (containerInfo.hasTR069) {
    // Container has TR-069, only delete the specific connection
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n⚠️  Container has TR-069 connection`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
    console.log(`🔒 TR-069 connection will remain protected`);
  } else {
    // Container has multiple user connections, delete only this one
    deleteTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`\n📌 Container has ${containerInfo.totalConnections} connections`);
    console.log(`🗑️  Will delete only: ${connectionType}.${connectionNumber}`);
  }

  // Step 4: Execute deletion
  console.log(`\nStep 2: Executing deletion...`);
  console.log(`Target: ${deleteTarget}`);

  const deleteUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

  const response = await fetch(deleteUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      name: 'deleteObject',
      objectName: deleteTarget
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`❌ GenieACS error (${response.status}):`, errorText);
    throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
  }

  const result = await response.json().catch(() => null);
  console.log('✅ Deletion task sent successfully');

  // Wait for task processing
  console.log('⏳ Waiting for task processing (1s)...');
  await new Promise(resolve => setTimeout(resolve, 1000));

  console.log('✅ X_ALU-COM WAN connection deleted successfully!\n');

  return {
    success: true,
    message: deletionType === 'FULL_CONTAINER'
      ? `WAN connection and container deleted successfully (WANConnectionDevice.${containerNumber})`
      : `WAN connection deleted successfully (${connectionType}.${connectionNumber}). Container and TR-069 connection preserved.`,
    deviceId,
    deletedPath: deleteTarget,
    deletedName: name,
    deletionType: deletionType,
    containerInfo: {
      containerNumber: containerNumber,
      hadTR069: containerInfo.hasTR069,
      totalConnectionsBefore: containerInfo.totalConnections
    },
    taskResponse: result
  };
}

/**
 * Check if a WAN connection is TR-069 management connection (ZTE X_ZTE-COM)
 * TR-069 connections typically have:
 * - X_ZTE-COM_ServiceList containing "TR069" or "INTERNET_TR069"
 */
function isTR069Connection_ZTE(connectionData) {
  if (!connectionData) return false;

  const serviceList = connectionData['X_ZTE-COM_ServiceList']?._value || '';
  const connectionType = connectionData.ConnectionType?._value || '';

  // Use universal TR-069 detection
  if (isTR069ServiceList(serviceList)) {
    return true;
  }

  return false;
}

/**
 * Scan WANConnectionDevice container to check what's inside (ZTE X_ZTE-COM)
 * 
 * Returns:
 * {
 *   containerNumber: 1,
 *   connections: [
 *     { type: 'WANPPPConnection', number: 1, isTR069: false, path: '...' },
 *     { type: 'WANPPPConnection', number: 2, isTR069: true, path: '...' }
 *   ],
 *   hasTR069: true,
 *   totalConnections: 2
 * }
 */
async function scanWANConnectionDeviceContainer_ZTE(deviceId, containerNumber, baseUrl) {
  try {
    const projection = [
      '_id',
      `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`
    ];

    const query = JSON.stringify({ _id: deviceId });
    const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const container = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice?.[containerNumber];

    if (!container) {
      throw new Error(`WANConnectionDevice.${containerNumber} not found`);
    }

    const connections = [];
    let hasTR069 = false;

    // Scan WANPPPConnection
    if (container.WANPPPConnection) {
      for (const connNumber in container.WANPPPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANPPPConnection[connNumber];
          const isTR069 = isTR069Connection_ZTE(connData);

          connections.push({
            type: 'WANPPPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANPPPConnection.${connNumber}`,
            serviceList: connData['X_ZTE-COM_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    // Scan WANIPConnection
    if (container.WANIPConnection) {
      for (const connNumber in container.WANIPConnection) {
        if (!isNaN(connNumber)) {
          const connData = container.WANIPConnection[connNumber];
          const isTR069 = isTR069Connection_ZTE(connData);

          connections.push({
            type: 'WANIPConnection',
            number: parseInt(connNumber),
            isTR069: isTR069,
            path: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}.WANIPConnection.${connNumber}`,
            serviceList: connData['X_ZTE-COM_ServiceList']?._value || 'N/A',
            connectionType: connData.ConnectionType?._value || 'N/A'
          });

          if (isTR069) hasTR069 = true;
        }
      }
    }

    return {
      containerNumber: containerNumber,
      connections: connections,
      hasTR069: hasTR069,
      totalConnections: connections.length
    };

  } catch (error) {
    console.error('[Scan Container ZTE] Error:', error.message);
    throw error;
  }
}

/**
 * Scan all X_ZTE-COM_PortBinding and find which ones are connected to the target WAN path
 * 
 * Returns:
 * [
 *   { index: 1, path: 'InternetGatewayDevice.X_ZTE-COM_PortBinding.1', wanInterface: 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1' },
 *   { index: 2, path: 'InternetGatewayDevice.X_ZTE-COM_PortBinding.2', wanInterface: 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.2.WANPPPConnection.1' }
 * ]
 */
async function scanPortBindings_ZTE(deviceId, targetWanPath, baseUrl) {
  try {
    console.log(`\n🔍 [Scan PortBinding] Looking for PortBinding connected to: ${targetWanPath}`);

    const projection = ['_id', 'InternetGatewayDevice.X_ZTE-COM_PortBinding'];
    const query = JSON.stringify({ _id: deviceId });
    const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const portBindings = data[0]?.InternetGatewayDevice?.['X_ZTE-COM_PortBinding'] || {};
    const foundBindings = [];
    const matchedBindings = [];

    for (const number in portBindings) {
      if (!isNaN(number)) {
        const bindingData = portBindings[number];
        const wanInterface = bindingData.WANInterface?._value || '';
        const lanInterface = bindingData.LANInterface?._value || '';

        const bindingInfo = {
          index: parseInt(number),
          path: `InternetGatewayDevice.X_ZTE-COM_PortBinding.${number}`,
          wanInterface: wanInterface,
          lanInterface: lanInterface
        };

        foundBindings.push(bindingInfo);

        // Check if this PortBinding is connected to the target WAN path
        if (wanInterface === targetWanPath) {
          matchedBindings.push(bindingInfo);
          console.log(`  ✅ MATCH FOUND: PortBinding.${number} → ${targetWanPath}`);
        } else {
          console.log(`  ℹ️  PortBinding.${number} → ${wanInterface || 'Empty'}`);
        }
      }
    }

    console.log(`\n📊 Summary: Found ${foundBindings.length} PortBinding(s), ${matchedBindings.length} matched`);

    return {
      allBindings: foundBindings,
      matchedBindings: matchedBindings
    };

  } catch (error) {
    // If no port bindings exist yet, that's OK
    if (error.response?.status === 404 || error.message.includes('Device not found')) {
      console.log('  ℹ️  No X_ZTE-COM_PortBinding found');
      return {
        allBindings: [],
        matchedBindings: []
      };
    }

    console.error('[Scan PortBinding] Error:', error.message);
    throw error;
  }
}

/**
 * Delete WAN for X_ZTE-COM devices with smart logic
 * 
 * Features:
 * 1. Protects TR-069 connections
 * 2. Auto-deletes associated PortBinding
 * 3. Smart container deletion
 */
async function deleteWAN_X_ZTE_COM(deviceId, objectPath, name, baseUrl) {
  console.log(`\n${'='.repeat(70)}`);
  console.log('🗑️  ZTE X_ZTE-COM SMART DELETE');
  console.log('='.repeat(70));
  console.log(`Device: ${deviceId}`);
  console.log(`Target: ${objectPath}`);
  console.log(`Name: ${name || 'Unnamed'}`);
  console.log('='.repeat(70));

  // Parse path to extract container number and connection type
  // Example: InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1
  const pathMatch = objectPath.match(/WANConnectionDevice\.(\d+)\.(WANPPPConnection|WANIPConnection)\.(\d+)/);

  if (!pathMatch) {
    throw new Error('Invalid WAN connection path format for X_ZTE-COM');
  }

  const containerNumber = parseInt(pathMatch[1]);
  const connectionType = pathMatch[2];
  const connectionNumber = parseInt(pathMatch[3]);

  console.log(`\n📦 Container: WANConnectionDevice.${containerNumber}`);
  console.log(`🔌 Connection: ${connectionType}.${connectionNumber}`);

  // STEP 1: Scan the container to see what's inside
  console.log(`\n${'─'.repeat(70)}`);
  console.log('STEP 1: Scanning Container Contents');
  console.log('─'.repeat(70));

  const containerInfo = await scanWANConnectionDeviceContainer_ZTE(deviceId, containerNumber, baseUrl);

  console.log(`\n📋 Found ${containerInfo.totalConnections} connection(s) in container ${containerNumber}:`);
  containerInfo.connections.forEach(conn => {
    const isTR069Label = conn.isTR069 ? '🔒 TR-069' : '👤 User';
    const isCurrent = conn.type === connectionType && conn.number === connectionNumber ? ' ← TARGET' : '';
    console.log(`  ${isTR069Label} ${conn.type}.${conn.number} (Service: ${conn.serviceList})${isCurrent}`);
  });

  // STEP 2: Check if the connection to delete is TR-069
  console.log(`\n${'─'.repeat(70)}`);
  console.log('STEP 2: TR-069 Protection Check');
  console.log('─'.repeat(70));

  const targetConnection = containerInfo.connections.find(
    conn => conn.type === connectionType && conn.number === connectionNumber
  );

  if (!targetConnection) {
    throw new Error(`Connection ${connectionType}.${connectionNumber} not found in container`);
  }

  if (targetConnection.isTR069) {
    console.log('❌ BLOCKED: This is a TR-069 management connection!');
    console.log('Cannot delete TR-069 connection - required for device management.');
    throw new Error('Cannot delete TR-069 management connection. This connection is required for device management.');
  }

  console.log('✅ Safe to delete: Not a TR-069 connection');

  // STEP 3: Scan PortBinding and find matches
  console.log(`\n${'─'.repeat(70)}`);
  console.log('STEP 3: Scanning PortBinding Associations');
  console.log('─'.repeat(70));

  const portBindingInfo = await scanPortBindings_ZTE(deviceId, objectPath, baseUrl);

  // STEP 4: Decide deletion strategy
  console.log(`\n${'─'.repeat(70)}`);
  console.log('STEP 4: Determining Deletion Strategy');
  console.log('─'.repeat(70));

  let deleteWanTarget;
  let deletionType;

  if (containerInfo.totalConnections === 1 && !containerInfo.hasTR069) {
    // Safe to delete entire container (only has this user connection)
    deleteWanTarget = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNumber}`;
    deletionType = 'FULL_CONTAINER';
    console.log(`✅ Container has only 1 user connection`);
    console.log(`🗑️  Will delete: ENTIRE CONTAINER (WANConnectionDevice.${containerNumber})`);
  } else if (containerInfo.hasTR069) {
    // Container has TR-069, only delete the specific connection
    deleteWanTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`⚠️  Container has TR-069 connection`);
    console.log(`🗑️  Will delete: ONLY ${connectionType}.${connectionNumber}`);
    console.log(`🔒 TR-069 connection will remain protected`);
  } else {
    // Container has multiple user connections, delete only this one
    deleteWanTarget = objectPath;
    deletionType = 'PARTIAL_CONNECTION';
    console.log(`📌 Container has ${containerInfo.totalConnections} connections`);
    console.log(`🗑️  Will delete: ONLY ${connectionType}.${connectionNumber}`);
  }

  if (portBindingInfo.matchedBindings.length > 0) {
    console.log(`\n🔗 Will also delete ${portBindingInfo.matchedBindings.length} associated PortBinding(s):`);
    portBindingInfo.matchedBindings.forEach(binding => {
      console.log(`   - ${binding.path}`);
    });
  } else {
    console.log(`\nℹ️  No associated PortBinding found (nothing to clean up)`);
  }

  // STEP 5: Execute deletions
  console.log(`\n${'─'.repeat(70)}`);
  console.log('STEP 5: Executing Deletions');
  console.log('─'.repeat(70));

  const deleteUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
  const deletedItems = [];

  // 5a. Delete PortBindings first (if any)
  if (portBindingInfo.matchedBindings.length > 0) {
    console.log(`\n🗑️  Step 5a: Deleting PortBinding(s)...`);

    for (const binding of portBindingInfo.matchedBindings) {
      try {
        console.log(`   Deleting: ${binding.path}`);

        const response = await fetch(deleteUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify({
            name: 'deleteObject',
            objectName: binding.path
          })
        });

        if (!response.ok) {
          const errorText = await response.text();
          console.error(`   ❌ Failed: ${errorText}`);
          throw new Error(`Failed to delete ${binding.path}: ${errorText}`);
        }

        console.log(`   ✅ Deleted: ${binding.path}`);
        deletedItems.push({
          type: 'PortBinding',
          path: binding.path
        });

        await new Promise(resolve => setTimeout(resolve, 500));

      } catch (error) {
        console.error(`   ❌ Error deleting ${binding.path}:`, error.message);
        // Continue with other deletions even if one fails
      }
    }

    console.log(`   ✅ PortBinding deletion complete`);
  }

  // 5b. Delete WAN connection or container
  console.log(`\n🗑️  Step 5b: Deleting WAN Connection/Container...`);
  console.log(`   Target: ${deleteWanTarget}`);

  const wanResponse = await fetch(deleteUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      name: 'deleteObject',
      objectName: deleteWanTarget
    })
  });

  if (!wanResponse.ok) {
    const errorText = await wanResponse.text();
    console.error(`   ❌ GenieACS error (${wanResponse.status}):`, errorText);
    throw new Error(`GenieACS returned ${wanResponse.status}: ${errorText}`);
  }

  const wanResult = await wanResponse.json().catch(() => null);
  console.log('   ✅ WAN deletion task sent successfully');

  deletedItems.push({
    type: deletionType === 'FULL_CONTAINER' ? 'Container' : 'Connection',
    path: deleteWanTarget
  });

  // Wait for task processing
  console.log('\n⏳ Waiting for task processing (2s)...');
  await new Promise(resolve => setTimeout(resolve, 2000));

  console.log(`\n${'='.repeat(70)}`);
  console.log('✅ DELETION COMPLETED SUCCESSFULLY');
  console.log('='.repeat(70));
  console.log(`Deleted ${deletedItems.length} item(s):`);
  deletedItems.forEach(item => {
    console.log(`  ✓ ${item.type}: ${item.path}`);
  });
  console.log('='.repeat(70) + '\n');

  return {
    success: true,
    message: `ZTE X_ZTE-COM WAN connection deleted successfully`,
    deviceId,
    deletedItems: deletedItems,
    deletedWanPath: deleteWanTarget,
    deletedName: name,
    deletionType: deletionType,
    deletedPortBindings: portBindingInfo.matchedBindings.length,
    containerInfo: {
      containerNumber: containerNumber,
      hadTR069: containerInfo.hasTR069,
      totalConnectionsBefore: containerInfo.totalConnections
    },
    summary: {
      wanDeleted: true,
      containerDeleted: deletionType === 'FULL_CONTAINER',
      portBindingsDeleted: portBindingInfo.matchedBindings.length,
      tr069Protected: containerInfo.hasTR069
    }
  };
}


/**
 * Core logic to delete WAN connection
 * Exposed for use in Telegram Bot or other internal services
 * 
 * @param {string} deviceId - Device ID
 * @param {string} objectPath - WAN Object Path
 * @param {string} name - Connection Name (optional)
 * @returns {Promise<Object>} - Result object
 */
export async function deleteWanConnection(deviceId, objectPath, name) {
  if (!deviceId) throw new Error('Device ID is required');
  if (!objectPath) throw new Error('WAN connection path is required');

  console.log(`[Delete WAN Internal] Device: ${deviceId}, Path: ${objectPath}, Name: ${name || 'Unnamed'}`);

  // Get GenieACS URL from database settings
  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  // Detect device type
  let deviceType = null;

  try {
    // Try to detect X_CT-COM first
    const { checkGponEpon } = await import('./check-gponepon.js');
    const modeInfo = await checkGponEpon(deviceId);
    if (modeInfo && modeInfo.parameterPrefix === 'X_CT-COM') {
      deviceType = 'X_CT-COM';
    }
  } catch (error) {
    // Not X_CT-COM
  }

  if (!deviceType) {
    try {
      // Try to detect Huawei
      const { checkWANDevice } = await import('./check-wan.js');
      const wanInfo = await checkWANDevice(deviceId);
      if (wanInfo && wanInfo.parameterPrefix === 'X_HW') {
        deviceType = 'X_HW';
      }
    } catch (error) {
      // Unknown device type
    }
  }

  if (!deviceType) {
    try {
      const { checkWANDevice } = await import('./check-wan.js');
      const wanInfo = await checkWANDevice(deviceId);
      if (wanInfo && wanInfo.parameterPrefix === 'X_ZTE-COM') {
        deviceType = 'X_ZTE-COM';
      }
    } catch (error) {
      // Unknown device type
    }
  }

  if (!deviceType) {
    try {
      // Try to detect X_ALU-COM
      const { checkGponEpon } = await import('./check-gponepon.js');
      const modeInfo = await checkGponEpon(deviceId);
      if (modeInfo && modeInfo.parameterPrefix === 'X_ALU-COM') {
        deviceType = 'X_ALU-COM';
      }
    } catch (error) {
      // Unknown device type
    }
  }

  if (!deviceType) {
    try {
      // Try to detect FiberHome (X_FH)
      const { checkWANDevice } = await import('./check-wan.js');
      const wanInfo = await checkWANDevice(deviceId);
      if (wanInfo && wanInfo.parameterPrefix === 'X_FH') {
        deviceType = 'X_FH';
      }
    } catch (error) {
      // Unknown device type
    }
  }

  if (!deviceType) {
    try {
      // Try to detect X_CMCC
      const { checkWANDevice } = await import('./check-wan.js');
      const wanInfo = await checkWANDevice(deviceId);
      if (wanInfo && wanInfo.parameterPrefix === 'X_CMCC') {
        deviceType = 'X_CMCC';
      }
    } catch (error) {
      // Unknown device type
    }
  }

  console.log(`[Delete WAN Internal] Detected device type: ${deviceType || 'UNKNOWN'}`);

  // Use smart deletion based on device type
  if (deviceType === 'X_CT-COM') {
    return await deleteWAN_X_CT_COM(deviceId, objectPath, name, baseUrl);
  }

  if (deviceType === 'X_HW') {
    return await deleteWAN_Huawei(deviceId, objectPath, name, baseUrl);
  }

  if (deviceType === 'X_ZTE-COM') {
    return await deleteWAN_X_ZTE_COM(deviceId, objectPath, name, baseUrl);
  }

  if (deviceType === 'X_ALU-COM') {
    return await deleteWAN_X_ALU_COM(deviceId, objectPath, name, baseUrl);
  }

  if (deviceType === 'X_FH') {
    return await deleteWAN_FiberHome(deviceId, objectPath, name, baseUrl);
  }

  if (deviceType === 'X_CMCC') {
    return await deleteWAN_X_CMCC(deviceId, objectPath, name, baseUrl);
  }

  // Standard deletion for other devices
  console.log('[Delete WAN Internal] Using standard deletion (no smart delete)');

  console.log('[Delete WAN Internal] Step 1: Deleting object...');

  const deleteUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

  const response = await fetch(deleteUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      name: 'deleteObject',
      objectName: objectPath
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`[Delete WAN Internal] GenieACS error (${response.status}):`, errorText);
    throw new Error(`GenieACS returned ${response.status}: ${errorText}`);
  }

  const result = await response.json().catch(() => null);
  console.log('[Delete WAN Internal] ✅ Object deleted successfully');

  // Wait for deletion to complete
  console.log('[Delete WAN Internal] Waiting for task processing (1s)...');
  await new Promise(resolve => setTimeout(resolve, 1000));

  return {
    success: true,
    message: 'WAN connection deleted successfully',
    deviceId,
    deletedPath: objectPath,
    deletedName: name,
    taskResponse: result
  };
}


/**
 * POST /api/delete-wan/:deviceId
 */
router.post('/:deviceId', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { path: objectPath, name } = req.body;

    // Call the shared logic function
    const result = await deleteWanConnection(deviceId, objectPath, name);

    return res.json(result);

  } catch (error) {
    console.error('[Delete WAN API] Error:', error.message);

    // Determine status code based on error message
    let statusCode = 500;
    if (error.message.includes('required')) statusCode = 400;

    res.status(statusCode).json({
      success: false,
      error: 'Failed to delete WAN connection',
      message: error.message,
      deviceId: req.params.deviceId,
      path: req.body.path
    });
  }
});

export default router;